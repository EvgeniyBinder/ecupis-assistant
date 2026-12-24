/*
 * Консоль оператора (демо). Только отображение: логика и данные — в ../shared.
 * Пользовательский ввод попадает в DOM исключительно через createElement/textContent.
 */
(function () {
  'use strict';

  const data = window.EcupisData;
  const logic = window.EcupisLogic;
  const DEMO_NOW = data.DEMO_NOW;
  const nowMs = new Date(DEMO_NOW).getTime();

  const intents = {};
  data.faqIntents.forEach(function (intent) { intents[intent.id] = intent; });
  const operations = {};
  data.operations.forEach(function (op) { operations[op.id] = op; });

  // Локальная копия: закрытие обращения не меняет общий модуль данных.
  const state = {
    tickets: data.tickets.map(function (ticket) { return Object.assign({}, ticket); }),
    filter: 'all',
    selectedId: null,
    lastFocus: null
  };

  const CHANNELS = { bot: 'Помощник', chat: 'Чат', phone: 'Телефон' };
  const HANDLERS = { bot: 'Помощник (бот)', operator: 'Оператор' };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function byId(id) { return document.getElementById(id); }
  function setText(id, text) { byId(id).textContent = String(text); }

  function num1(value) { return value.toFixed(1).replace('.', ','); }
  function pct(value) { return num1(value * 100) + ' %'; }
  function signed(value, unit) { return (value >= 0 ? '+' : '−') + num1(Math.abs(value)) + unit; }

  function topicTitle(ticket) {
    return intents[ticket.topic] ? intents[ticket.topic].title : 'Тема не определена';
  }
  function channelLabel(value) { return CHANNELS[value] || 'Не указан'; }
  function handlerLabel(value) { return HANDLERS[value] || 'Не указан'; }
  function priorityLabel(value) { return value === 'high' ? 'Высокий' : 'Обычный'; }
  function stateLabel(ticket) { return ticket.resolved ? 'Решено' : 'В работе'; }

  function durationText(minutes) {
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const mins = minutes % 60;
    const parts = [];
    if (days) parts.push(days + ' д');
    if (hours) parts.push(hours + ' ч');
    if (mins || !parts.length) parts.push(mins + ' мин');
    return parts.join(' ');
  }

  // Срок SLA считается от DEMO_NOW, чтобы демо не зависело от системных часов.
  // Просроченным считается только незакрытое обращение: у решённого срок уже не нарушен.
  function slaInfo(ticket) {
    const due = new Date(ticket.slaDueAt).getTime();
    const deltaMin = Math.round((due - nowMs) / 60000);
    const overdue = !ticket.resolved && deltaMin < 0;
    let text;
    if (deltaMin >= 0) text = 'через ' + durationText(deltaMin);
    else if (overdue) text = 'просрочено на ' + durationText(-deltaMin);
    else text = 'срок истёк, обращение закрыто';
    return { due: due, deltaMin: deltaMin, overdue: overdue, text: text };
  }

  function matches(ticket) {
    switch (state.filter) {
      case 'high': return ticket.priority === 'high';
      case 'overdue': return slaInfo(ticket).overdue;
      case 'bot': return ticket.resolved === true && ticket.handledBy === 'bot';
      default: return true;
    }
  }

  // Сначала свежее обращение со стенда, затем просроченные, высокий приоритет, срок SLA.
  function sorted(list) {
    return list.slice().sort(function (a, b) {
      const freshDiff = Number(!!b.standNew) - Number(!!a.standNew);
      if (freshDiff) return freshDiff;
      const overdueDiff = Number(slaInfo(b).overdue) - Number(slaInfo(a).overdue);
      if (overdueDiff) return overdueDiff;
      const priorityDiff = Number(b.priority === 'high') - Number(a.priority === 'high');
      if (priorityDiff) return priorityDiff;
      return slaInfo(a).due - slaInfo(b).due || a.id.localeCompare(b.id);
    });
  }

  function visibleTickets() { return sorted(state.tickets.filter(matches)); }

  // KPI — сводка по исходному демо-набору (помечено «демо-данные»);
  // локальное закрытие строки меняет состояние в очереди, а не выгрузку метрик.
  function renderKpi() {
    const summary = logic.summarizeTickets(data.tickets);
    setText('kpi-deflection', pct(summary.deflectionRate));
    setText('kpi-fcr', pct(summary.firstContactResolution));
    setText('kpi-aht', num1(summary.avgHandleMin));
    setText('kpi-repeat', pct(summary.repeatRate));
  }

  function appendCell(row, node) {
    const cell = el('td');
    if (node) cell.appendChild(node);
    row.appendChild(cell);
  }

  function renderTable() {
    const body = byId('tickets-body');
    body.textContent = '';
    const rows = visibleTickets();
    rows.forEach(function (ticket) {
      const info = slaInfo(ticket);
      const row = el('tr');
      row.id = 'ticket-row-' + ticket.id;
      row.dataset.ticket = ticket.id;
      if (ticket.id === state.selectedId) row.classList.add('is-open');
      if (ticket.standNew) {
        row.dataset.standNew = 'true';
        row.style.background = 'var(--accent-soft)';
        row.style.boxShadow = 'inset 4px 0 0 var(--accent)';
      }
      row.tabIndex = 0;
      row.setAttribute('aria-label', 'Открыть карточку ' + ticket.id + ', ' + topicTitle(ticket));
      appendCell(row, el('span', 'cell-id', ticket.id));
      appendCell(row, el('span', '', topicTitle(ticket)));
      appendCell(row, el('span', '', channelLabel(ticket.channel)));
      appendCell(row, el('span', '', handlerLabel(ticket.handledBy)));
      appendCell(row, el('span', 'chip ' + (ticket.priority === 'high' ? 'warn' : 'neutral'), priorityLabel(ticket.priority)));
      appendCell(row, info.overdue
        ? el('span', 'chip danger sla-danger', info.text)
        : el('span', info.text.indexOf('закрыто') !== -1 ? '' : 'sla-text', info.text));
      appendCell(row, el('span', 'chip ' + (ticket.resolved ? '' : 'info'), stateLabel(ticket)));
      row.addEventListener('click', function () { openPanel(ticket.id, row); });
      row.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openPanel(ticket.id, row);
        }
      });
      body.appendChild(row);
    });
    setText('queue-count', 'Показано ' + rows.length + ' из ' + state.tickets.length +
      ' обращений · демо-время ' + logic.formatDateRu(DEMO_NOW) + ' (МСК) · сроки SLA от DEMO_NOW');
    reportStandState();
  }

  // -------------------------------------------------------------------------------------------
  // Демо-стенд: событие от приложения игрока (BroadcastChannel или postMessage через стенд)
  // и команды тура. Один и тот же id сообщения может прийти двумя путями — не дублируем.
  // -------------------------------------------------------------------------------------------

  const seenMessages = [];

  function reportStandState() {
    try {
      if (window.parent && window.parent !== window) window.parent.postMessage({
        source: 'ecupis-demo', type: 'stand-state', role: 'operator',
        queue: visibleTickets().map(function (t) { return t.id; }),
        highlighted: (visibleTickets().find(function (t) { return t.standNew; }) || {}).id || null,
        panelId: state.selectedId, panelHidden: byId('ticket-panel').hidden,
        playerCard: !!state.selectedId && /Что игрок видит в приложении:/.test(byId('ticket-operation-body').textContent)
      }, '*');
    } catch (e) { /* standalone-режим: отчитываться некуда */ }
  }

  function openStandTicket(payload) {
    const base = (payload && payload.ticket) || {};
    const id = String(base.id || '');
    if (!id) return;
    if (state.tickets.some(function (item) { return item.id === id; })) {
      openPanel(id, byId('ticket-row-' + id));
      return;
    }
    const ticket = {
      id: id,
      createdAt: DEMO_NOW,
      topic: base.topic || 'handoff',
      operationId: base.operationId || null,
      channel: 'bot',
      handledBy: 'operator',
      resolved: false,
      handleMinutes: 0,
      repeatContact: false,
      priority: base.priority === 'high' ? 'high' : 'normal',
      slaDueAt: new Date(nowMs + 3600000).toISOString(),
      summary: base.summary || 'Описание уточнит оператор',
      collected: (payload && payload.collected) || {},
      missing: (payload && payload.missing) || [],
      transcript: (payload && payload.transcript) || [],
      standNew: true
    };
    state.tickets.unshift(ticket);
    state.filter = 'all';
    FILTERS.forEach(function (f) { byId(f.id).setAttribute('aria-pressed', String(f.key === 'all')); });
    setTab('queue');
    renderTable();
    openPanel(id, byId('ticket-row-' + id));
    showToast('Новое обращение ' + id + ' из приложения игрока');
  }

  function standCommand(msg) {
    if (!msg || msg.source !== 'ecupis-demo' || msg.type !== 'stand-command') return;
    if (msg.target && msg.target !== 'operator') return;
    switch (msg.command) {
      case 'open-ticket':
        if (msg.id) openPanel(msg.id, byId('ticket-row-' + msg.id));
        break;
      case 'close-panel':
        if (!byId('ticket-panel').hidden) closePanel();
        break;
      case 'report': break;
      default: break;
    }
    reportStandState();
  }

  function demoMessage(msg) {
    if (!msg || msg.source !== 'ecupis-demo') return;
    if (msg.type === 'stand-command') { standCommand(msg); return; }
    if (msg.type !== 'ticket-created') return;
    if (msg.id) {
      if (seenMessages.indexOf(msg.id) !== -1) return;
      seenMessages.push(msg.id);
      if (seenMessages.length > 40) seenMessages.shift();
    }
    openStandTicket(msg.payload);
  }

  try {
    if (typeof BroadcastChannel === 'function') {
      const channel = new BroadcastChannel('ecupis-demo');
      channel.addEventListener('message', function (event) { demoMessage(event.data); });
    }
  } catch (e) { /* file://: сообщение перешлёт родительская страница стенда */ }
  window.addEventListener('message', function (event) {
    // Сообщения принимаем только от страницы стенда, в которую встроена консоль.
    if (window.parent === window || event.source !== window.parent) return;
    demoMessage(event.data);
  });
  window.EcupisStandOperator = {
    command: function (msg) { standCommand(Object.assign({ source: 'ecupis-demo', type: 'stand-command' }, msg)); }
  };

  const FILTERS = [
    { id: 'filter-all', key: 'all' },
    { id: 'filter-high', key: 'high' },
    { id: 'filter-overdue', key: 'overdue' },
    { id: 'filter-bot', key: 'bot' }
  ];

  function bindFilters() {
    FILTERS.forEach(function (item) {
      byId(item.id).addEventListener('click', function () {
        state.filter = item.key;
        FILTERS.forEach(function (f) { byId(f.id).setAttribute('aria-pressed', String(f.key === item.key)); });
        renderTable();
      });
    });
  }

  const RESPONSIBLE = {
    bank: 'Банк',
    bookmaker: 'Букмекер',
    user: 'Игрок (защищённый раздел)',
    ecupis: 'ЕЦУПИС'
  };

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

  // Структурированная карточка: обращение пришло из помощника с собранными полями
  // (missing, transcript, collected), а не из демо-набора с одним описанием.
  function isStructured(ticket) {
    return Array.isArray(ticket.missing) || Array.isArray(ticket.transcript) ||
      (ticket.collected && typeof ticket.collected === 'object');
  }

  // Срок текущего этапа словами: когда ожидается переход дальше и как давно он истёк.
  function stageDueText(info) {
    if (!info.etaDueAt) return '';
    const due = logic.formatDateRu(info.etaDueAt);
    if (!info.overdue) return 'ожидаем до ' + due;
    const lateMin = Math.round((nowMs - new Date(info.etaDueAt).getTime()) / 60000);
    return 'срок истёк ' + due + (lateMin > 0 ? ' · просрочено на ' + durationText(lateMin) : '');
  }

  function renderOperation(ticket) {
    const block = byId('ticket-operation');
    const body = byId('ticket-operation-body');
    body.textContent = '';
    const op = ticket.operationId ? operations[ticket.operationId] : null;
    block.hidden = !op;
    if (!op) return;

    const info = logic.explainOperation(op, data.statusCatalog, data.flows, DEMO_NOW);
    body.appendChild(el('p', 'op-title', info.title));
    // Для структурированной карточки пояснение статуса заменяют срок этапа и история обращения.
    if (!isStructured(ticket)) body.appendChild(el('p', '', info.explanation));
    body.appendChild(el('p', 'op-headline',
      (op.type === 'deposit' ? 'Пополнение' : 'Вывод') + ' ' + logic.formatRub(op.amountRub) + ' · ' + op.id + ' · ' + op.bookmaker));

    const meta = el('div', 'op-meta');
    meta.appendChild(el('span', 'chip info', 'Ответственная сторона: ' + (RESPONSIBLE[info.responsible] || info.responsible)));
    if (info.overdue) meta.appendChild(el('span', 'chip danger', 'Срок этапа просрочен'));
    body.appendChild(meta);

    const dueText = stageDueText(info);
    const timeline = el('ul', 'timeline');
    info.timeline.forEach(function (step, index) {
      const item = el('li', step.state === 'done' ? 'done' : step.state === 'current' ? 'current' : '');
      const dot = el('span', 'dot', step.state === 'done' ? '✓' : String(index + 1));
      dot.setAttribute('aria-hidden', 'true');
      item.appendChild(dot);
      const label = el('span', 'step-label', step.label + (step.state === 'current' ? ' — текущий этап' : ''));
      // Срок текущего этапа — прямо под его названием, чтобы этап и срок читались одной строкой зрения.
      if (step.state === 'current' && dueText) label.appendChild(el('span', 'stage-note' + (info.overdue ? ' overdue' : ''), dueText));
      item.appendChild(label);
      timeline.appendChild(item);
    });
    body.appendChild(timeline);

    // Этот блок — признак карточки «как у игрока» для демо-стенда (stand-state.playerCard),
    // поэтому он есть в каждой карточке с операцией; текст — одним абзацем, чтобы карточка
    // оставалась компактной.
    const note = el('div', 'op-note');
    const noteText = el('p');
    noteText.appendChild(el('span', 'muted', 'Что игрок видит в приложении: '));
    // При истёкшем сроке подсказка о передаче оператору уже есть в etaText — не дублируем её.
    noteText.appendChild(document.createTextNode(info.overdue ? info.etaText : info.etaText + '. ' + info.nextStep));
    note.appendChild(noteText);
    body.appendChild(note);
  }

  // ---------------------------------------------------------------------------------------------
  // История обращения: что игрок уже писал и какие ответы получал
  // ---------------------------------------------------------------------------------------------

  const SENDERS = { user: 'Игрок', bot: 'Помощник (бот)', operator: 'Оператор' };
  const SENSITIVE_LABELS = { card: 'номер карты', passport: 'паспорт', code: 'код', password: 'пароль' };
  const MOSCOW_OFFSET_MS = 3 * 3600000;
  const DAY_MS = 86400000;

  // Блок «История обращения» создаётся скриптом: разметка страницы общая для всех обращений,
  // а история есть только у структурированной карточки.
  function ensureHistoryBlock() {
    if (byId('ticket-history')) return;
    const section = el('section', 'panel-block');
    section.id = 'ticket-history';
    section.hidden = true;
    section.appendChild(el('h3', '', 'История обращения'));
    const caption = el('p', 'small muted');
    caption.id = 'ticket-history-caption';
    section.appendChild(caption);
    const list = el('ul', 'history-list');
    list.id = 'ticket-history-list';
    section.appendChild(list);
    byId('ticket-operation').insertAdjacentElement('afterend', section);
  }

  // Сообщения истории: переписка по дням (history), а для нового обращения со стенда —
  // последняя переписка с помощником (transcript).
  function messagesOf(ticket) {
    if (!isStructured(ticket)) return [];
    const source = Array.isArray(ticket.history) && ticket.history.length ? ticket.history : ticket.transcript;
    return (Array.isArray(source) ? source : []).filter(function (message) {
      return message && typeof message === 'object' && typeof message.text === 'string' && message.text.trim();
    });
  }

  // Номер календарного дня в Москве: для подсчёта дней, в которые писал игрок.
  function moscowDay(iso) {
    const time = new Date(iso).getTime();
    return isFinite(time) ? Math.floor((time + MOSCOW_OFFSET_MS) / DAY_MS) : NaN;
  }

  function dayWord(n) { return n === 1 ? 'день' : n >= 2 && n <= 4 ? 'дня' : 'дней'; }

  function joinRu(items) {
    return items.length > 1 ? items.slice(0, -1).join(', ') + ' и ' + items[items.length - 1] : items.join('');
  }

  // Подзаголовок истории: сколько дней подряд игрок обращался, чтобы было видно повторность.
  function historyCaption(messages) {
    const days = [];
    messages.forEach(function (message) {
      if (message.from !== 'user' || !message.at) return;
      const day = moscowDay(message.at);
      if (!days.includes(day)) days.push(day);
    });
    if (days.length < 2 || days.some(function (day) { return !isFinite(day); })) return '';
    days.sort(function (a, b) { return a - b; });
    const inRow = days.every(function (day, index) { return index === 0 || day - days[index - 1] === 1; });
    // Дни перечисляем кратко, если месяц один: «17, 18 и 19 дек.».
    const stamps = days.map(function (day) {
      return logic.formatDateRu(new Date(day * DAY_MS - MOSCOW_OFFSET_MS).toISOString()).split(' ');
    });
    const months = stamps.map(function (stamp) { return stamp[1].replace(/[^а-яё.]/gi, ''); }).filter(function (month, index, all) { return all.indexOf(month) === index; });
    const listing = months.length === 1
      ? joinRu(stamps.map(function (stamp) { return stamp[0]; })) + ' ' + months[0]
      : joinRu(stamps.map(function (stamp) { return stamp.slice(0, 2).join(' '); }));
    return 'Игрок писал ' + days.length + ' ' + dayWord(days.length) + (inRow ? ' подряд: ' : ': ') + listing;
  }

  function renderHistory(ticket) {
    ensureHistoryBlock();
    const block = byId('ticket-history');
    const list = byId('ticket-history-list');
    const messages = messagesOf(ticket);
    block.hidden = !messages.length;
    list.textContent = '';
    if (!messages.length) return;

    const caption = historyCaption(messages);
    const captionNode = byId('ticket-history-caption');
    captionNode.textContent = caption;
    captionNode.hidden = !caption;

    messages.forEach(function (message) {
      const item = el('li', message.from === 'bot' ? 'from-bot' : message.from === 'operator' ? 'from-operator' : 'from-player');
      const meta = el('span', 'history-meta');
      if (message.at) meta.appendChild(el('span', 'when', logic.formatDateRu(message.at)));
      meta.appendChild(el('span', 'who', SENDERS[message.from] || 'Участник'));
      if (message.template) meta.appendChild(el('span', 'chip neutral', 'шаблонный ответ'));
      // Ссылка на другое обращение — чтобы видна была связь повторных контактов.
      if (message.ticketId && message.ticketId !== ticket.id) meta.appendChild(el('span', 'ref', message.ticketId));
      item.appendChild(meta);
      item.appendChild(el('span', 'history-text', '«' + message.text + '»'));
      list.appendChild(item);
    });
  }

  // Что помощник уже собрал и проверил: явные пункты collected.checks, иначе то, что следует
  // из собранных полей обращения, созданного на стенде.
  function checksOf(ticket) {
    const collected = ticket.collected && typeof ticket.collected === 'object' ? ticket.collected : {};
    const explicit = Array.isArray(collected.checks)
      ? collected.checks.filter(function (text) { return typeof text === 'string' && text.trim(); })
      : [];
    if (explicit.length) return explicit;
    const sensitive = Array.isArray(collected.sensitive) ? collected.sensitive : [];
    const derived = [];
    if (collected.operationId) derived.push('Номер операции ' + collected.operationId + ' найден в переписке');
    derived.push(sensitive.length
      ? 'В переписке есть чувствительные данные (' + joinRu(sensitive.map(function (kind) { return SENSITIVE_LABELS[kind] || kind; })) + ') — в карточке они скрыты'
      : 'Чувствительных данных в переписке нет');
    return derived;
  }

  function renderChecks(ticket, host) {
    const checks = checksOf(ticket);
    if (!checks.length) return;
    host.appendChild(el('p', 'small', 'Проверено помощником:'));
    const list = el('ul', 'check-list');
    checks.forEach(function (text) {
      const item = el('li');
      const mark = el('span', 'check-mark', '✓');
      mark.setAttribute('aria-hidden', 'true');
      item.appendChild(mark);
      item.appendChild(el('span', '', text));
      list.appendChild(item);
    });
    host.appendChild(list);
  }

  function renderCardFields(ticket) {
    const list = byId('ticket-collected');
    list.textContent = '';
    fact(list, 'Тема', topicTitle(ticket));
    fact(list, 'Создано', logic.formatDateRu(ticket.createdAt));
    fact(list, 'Канал', channelLabel(ticket.channel));
    fact(list, 'Кто обработал', handlerLabel(ticket.handledBy));
    fact(list, 'Приоритет', priorityLabel(ticket.priority));
    fact(list, 'Номер операции', ticket.operationId || 'не указан');
    fact(list, 'Время обработки, мин', String(ticket.handleMinutes));
    fact(list, 'Повторное обращение', ticket.repeatContact ? 'да' : 'нет');
    fact(list, 'Состояние', stateLabel(ticket));

    const missing = byId('ticket-missing');
    missing.textContent = '';
    if (!ticket.operationId) {
      missing.appendChild(el('p', 'small', 'Номер операции в обращении не указан — связь с платёжным статусом недоступна.'));
    }
    if (!isStructured(ticket)) {
      missing.appendChild(el('p', 'muted small', 'Данные не заполнены: в демо-обращении нет структурированных полей карточки помощника.'));
      return;
    }
    const fields = Array.isArray(ticket.missing) ? ticket.missing : [];
    missing.appendChild(el('p', 'muted small', fields.length
      ? 'Не хватает: ' + fields.join(', ') + '.'
      : 'Все обязательные поля собраны.'));
    renderChecks(ticket, missing);
  }

  function fillPanel(ticket) {
    setText('ticket-panel-id', ticket.id);
    setText('ticket-panel-title', topicTitle(ticket));
    setText('ticket-panel-summary', ticket.summary || 'Описание не заполнено');
    setText('ticket-panel-state', 'Состояние: ' + stateLabel(ticket) + ' · срок SLA: ' + slaInfo(ticket).text);
    renderOperation(ticket);
    renderHistory(ticket);
    renderCardFields(ticket);
    state.suggested = intents[ticket.topic] ? intents[ticket.topic].answer : 'Рекомендуемый ответ для этой темы не задан.';
    setText('ticket-suggest-text', state.suggested);
    byId('ticket-reply').value = '';
    byId('ticket-close').disabled = ticket.resolved === true;
  }

  function openPanel(id, source) {
    const ticket = state.tickets.find(function (item) { return item.id === id; });
    if (!ticket) return;
    state.selectedId = id;
    state.lastFocus = source || document.activeElement;
    const row = byId('ticket-row-' + id);
    if (row) row.classList.add('is-open');
    const panel = byId('ticket-panel');
    panel.hidden = false;
    fillPanel(ticket);
    byId('ticket-panel-close').focus();
    reportStandState();
  }

  function closePanel() {
    byId('ticket-panel').hidden = true;
    const opened = state.selectedId ? byId('ticket-row-' + state.selectedId) : null;
    if (opened) opened.classList.remove('is-open');
    state.selectedId = null;
    if (state.lastFocus && document.contains(state.lastFocus)) state.lastFocus.focus();
    reportStandState();
  }

  function downloadCsv() {
    const rows = visibleTickets().map(function (ticket) {
      return {
        id: ticket.id,
        topic: topicTitle(ticket),
        channel: channelLabel(ticket.channel),
        handledBy: handlerLabel(ticket.handledBy),
        priority: priorityLabel(ticket.priority),
        sla: slaInfo(ticket).text,
        state: stateLabel(ticket),
        minutes: ticket.handleMinutes
      };
    });
    const csv = logic.toCsv(rows, [
      { key: 'id', title: 'Номер' },
      { key: 'topic', title: 'Тема' },
      { key: 'channel', title: 'Канал' },
      { key: 'handledBy', title: 'Кто обработал' },
      { key: 'priority', title: 'Приоритет' },
      { key: 'sla', title: 'Срок SLA' },
      { key: 'state', title: 'Состояние' },
      { key: 'minutes', title: 'Время обработки, мин' }
    ]);
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ocheredi-demo.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 0);
    showToast('Очередь сохранена в ocheredi-demo.csv (демо-данные).');
  }

  function bindPanel() {
    byId('ticket-panel-close').addEventListener('click', closePanel);
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !byId('ticket-panel').hidden) closePanel();
    });
    byId('ticket-reply-suggest').addEventListener('click', function () {
      const area = byId('ticket-reply');
      area.value = state.suggested || '';
      area.focus();
      showToast('Рекомендуемый ответ подставлен в поле.');
    });
    byId('ticket-close').addEventListener('click', function () {
      const ticket = state.tickets.find(function (item) { return item.id === state.selectedId; });
      if (!ticket || ticket.resolved) return;
      ticket.resolved = true;
      renderTable();
      state.lastFocus = byId('ticket-row-' + ticket.id);
      setText('ticket-panel-state', 'Состояние: ' + stateLabel(ticket) + ' · срок SLA: ' + slaInfo(ticket).text);
      byId('ticket-close').disabled = true;
      showToast('Обращение ' + ticket.id + ' закрыто локально, только в демо.');
    });
    byId('ticket-security').addEventListener('click', function () {
      showToast('Обращение передано в службу безопасности (демо, без отправки).');
    });
    byId('queue-csv').addEventListener('click', downloadCsv);
  }

  function setTab(name) {
    const queue = name === 'queue';
    if (!queue && !byId('ticket-panel').hidden) closePanel();
    byId('view-queue').hidden = !queue;
    byId('view-pilot').hidden = queue;
    byId('tab-queue').setAttribute('aria-selected', String(queue));
    byId('tab-pilot').setAttribute('aria-selected', String(!queue));
  }

  function bindTabs() {
    byId('tab-queue').addEventListener('click', function () { setTab('queue'); });
    byId('tab-pilot').addEventListener('click', function () { setTab('pilot'); });
  }

  const PILOT_INPUTS = [
    { id: 'pilot-control-n', key: 'cn', label: 'размер контрольной группы' },
    { id: 'pilot-control-completed', key: 'cc', label: 'число завершивших в контрольной группе' },
    { id: 'pilot-pilot-n', key: 'pn', label: 'размер группы с помощником' },
    { id: 'pilot-pilot-completed', key: 'pc', label: 'число завершивших в группе с помощником' }
  ];

  function num2(value) { return value.toFixed(2).replace('.', ','); }
  function fmtP(value) {
    return value < 0.0001 ? '< 0,0001' : value.toFixed(4).replace('.', ',');
  }

  function readPilotInput(item) {
    const raw = byId(item.id).value.trim();
    if (!raw) return { error: 'Заполните все четыре поля: размеры групп и число завершивших.' };
    const value = Number(raw);
    if (!isFinite(value)) return { error: 'Поле «' + item.label + '» должно содержать число.' };
    return { value: value };
  }

  function renderResultItem(host, label, value) {
    const box = el('div', 'result-item');
    box.appendChild(el('span', 'label', label));
    box.appendChild(el('span', 'value', value));
    host.appendChild(box);
  }

  function renderPilot() {
    const values = {};
    let error = '';
    for (const item of PILOT_INPUTS) {
      const result = readPilotInput(item);
      if (result.error) { error = result.error; break; }
      values[item.key] = result.value;
    }
    if (!error) {
      const all = [values.cn, values.cc, values.pn, values.pc];
      if (all.some(function (value) { return value < 0; }) || values.cn <= 0 || values.pn <= 0) {
        error = 'Размер группы должен быть больше нуля, число завершивших — неотрицательным.';
      } else if (all.some(function (value) { return Math.trunc(value) !== value; })) {
        error = 'Размеры групп и число завершивших должны быть целыми числами.';
      } else if (values.cc > values.cn || values.pc > values.pn) {
        error = 'Число завершивших не может быть больше размера группы. Проверьте обе группы.';
      }
    }

    const errorEl = byId('pilot-error');
    errorEl.hidden = !error;
    errorEl.textContent = error;
    const host = byId('pilot-result');
    host.textContent = '';
    const significance = byId('pilot-significance');
    const controlBar = byId('pilot-control-bar');
    const pilotBar = byId('pilot-pilot-bar');

    if (error) {
      setText('pilot-control-rate', '—');
      setText('pilot-pilot-rate', '—');
      controlBar.style.width = '0%';
      pilotBar.style.width = '0%';
      significance.className = 'chip neutral';
      significance.textContent = 'Результат не рассчитан';
      return;
    }

    const kpis = logic.pilotKpis(
      { n: values.cn, completed: values.cc },
      { n: values.pn, completed: values.pc }
    );
    if (kpis.error) {
      setText('pilot-control-rate', '—');
      setText('pilot-pilot-rate', '—');
      controlBar.style.width = '0%';
      pilotBar.style.width = '0%';
      significance.className = 'chip neutral';
      significance.textContent = 'Результат не рассчитан';
      errorEl.hidden = false;
      errorEl.textContent = 'Нет данных для расчёта: проверьте размеры групп и число завершивших.';
      return;
    }

    setText('pilot-control-rate', pct(kpis.controlRate) + ' · ' + values.cc + ' из ' + values.cn);
    setText('pilot-pilot-rate', pct(kpis.pilotRate) + ' · ' + values.pc + ' из ' + values.pn);
    controlBar.style.width = (kpis.controlRate * 100) + '%';
    pilotBar.style.width = (kpis.pilotRate * 100) + '%';
    byId('pilot-control-bar-wrap').setAttribute('aria-label', 'Доля завершивших в контрольной группе: ' + pct(kpis.controlRate));
    byId('pilot-pilot-bar-wrap').setAttribute('aria-label', 'Доля завершивших в группе с помощником: ' + pct(kpis.pilotRate));

    renderResultItem(host, 'Разница, п. п.', signed(kpis.absLift * 100, ''));
    renderResultItem(host, 'Относительный рост', kpis.relLift === null ? '—' : signed(kpis.relLift * 100, ' %'));
    renderResultItem(host, 'z', num2(kpis.zScore));
    renderResultItem(host, 'p-value', fmtP(kpis.pValue));
    significance.className = 'chip' + (kpis.significant ? '' : ' neutral');
    significance.textContent = (kpis.significant ? 'Различие статистически значимо' : 'Различие не значимо') + ' (порог 0,05)';
  }

  function bindPilot() {
    const groups = data.pilotGroups;
    byId('pilot-control-n').value = String(groups.control.n);
    byId('pilot-control-completed').value = String(groups.control.completed);
    byId('pilot-pilot-n').value = String(groups.pilot.n);
    byId('pilot-pilot-completed').value = String(groups.pilot.completed);
    PILOT_INPUTS.forEach(function (item) {
      byId(item.id).addEventListener('input', renderPilot);
    });
    renderPilot();
  }

  function init() {
    renderKpi();
    renderTable();
    bindFilters();
    bindTabs();
    bindPanel();
    bindPilot();
    setTab('queue');
  }

  init();
})();
