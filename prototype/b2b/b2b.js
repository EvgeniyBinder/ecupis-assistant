/*
 * B2B-панель «Качество интеграций с букмекерами» (демо). Только отображение:
 * данные и чистая логика — в ../shared. Пользовательский ввод попадает в DOM
 * исключительно через createElement/textContent.
 */
(function () {
  'use strict';

  const data = window.EcupisData;
  const logic = window.EcupisLogic;
  const partners = data.bookmakerStats; // исходный массив не меняем: индексы строк привязаны к нему

  // Пороги внимания и все формулировки к ним — один объект-константа в начале файла.
  // Пороги условные, их согласуют с ЕЦУПИС на этапе диагностики.
  const THRESHOLDS = {
    success: {
      limit: 97,
      condition: 'успешность пополнений < 97 %',
      reason: 'успешность ниже 97 %',
      broke: function (p) { return p.depositSuccessPct < 97; },
      discuss: function (p) {
        return 'Успешность пополнений ' + num1(p.depositSuccessPct) + ' % ниже порога 97 % — сверить, на каком шаге отклоняются платежи.';
      }
    },
    payout: {
      limit: 12,
      condition: 'время выплаты > 12 ч',
      reason: 'время выплаты больше 12 ч',
      broke: function (p) { return p.avgPayoutHours > 12; },
      discuss: function (p) {
        return 'Среднее время выплаты ' + num1(p.avgPayoutHours) + ' ч при пороге 12 ч — уточнить, на каком этапе возникает задержка.';
      }
    },
    api: {
      limit: 800,
      condition: 'ответ API > 800 мс',
      reason: 'ответ API больше 800 мс',
      broke: function (p) { return p.apiResponseMs > 800; },
      discuss: function (p) {
        return 'Ответ API ' + p.apiResponseMs + ' мс при пороге 800 мс — обсудить таймауты и график доработки обмена.';
      }
    },
    incidents: {
      limit: 5,
      condition: 'инцидентов за 30 дней ≥ 5',
      reason: 'инцидентов 5 и более',
      broke: function (p) { return p.incidents30d >= 5; },
      discuss: function (p) {
        return p.incidents30d + ' инцидентов за 30 дней при пороге 5 — разобрать повторяющиеся сбои за период.';
      }
    },
    repeat: {
      limit: 3,
      condition: 'повторных ошибок ≥ 3',
      reason: 'повторных ошибок 3 и более',
      broke: function (p) { return p.repeatErrors >= 3; },
      discuss: function (p) {
        return p.repeatErrors + ' повторных ошибок при пороге 3 — найти ошибки, которые возвращаются после исправления.';
      }
    }
  };
  const RULE_ORDER = ['success', 'payout', 'api', 'incidents', 'repeat'];
  const PERIODS = [7, 30];

  // Заголовки таблицы одновременно задают колонки CSV.
  const COLUMNS = [
    { key: 'name', title: 'Партнёр', sortId: 'b2b-sort-name' },
    { key: 'success', title: 'Успешность пополнений', sortId: 'b2b-sort-success' },
    { key: 'payout', title: 'Время выплаты', sortId: 'b2b-sort-payout' },
    { key: 'api', title: 'Ответ API', sortId: 'b2b-sort-api' },
    { key: 'incidents', title: 'Инциденты за 30 дней', sortId: 'b2b-sort-incidents' },
    { key: 'repeat', title: 'Повторные ошибки', sortId: 'b2b-sort-repeat' },
    { key: 'status', title: 'Статус', sortId: 'b2b-sort-status' }
  ];

  const state = {
    period: 30,
    sortKey: 'name',
    sortDir: 1,
    selectedIndex: null,
    lastFocus: null
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function byId(id) { return document.getElementById(id); }
  function setText(id, text) { byId(id).textContent = String(text); }
  function num1(value) { return value.toFixed(1).replace('.', ','); }
  function num2(value) { return value.toFixed(2).replace('.', ','); }
  function sum(list) { return list.reduce(function (a, b) { return a + b; }, 0); }

  function errorsWord(n) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return 'ошибка';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'ошибки';
    return 'ошибок';
  }

  // Сумма ошибок по дням выбранного периода: всех партнёров или одного (для карточки).
  function dailyErrors(period, partner) {
    const list = partner ? [partner] : partners;
    const key = period === 7 ? 'daily7' : 'daily30';
    const values = [];
    for (let day = 0; day < period; day++) {
      let total = 0;
      for (const item of list) total += (item[key] || [])[day] || 0;
      values.push(total);
    }
    return values;
  }

  function chartSummary(values) {
    const peak = Math.max.apply(null, values);
    return 'Всего ошибок за период: ' + sum(values) + ', пик — ' + (values.indexOf(peak) + 1) + '-й день';
  }

  // Столбики из div, без библиотек. Подписи осей — текстом, у каждого столбика title с числом.
  function renderChart(host, values, compact) {
    host.textContent = '';
    const max = Math.max.apply(null, values.concat([1]));
    const peak = Math.max.apply(null, values);
    const peakDay = values.indexOf(peak) + 1;

    const chart = el('div', 'chart' + (compact ? ' chart-compact' : ''));
    const y = el('div', 'chart-y');
    y.appendChild(el('span', '', String(max)));
    y.appendChild(el('span', '', max > 1 ? String(Math.round(max / 2)) : ''));
    y.appendChild(el('span', '', '0'));

    const main = el('div', 'chart-main');
    const plot = el('div', 'chart-plot');
    const grid = el('div', 'chart-grid');
    [0, 50, 100].forEach(function (top) {
      const line = el('div', 'chart-gridline');
      line.style.top = top + '%';
      grid.appendChild(line);
    });
    plot.appendChild(grid);

    const bars = el('div', 'chart-bars');
    values.forEach(function (value, index) {
      const day = index + 1;
      const isPeak = peak > 0 && day === peakDay;
      const col = el('div', 'chart-bar-col');
      const bar = el('div', 'chart-bar' + (isPeak ? ' peak' : ''));
      bar.style.height = value ? Math.max(6, Math.round(value / max * 100)) + '%' : '0%';
      const label = 'День ' + day + ': ' + value + ' ' + errorsWord(value) + (isPeak ? ' (пик периода)' : '');
      bar.setAttribute('title', label);
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', label);
      col.appendChild(bar);
      bars.appendChild(col);
    });
    plot.appendChild(bars);
    main.appendChild(plot);

    const x = el('div', 'chart-x');
    const step = compact && values.length > 7 ? 5 : 1;
    values.forEach(function (value, index) {
      const day = index + 1;
      x.appendChild(el('span', 'chart-x-tick', day % step === 0 || day === 1 || day === values.length ? String(day) : ''));
    });
    main.appendChild(x);
    main.appendChild(el('p', 'chart-axis small muted',
      'Ось X — день периода (1-й — самый ранний); ось Y — число ошибок за день, шт.'));

    chart.appendChild(y);
    chart.appendChild(main);
    host.appendChild(chart);
  }

  // Сводка считается по исходному набору bookmakerStats, а не по отсортированной таблице.
  function renderKpi() {
    const success = sum(partners.map(function (p) { return p.depositSuccessPct; })) / partners.length;
    const payout = sum(partners.map(function (p) { return p.avgPayoutHours; })) / partners.length;
    const incidents = sum(partners.map(function (p) { return p.incidents30d; }));
    setText('b2b-kpi-success', num1(success) + ' %');
    setText('b2b-kpi-payout', num2(payout) + ' ч');
    setText('b2b-kpi-incidents', String(incidents));
  }

  function renderPeriod() {
    const values = dailyErrors(state.period);
    renderChart(byId('b2b-chart'), values, false);
    setText('b2b-chart-summary', chartSummary(values));
    setText('b2b-chart-period', state.period + ' дней · сумма ошибок всех партнёров по дням');
    if (state.selectedIndex !== null) renderPanel();
  }

  function bindPeriod() {
    PERIODS.forEach(function (period) {
      byId('b2b-period-' + period).addEventListener('click', function () {
        state.period = period;
        PERIODS.forEach(function (item) {
          byId('b2b-period-' + item).setAttribute('aria-pressed', String(item === period));
        });
        renderPeriod();
      });
    });
  }

  // Статус собирается из нарушенных порогов; причина перечисляется словами в той же строке.
  function statusOf(partner) {
    const broken = RULE_ORDER.filter(function (key) { return THRESHOLDS[key].broke(partner); });
    return {
      attention: broken.length > 0,
      broken: broken,
      reasons: broken.map(function (key) { return THRESHOLDS[key].reason; })
    };
  }

  function statusText(partner) { return statusOf(partner).attention ? 'Требует внимания' : 'В норме'; }

  function cellValue(partner, key) {
    switch (key) {
      case 'name': return partner.name;
      case 'success': return num1(partner.depositSuccessPct) + ' %';
      case 'payout': return num1(partner.avgPayoutHours) + ' ч';
      case 'api': return partner.apiResponseMs + ' мс';
      case 'incidents': return String(partner.incidents30d);
      case 'repeat': return String(partner.repeatErrors);
      case 'status': return statusText(partner);
      default: return '';
    }
  }

  function sortValue(partner, key) {
    switch (key) {
      case 'name': return partner.name;
      case 'status': return statusOf(partner).attention ? 0 : 1;
      case 'success': return partner.depositSuccessPct;
      case 'payout': return partner.avgPayoutHours;
      case 'api': return partner.apiResponseMs;
      case 'incidents': return partner.incidents30d;
      case 'repeat': return partner.repeatErrors;
      default: return 0;
    }
  }

  // Индекс строки всегда из исходного массива, порядок сортировки на него не влияет.
  function sortedPartners() {
    return partners.map(function (partner, index) {
      return { partner: partner, index: index };
    }).sort(function (a, b) {
      const va = sortValue(a.partner, state.sortKey);
      const vb = sortValue(b.partner, state.sortKey);
      let diff = typeof va === 'string' ? va.localeCompare(vb, 'ru') : va - vb;
      if (!diff) diff = a.index - b.index;
      return diff * state.sortDir;
    });
  }

  function appendCell(row, node) {
    const cell = el('td');
    if (node) cell.appendChild(node);
    row.appendChild(cell);
  }

  function renderSortState() {
    COLUMNS.forEach(function (column) {
      const button = byId(column.sortId);
      const active = state.sortKey === column.key;
      button.parentElement.setAttribute('aria-sort', active ? (state.sortDir === 1 ? 'ascending' : 'descending') : 'none');
      button.querySelector('.sort-mark').textContent = active ? (state.sortDir === 1 ? '↑' : '↓') : '↕';
      button.setAttribute('title', 'Сортировать по столбцу «' + column.title + '»');
    });
  }

  function renderThresholds() {
    const host = byId('b2b-thresholds');
    host.textContent = 'Пороги условные, их согласуют с ЕЦУПИС на этапе диагностики. Статус «Требует внимания», если нарушен хотя бы один:';
    const list = el('ul', 'thresholds-list');
    RULE_ORDER.forEach(function (key) {
      list.appendChild(el('li', '', THRESHOLDS[key].condition));
    });
    host.appendChild(list);
    host.appendChild(el('p', 'thresholds-foot',
      'Инциденты за 30 дней в таблице не зависят от выбранного периода диаграммы: других данных в демо нет.'));
  }

  function renderTable() {
    const body = byId('b2b-table-body');
    body.textContent = '';
    sortedPartners().forEach(function (item) {
      const partner = item.partner;
      const status = statusOf(partner);
      const row = el('tr');
      row.id = 'b2b-row-' + item.index;
      row.dataset.partner = String(item.index);
      row.tabIndex = 0;
      row.setAttribute('aria-label', 'Открыть карточку ' + partner.name + ', статус: ' + statusText(partner));

      appendCell(row, el('span', 'cell-name', cellValue(partner, 'name')));
      appendCell(row, el('span', '', cellValue(partner, 'success')));
      appendCell(row, el('span', '', cellValue(partner, 'payout')));
      appendCell(row, el('span', '', cellValue(partner, 'api')));
      appendCell(row, el('span', '', cellValue(partner, 'incidents')));
      appendCell(row, el('span', '', cellValue(partner, 'repeat')));

      const wrap = el('div', 'status-cell');
      const chip = el('span', 'chip ' + (status.attention ? 'warn' : 'neutral'), statusText(partner));
      chip.id = 'b2b-status-' + item.index;
      wrap.appendChild(chip);
      wrap.appendChild(el('span', 'status-reason', status.attention
        ? 'Причина: ' + status.reasons.join('; ') + '.'
        : 'Пороги не нарушены.'));
      appendCell(row, wrap);

      body.appendChild(row);
    });

    renderSortState();
    const column = COLUMNS.find(function (item) { return item.key === state.sortKey; });
    setText('b2b-table-sort-note', 'Показано ' + partners.length + ' партнёров · сортировка: «' + column.title + '», ' +
      (state.sortDir === 1 ? 'по возрастанию' : 'по убыванию') + ' · строку можно открыть кликом или клавишей Enter');
  }

  function bindSort() {
    COLUMNS.forEach(function (column) {
      byId(column.sortId).addEventListener('click', function () {
        if (state.sortKey === column.key) state.sortDir = -state.sortDir;
        else { state.sortKey = column.key; state.sortDir = 1; }
        renderTable();
      });
    });
  }

  const CSV_COLUMNS = COLUMNS.map(function (column) { return { key: column.key, title: column.title }; });

  function showToast(text) {
    const host = byId('toast-host');
    host.textContent = '';
    const toast = el('div', 'toast', text);
    toast.setAttribute('role', 'status');
    host.appendChild(toast);
    window.setTimeout(function () { if (host.contains(toast)) toast.remove(); }, 3200);
  }

  function fact(list, label, value) {
    list.appendChild(el('dt', '', label));
    list.appendChild(el('dd', '', value));
  }

  function panelSection(title) {
    const section = el('section', 'panel-block');
    section.appendChild(el('h3', '', title));
    return section;
  }

  function renderPanel() {
    const index = state.selectedIndex;
    if (index === null) return;
    const partner = partners[index];
    const status = statusOf(partner);
    const host = byId('b2b-panel-body');
    host.textContent = '';

    setText('b2b-panel-title', partner.name);
    setText('b2b-panel-status', status.attention
      ? 'Требует внимания · ' + status.reasons.join('; ') + '.'
      : 'В норме · пороги не нарушены');

    const metrics = panelSection('Показатели');
    const facts = el('dl', 'facts');
    fact(facts, 'Успешность пополнений', cellValue(partner, 'success'));
    fact(facts, 'Время выплаты', cellValue(partner, 'payout'));
    fact(facts, 'Ответ API', cellValue(partner, 'api'));
    fact(facts, 'Инциденты за 30 дней', cellValue(partner, 'incidents'));
    fact(facts, 'Повторные ошибки', cellValue(partner, 'repeat'));
    fact(facts, 'Статус', statusText(partner));
    metrics.appendChild(facts);
    host.appendChild(metrics);

    const errors = panelSection('Ошибки по дням');
    const chartHost = el('div');
    chartHost.id = 'b2b-panel-chart';
    errors.appendChild(chartHost);
    const values = dailyErrors(state.period, partner);
    renderChart(chartHost, values, true);
    errors.appendChild(el('p', 'panel-chart-summary', sum(values)
      ? chartSummary(values) + ' (только этот партнёр, ' + state.period + ' дней).'
      : 'Ошибок за выбранный период у партнёра нет.'));
    host.appendChild(errors);

    const discuss = panelSection('Что обсудить с партнёром');
    const list = el('ol', 'discuss-list');
    const items = status.broken.slice(0, 3).map(function (key) { return THRESHOLDS[key].discuss(partner); });
    if (!items.length) items.push('Нарушенных порогов нет — на встрече достаточно сверить показатели и согласовать пороги с ЕЦУПИС.');
    items.forEach(function (text) { list.appendChild(el('li', '', text)); });
    discuss.appendChild(list);
    host.appendChild(discuss);

    const missing = panelSection('Чего здесь пока нет');
    const note = el('div', 'op-note');
    note.appendChild(el('p', '',
      'Причины отказов по каждому платежу станут видны, когда ЕЦУПИС даст доступ к статусам операций по договору; в демо их нет.'));
    missing.appendChild(note);
    host.appendChild(missing);
  }

  function openPanel(index, source) {
    if (!partners[index]) return;
    state.selectedIndex = index;
    state.lastFocus = source || document.activeElement;
    byId('b2b-panel').hidden = false;
    renderPanel();
    byId('b2b-panel-close').focus();
  }

  function closePanel() {
    byId('b2b-panel').hidden = true;
    state.selectedIndex = null;
    if (state.lastFocus && document.contains(state.lastFocus)) state.lastFocus.focus();
  }

  // Колонки CSV те же, что в таблице; статус — словами, BOM для русских заголовков.
  function downloadCsv() {
    const rows = sortedPartners().map(function (item) {
      const row = {};
      COLUMNS.forEach(function (column) { row[column.key] = cellValue(item.partner, column.key); });
      return row;
    });
    const csv = logic.toCsv(rows, CSV_COLUMNS);
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = el('a');
    link.href = url;
    link.download = 'kachestvo-integracij-demo.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 0);
    showToast('Отчёт сохранён в kachestvo-integracij-demo.csv (демо-данные).');
  }

  function bindPanel() {
    const body = byId('b2b-table-body');
    body.addEventListener('click', function (event) {
      const target = event.target;
      const row = target && target.closest ? target.closest('tr[data-partner]') : null;
      if (row) openPanel(Number(row.dataset.partner), row);
    });
    body.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const target = event.target;
      const row = target && target.closest ? target.closest('tr[data-partner]') : null;
      if (!row) return;
      event.preventDefault();
      openPanel(Number(row.dataset.partner), row);
    });
    byId('b2b-panel-close').addEventListener('click', closePanel);
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !byId('b2b-panel').hidden) closePanel();
    });
    byId('b2b-csv').addEventListener('click', downloadCsv);
  }

  function init() {
    renderKpi();
    renderPeriod();
    renderThresholds();
    renderTable();
    bindPeriod();
    bindSort();
    bindPanel();
  }

  init();
})();
