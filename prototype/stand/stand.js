/*
 * Демо-стенд: связывает iframe приложения игрока и консоли оператора,
 * ведёт пошаговый тур из пяти шагов.
 *
 * На http:// клиент публикует событие через BroadcastChannel('ecupis-demo'),
 * оператор слушает его сам. На file:// канал недоступен (непрозрачный origin),
 * поэтому это же сообщение приходит сюда window.postMessage и пересылается
 * в iframe оператора. Один id сообщения обрабатывается оператором один раз.
 *
 * Команды тура идут в iframe: на http:// через contentWindow (тот же origin),
 * на file:// — через postMessage, который слушают client.js / operator.js.
 */
(function () {
  'use strict';

  const phone = document.getElementById('phone-frame');
  const side = document.getElementById('side-frame');
  const sideWrap = document.getElementById('side-wrap');

  const SIDE = {
    operator: { src: '../operator/index.html', label: '2 · поддержка', note: 'Очередь обращений', title: 'Консоль оператора' },
    b2b: { src: '../b2b/index.html', label: '3 · партнёры', note: 'Качество интеграций', title: 'Панель качества интеграций' },
    roi: { src: '../roi/index.html', label: '4 · экономика', note: 'Калькулятор пилота', title: 'Калькулятор пилота' }
  };

  const STEPS = [
    {
      title: 'Игрок видит понятный статус',
      note: 'В телефоне открыта просроченная операция OP-1005: этапы, ответственная сторона и срок простым языком.',
      side: 'operator',
      client: { command: 'navigate', hash: '#/ops/OP-1005' }
    },
    {
      title: 'Срок истёк — игрок передаёт оператору',
      note: 'В телефоне открыта шторка «Передать оператору»: данные уже собраны, оператору не придётся переспрашивать.',
      side: 'operator',
      client: { command: 'open-escalate', operationId: 'OP-1005' }
    },
    {
      title: 'Оператор получает готовую карточку',
      note: 'Обращение приходит первым в очередь и подсвечено; в карточке видно, что игрок видит в приложении.',
      side: 'operator',
      link: true
    },
    {
      title: 'Партнёры: где теряются платежи',
      note: 'Справа панель качества интеграций: какие партнёры требуют внимания и почему.',
      side: 'b2b'
    },
    {
      title: 'Эффект считаем на ваших числах',
      note: 'Справа калькулятор пилота: эффект считается на числах владельца, без обещаний ROI.',
      side: 'roi'
    }
  ];

  const autoplayOn = /(?:^|[?&])autoplay=1(?:&|$)/.test(location.search);

  const state = {
    step: 1,
    steps: STEPS.length,
    side: 'operator',
    autoplay: autoplayOn,
    finished: false,
    linkSent: false,
    stepMs: 7000,
    appliedFor: 0,
    client: { route: '', sheet: false, tickets: [] },
    operator: { queue: [], highlighted: null, panelId: null, panelHidden: true, playerCard: false }
  };

  const ready = { client: false, side: false };
  const seen = [];

  function byId(id) { return document.getElementById(id); }
  function setText(id, text) { byId(id).textContent = text; }

  // Команда в iframe: напрямую, если доступен API страницы, иначе сообщением.
  function command(target, msg) {
    const frame = target === 'client' ? phone : side;
    const payload = Object.assign({ source: 'ecupis-demo', type: 'stand-command', target: target }, msg);
    try {
      const api = frame.contentWindow && (target === 'client'
        ? frame.contentWindow.EcupisStandClient
        : frame.contentWindow.EcupisStandOperator);
      if (api && typeof api.command === 'function') { api.command(payload); return; }
    } catch (e) { /* file://: доступ к contentWindow закрыт */ }
    try { frame.contentWindow.postMessage(payload, '*'); } catch (e) { /* iframe ещё грузится */ }
  }

  function forward(msg) {
    if (!msg || msg.source !== 'ecupis-demo') return;
    if (msg.type === 'stand-state') {
      if (msg.role === 'client') state.client = { route: msg.route, sheet: !!msg.sheet, tickets: msg.tickets || [] };
      if (msg.role === 'operator') {
        state.operator = {
          queue: msg.queue || [], highlighted: msg.highlighted || null,
          panelId: msg.panelId || null, panelHidden: msg.panelHidden !== false,
          playerCard: !!msg.playerCard
        };
        sideWrap.classList.toggle('is-highlighted', !!state.operator.highlighted);
      }
      return;
    }
    if (msg.type !== 'ticket-created') return;
    if (msg.id) {
      if (seen.indexOf(msg.id) !== -1) return;
      seen.push(msg.id);
      if (seen.length > 40) seen.shift();
    }
    try { side.contentWindow.postMessage(msg, '*'); } catch (e) { /* iframe ещё грузится */ }
  }

  // Правая панель меняется только при смене экрана: консоль не перезагружается
  // на шагах 1–3, поэтому вставленное обращение остаётся в очереди.
  function setSide(key) {
    if (state.side === key) return false;
    state.side = key;
    ready.side = false;
    state.linkSent = false;
    state.operator = { queue: [], highlighted: null, panelId: null, panelHidden: true, playerCard: false };
    sideWrap.classList.remove('is-highlighted');
    side.src = SIDE[key].src;
    side.title = SIDE[key].title;
    setText('side-label', SIDE[key].label);
    setText('side-note', SIDE[key].note);
    return true;
  }

  // Действия шага выполняются, когда нужные iframe загрузились.
  function runStep() {
    const step = STEPS[state.step - 1];
    if (state.appliedFor === state.step) return;
    if (!ready.client) return;
    if (state.side === 'operator' && !ready.side) return;
    state.appliedFor = state.step;
    if (step.client) command('client', step.client);
    if (step.link) {
      if (state.operator.highlighted) {
        command('operator', { command: 'open-ticket', id: state.operator.highlighted });
      } else {
        state.linkSent = true;
        command('client', { command: 'open-escalate', operationId: 'OP-1005', submit: true });
      }
    }
  }

  const dots = STEPS.map(function (step, index) {
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.dataset.step = String(index + 1);
    dot.setAttribute('aria-label', 'Шаг ' + (index + 1) + ': ' + step.title);
    byId('tour-dots').appendChild(dot);
    return dot;
  });

  function renderTour() {
    const step = STEPS[state.step - 1];
    setText('tour-step', 'Шаг ' + state.step + ' из ' + STEPS.length);
    setText('tour-title', step.title);
    setText('tour-note', step.note);
    byId('tour-prev').disabled = state.step === 1;
    byId('tour-next').disabled = state.step === STEPS.length;
    byId('tour-next').hidden = state.finished;
    byId('tour-finish').hidden = !state.finished;
    dots.forEach(function (dot, index) {
      const n = index + 1;
      dot.classList.toggle('active', n === state.step);
      dot.classList.toggle('done', n < state.step);
      if (n === state.step) dot.setAttribute('aria-current', 'step');
      else dot.removeAttribute('aria-current');
    });
  }

  let autoTimer = null;

  function finish() {
    state.finished = true;
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = null;
    renderTour();
  }

  // Автопоказ для записи видео: 7 секунд на шаг, в конце — «Конец демо · Сначала».
  function scheduleAuto() {
    if (autoTimer) clearTimeout(autoTimer);
    if (!state.autoplay || state.finished) return;
    autoTimer = setTimeout(function () {
      if (state.step < STEPS.length) goToStep(state.step + 1);
      else finish();
    }, state.stepMs);
  }

  function goToStep(n) {
    state.step = Math.min(Math.max(n, 1), STEPS.length);
    state.finished = false;
    state.appliedFor = 0;
    setSide(STEPS[state.step - 1].side);
    renderTour();
    runStep();
    scheduleAuto();
  }

  function next() { if (state.step < STEPS.length && !state.finished) goToStep(state.step + 1); }
  function prev() { if (state.step > 1) goToStep(state.step - 1); }

  byId('tour-next').addEventListener('click', next);
  byId('tour-prev').addEventListener('click', prev);
  byId('tour-finish').addEventListener('click', function () { goToStep(1); });
  window.addEventListener('message', function (event) {
    // Пересылаем только сообщения своих окон (телефон и правая панель), а не любой страницы.
    if (event.source !== phone.contentWindow && event.source !== side.contentWindow) return;
    forward(event.data);
  });
  phone.addEventListener('load', function () { ready.client = true; runStep(); });

  function fitPhone() {
    const col = phone.closest('.phone-col');
    const label = col && col.querySelector('.frame-label');
    if (!col || !label) return;
    const avail = col.clientHeight - label.offsetHeight - 8 - 30; // зазор, рамка 10 px и тень
    const scale = Math.max(0.6, Math.min(1, avail / 844));
    document.documentElement.style.setProperty('--phone-scale', scale.toFixed(3));
  }
  window.addEventListener('resize', fitPhone);
  fitPhone();
  side.addEventListener('load', function () { ready.side = true; runStep(); });

  window.EcupisStand = {
    state: state,
    steps: STEPS,
    command: command,
    forward: forward,
    goToStep: goToStep,
    next: next,
    prev: prev
  };

  renderTour();
  scheduleAuto();
})();
