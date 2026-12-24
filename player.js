/*
 * Плеер страницы продукта: начальное качество, сторож пауз, ручной выбор, главы.
 *
 * Чистые функции (chooseInitialQuality, isSlowConnection, shouldCountWait, stallVerdict)
 * вынесены наружу и доступны юнит-тестам через require(): в браузере API живёт в
 * window.__player. Никаких внешних запросов и библиотек: только локальные файлы,
 * localStorage, события <video> и CDP-эмуляция сети в e2e.
 *
 * Путь к лёгкой версии выводится из src <source> HD: в dev это video/*,
 * в dist/site/ — video/* (site/build.mjs переписывает video/ → video/).
 */
(function (root) {
  'use strict';

  var QUALITY_KEY = 'ecupis-film-quality';
  var SLOW_TYPES = ['slow-2g', '2g', '3g'];
  var DOWNLINK_MIN = 1.5;   // Мбит/с: ниже — сразу лёгкая версия
  var WINDOW_S = 60;        // окно сторожа пауз
  var TOTAL_LIMIT_S = 2.5;  // суммарное ожидание за окно
  var SINGLE_LIMIT_S = 2;   // или одно длинное ожидание
  var SEEK_GRACE_S = 1;     // ожидание в пределах 1 с после seeking — от перемотки
  var EXPECTED_LIMIT_S = 3; // старт или перемотка дольше 3 с — тоже медленная сеть
  var HANG_LIMITS_S = [8, 12, 20]; // нет данных столько секунд — переподключаемся
  var SMALL_SCREEN_PX = 500; // телефон: 720p там неотличимо, а трафика втрое меньше

  function isSlowConnection(connection) {
    if (!connection) return false;
    var downlink = typeof connection.downlink === 'number' ? connection.downlink : NaN;
    return !!(connection.saveData ||
      SLOW_TYPES.indexOf(connection.effectiveType) !== -1 ||
      (Number.isFinite(downlink) && downlink < DOWNLINK_MIN));
  }

  /** Ручной выбор зрителя важнее автоматики. */
  function chooseInitialQuality(options) {
    var opts = options || {};
    if (opts.saved === 'hd' || opts.saved === 'light') return opts.saved;
    return opts.smallScreen || isSlowConnection(opts.connection) ? 'light' : 'hd';
  }

  /** Ожидание в пределах 1 с после seeking — от перемотки: в сумму пауз не входит. */
  function shouldCountWait(waitStart, lastSeekingAt) {
    return !(Number.isFinite(lastSeekingAt) && waitStart - lastSeekingAt < SEEK_GRACE_S);
  }

  /*
   * Чистое решение сторожа. waits — [{start, end?}] в секундах от первого playing;
   * у незакрытого ожидания end отсутствует, значит оно длится до now.
   * Смотрим только последние 60 с; переключаем HD → light при ≥ 2,5 с суммарно
   * или при одном ожидании ≥ 2 с. Старт и перемотка (expected) ждут данные всегда:
   * их считаем признаком медленной сети только от 3 с и только если HD не выбран вручную.
   * Обратно автоматически не переключаем.
   */
  function stallVerdict(state) {
    var now = state.now;
    var waits = state.waits || [];
    var windowStart = now - WINDOW_S;
    var total = 0;
    var max = 0;
    var expectedMax = 0;
    for (var i = 0; i < waits.length; i++) {
      var wait = waits[i];
      var end = Math.min(Number.isFinite(wait.end) ? wait.end : now, now);
      if (end <= windowStart) continue;
      var duration = Math.max(0, end - Math.max(wait.start, windowStart));
      if (wait.expected) {
        expectedMax = Math.max(expectedMax, duration);
        continue;
      }
      total += duration;
      if (duration > max) max = duration;
    }
    return {
      total: total,
      max: max,
      switchToLight: state.quality === 'hd' && !state.autoSwitched &&
        (total >= TOTAL_LIMIT_S || max >= SINGLE_LIMIT_S || (!state.manual && expectedMax >= EXPECTED_LIMIT_S))
    };
  }

  /*
   * Соединение зависло: зритель ждёт показа, кадров впереди нет, и новых данных нет дольше
   * лимита. На медленной, но живой сети данные понемногу идут, и счётчик обнуляется.
   * Лимит растёт с каждой попыткой, попыток не больше трёх подряд.
   */
  function shouldReconnect(state) {
    return !!state.wantsPlay && state.readyState < 3 && state.attempts < HANG_LIMITS_S.length &&
      state.sinceData >= HANG_LIMITS_S[state.attempts];
  }

  var api = {
    QUALITY_KEY: QUALITY_KEY,
    isSlowConnection: isSlowConnection,
    chooseInitialQuality: chooseInitialQuality,
    shouldCountWait: shouldCountWait,
    stallVerdict: stallVerdict,
    shouldReconnect: shouldReconnect
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  function init() {
    var video = document.getElementById('site-film');
    var source = document.getElementById('film-source');
    if (!video || !source) return;
    var buttons = Array.prototype.slice.call(document.querySelectorAll('.quality-btn'));
    var note = document.getElementById('slow-note');
    var back = document.getElementById('back-to-hd');
    var links = Array.prototype.slice.call(document.querySelectorAll('.chapter-link'));
    var hdSrc = source.getAttribute('src');
    var sources = {
      hd: hdSrc,
      light: String(hdSrc).replace('ecupis-film-hd.mp4', 'ecupis-film-light.mp4')
    };

    var state = {
      quality: 'hd',
      qualitySource: 'auto',
      started: false,
      waits: [],
      pending: null,
      lastSeekingAt: null,
      switching: false,
      resume: null,       // куда вернуться после загрузки другой версии
      manual: false,      // качество выбрал зритель (сейчас или в прошлый раз)
      autoSwitched: false,
      waitingTotal: 0,
      switchAt: null,
      lastDataAt: 0,      // когда в последний раз пришли данные или началось ожидание
      reconnects: 0,      // попыток подряд без показа
      reconnectsTotal: 0
    };
    var clock = function () { return performance.now() / 1000; };
    var elapsed = function () { return state.started ? Math.round((clock() - state.startAt) * 100) / 100 : null; };

    function readSaved() {
      try { return localStorage.getItem(QUALITY_KEY); } catch (error) { return null; }
    }
    function writeSaved(quality) {
      try { localStorage.setItem(QUALITY_KEY, quality); } catch (error) { /* приватный режим */ }
    }

    function updateButtons() {
      buttons.forEach(function (button) {
        button.setAttribute('aria-pressed', button.getAttribute('data-quality') === state.quality ? 'true' : 'false');
      });
    }

    function updateCurrentChapter(time) {
      var active = null;
      links.forEach(function (link) {
        if (Number(link.getAttribute('data-time')) <= time + 0.25) active = link;
      });
      links.forEach(function (link) {
        if (link === active) {
          link.setAttribute('aria-current', 'true');
          link.classList.add('is-current');
        } else {
          link.removeAttribute('aria-current');
          link.classList.remove('is-current');
        }
      });
    }

    function wantsPlay() {
      return (!video.paused && !video.ended) || !!(state.resume && state.resume.playing);
    }

    /** Запомнить место и состояние перед video.load(). */
    function keepPlace() {
      // Прошлая версия могла ещё не загрузиться: тогда её цель важнее нулевой позиции.
      var playing = wantsPlay(); // «Пуск» могли нажать уже после начала загрузки
      state.resume = state.resume || {
        time: video.currentTime || 0,
        tracks: Array.prototype.map.call(video.textTracks, function (track) { return track.mode; })
      };
      state.resume.playing = playing;
      state.switching = true;
      state.pending = null;
      state.lastDataAt = clock();
    }

    /** Смена <source> с сохранением позиции, состояния воспроизведения и субтитров. */
    function setQuality(quality, reason) {
      if (quality !== 'hd' && quality !== 'light') return;
      if (quality === state.quality && reason !== 'initial') return;
      keepPlace();
      state.quality = quality;
      state.reconnects = 0;
      state.waits = []; // паузы прошлой версии не должны тут же вернуть лёгкую
      state.qualitySource = reason;
      if (reason === 'auto') {
        state.autoSwitched = true;
        state.switchAt = elapsed();
        if (note) note.hidden = false;
      } else if (note) {
        note.hidden = true;
      }
      updateButtons();
      source.setAttribute('src', sources[quality]);
      video.load();
    }

    /** Тот же файл новым запросом: метка в адресе обходит зависшее соединение и кэш. */
    function reconnect() {
      keepPlace();
      state.reconnects += 1;
      state.reconnectsTotal += 1;
      source.setAttribute('src', sources[state.quality] + '?r=' + state.reconnectsTotal);
      video.load();
    }

    ['progress', 'loadedmetadata', 'play', 'waiting', 'seeking'].forEach(function (name) {
      video.addEventListener(name, function () { state.lastDataAt = clock(); });
    });
    setInterval(function () {
      if (shouldReconnect({
        wantsPlay: wantsPlay(),
        readyState: video.readyState,
        sinceData: clock() - state.lastDataAt,
        attempts: state.reconnects
      })) reconnect();
    }, 1000);

    video.addEventListener('loadedmetadata', function () {
      var resume = state.resume;
      if (!resume) return;
      state.resume = null;
      // Перемотка нужна, только если зритель уже смотрел. Перемотка даже на 0 по стандарту HTML
      // убирает обложку (poster): на телефоне при первой загрузке лёгкой версии вместо неё был тёмный первый кадр.
      if (resume.time > 0) {
        try { video.currentTime = resume.time; } catch (error) { /* метаданные ещё не готовы */ }
      }
      Array.prototype.forEach.call(video.textTracks, function (track, index) {
        if (resume.tracks[index]) track.mode = resume.tracks[index];
      });
      if (resume.playing) video.play().catch(function () { /* без жеста зрителя */ });
    });

    function choose(quality) {
      state.autoSwitched = false; // ручной выбор важнее автоматики, сторож снова следит за HD
      state.manual = true;
      writeSaved(quality);
      setQuality(quality, 'manual');
    }

    buttons.forEach(function (button) {
      button.addEventListener('click', function () { choose(button.getAttribute('data-quality')); });
    });
    if (back) back.addEventListener('click', function () { choose('hd'); });

    links.forEach(function (link) {
      link.addEventListener('click', function (event) {
        event.preventDefault();
        var time = Number(link.getAttribute('data-time'));
        updateCurrentChapter(time);
        if (state.resume) { // меняется версия: начнём сразу с главы
          state.resume.time = time;
          state.resume.playing = true;
          return;
        }
        try { video.currentTime = time; } catch (error) { /* видео ещё не загрузилось */ }
        video.play().catch(function () { /* без жеста зрителя */ });
      });
    });
    video.addEventListener('timeupdate', function () { updateCurrentChapter(video.currentTime); });
    video.addEventListener('seeking', function () {
      state.lastSeekingAt = clock();
      if (!state.pending) return;
      closeWait(); // до перемотки ждали по-настоящему, дальше ожидание уже от неё
      if (!video.paused) openWait(true);
    });

    function check() {
      if (state.switching || state.autoSwitched || state.quality !== 'hd') return;
      var waits = state.waits.concat(state.pending || []);
      var verdict = stallVerdict({ waits: waits, now: clock(), quality: state.quality, autoSwitched: state.autoSwitched, manual: state.manual });
      if (verdict.switchToLight) setQuality('light', 'auto');
    }

    function openWait(expected) {
      if (state.switching || state.pending) return;
      state.pending = { start: clock(), expected: expected };
      // Длинное ожидание переключает качество, не дожидаясь события playing.
      [SINGLE_LIMIT_S, TOTAL_LIMIT_S, EXPECTED_LIMIT_S].forEach(function (limit) {
        setTimeout(check, (limit + 0.1) * 1000);
      });
    }

    function closeWait() {
      if (!state.pending) return;
      var end = clock();
      var duration = Math.max(0, end - state.pending.start);
      state.waits.push({ start: state.pending.start, end: end, expected: state.pending.expected });
      if (!state.pending.expected) state.waitingTotal += duration;
      state.pending = null;
    }

    video.addEventListener('playing', function () {
      if (!state.started) {
        state.started = true;
        state.startAt = clock();
      }
      state.switching = false;
      state.reconnects = 0;
      closeWait();
      check();
    });
    video.addEventListener('waiting', function () {
      openWait(!state.started || !shouldCountWait(clock(), state.lastSeekingAt));
    });
    video.addEventListener('play', function () { if (!state.started) openWait(true); });
    video.addEventListener('pause', closeWait); // зритель на паузе данных не ждёт

    var saved = readSaved();
    state.manual = saved === 'hd' || saved === 'light';
    var initial = chooseInitialQuality({
      connection: navigator.connection,
      saved: saved,
      smallScreen: Math.min(screen.width, screen.height) <= SMALL_SCREEN_PX
    });
    if (initial !== state.quality) setQuality(initial, 'initial');
    video.preload = 'metadata'; // в разметке none: пока качество не выбрано, HD не качаем
    updateButtons();
    updateCurrentChapter(video.currentTime || 0);

    api.getState = function () {
      return {
        quality: state.quality,
        qualitySource: state.qualitySource,
        started: state.started,
        elapsed: elapsed(),
        waitingTotal: Math.round((state.waitingTotal + (state.pending && !state.pending.expected ? clock() - state.pending.start : 0)) * 100) / 100,
        waits: state.waits.concat(state.pending || []),
        switchAt: state.switchAt,
        autoSwitched: state.autoSwitched,
        reconnects: state.reconnectsTotal,
        currentTime: video.currentTime,
        paused: video.paused
      };
    };
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
  if (typeof window !== 'undefined') window.__player = api;
  return api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
