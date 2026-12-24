/*
 * Клиентское веб-приложение «Помощник» — только интерфейс.
 * Вся бизнес-логика вызывается из EcupisLogic, данные — из EcupisData.
 * DOM строится через createElement/textContent: ни одного innerHTML.
 * Работает с file:// без сборки, сети и модулей.
 */
(function () {
  'use strict';

  const data = window.EcupisData;
  const L = window.EcupisLogic;
  const screen = document.getElementById('screen');
  const bottomBar = document.getElementById('bottom-bar');
  const overlay = document.getElementById('overlay-root');

  const KEY_TICKETS = 'ecupis-demo-client-tickets';
  const KEY_NOTIFY = 'ecupis-demo-client-notify';
  const DEMO_CHANNEL = 'ecupis-demo';
  const TOP_ROUTES = ['home', 'ops', 'chat', 'more'];
  const SENSITIVE_WARNING = 'Не присылайте пароли, коды и данные карт — мы их не храним';
  const IDENT_HINT = 'Паспорт, коды и фото документов в чат отправлять не нужно';
  const SECURE_CHECK_TEXT = 'Я понимаю, что откроется официальный защищённый раздел ЕЦУПИС';
  const ORIENTATION = 'Ориентир: в течение рабочего дня, точный срок не обещаем';

  const IDENT_QUESTIONS = [
    { key: 'techError', text: 'Была ли техническая ошибка при отправке анкеты?' },
    { key: 'manualReview', text: 'Сообщили ли вам, что данные отправлены на ручную проверку?' },
    { key: 'dataMatches', text: 'Совпали ли данные анкеты с документом?' },
    { key: 'phoneConfirmed', text: 'Подтверждён ли номер телефона?' },
    { key: 'formFinished', text: 'Заполнена ли анкета до конца?' },
    { key: 'understandsNext', text: 'Понятно ли, что делать дальше?' }
  ];

  const RESPONSIBLE = { bank: 'банк', bookmaker: 'букмекер', ecupis: 'ЕЦУПИС', user: 'вы' };
  const STATE_LABEL = {
    in_progress: 'В работе',
    needs_user: 'Нужно действие',
    done: 'Завершено',
    failed: 'Отклонено'
  };
  const STATE_CHIP = { in_progress: 'info', needs_user: 'warn', done: '', failed: 'danger' };
  const CHAT_ACTIONS = {
    payment_status: ['Показать мои операции', '#/ops'],
    withdrawal_delay: ['Показать мои операции', '#/ops'],
    topup_failed: ['Показать мои операции', '#/ops'],
    identification: ['Пройти диагностику', '#/ident'],
    limits: ['Открыть лимиты', '#/rg'],
    self_exclusion: ['Открыть лимиты', '#/rg'],
    scam_check: ['Проверить контакт', '#/security'],
    tax: ['Налоги и справки', '#/tax'],
    operator: ['Передать оператору', null]
  };

  // -------------------------------------------------------------------------------------------
  // DOM-помощники
  // -------------------------------------------------------------------------------------------

  function el(tag, opts) {
    const node = document.createElement(tag);
    if (opts) {
      for (const key of Object.keys(opts)) {
        const v = opts[key];
        if (v === undefined || v === null || v === false) continue;
        if (key === 'text') node.textContent = String(v);
        else if (key === 'class') node.className = String(v);
        else if (key === 'testid') node.setAttribute('data-testid', String(v));
        else if (key === 'onClick') node.addEventListener('click', v);
        else if (key === 'onInput') node.addEventListener('input', v);
        else if (key === 'onChange') node.addEventListener('change', v);
        else if (key === 'onSubmit') node.addEventListener('submit', v);
        else if (key === 'onKeydown') node.addEventListener('keydown', v);
        else if (key === 'disabled' || key === 'checked') node[key] = true;
        else if (key === 'value') node.value = String(v);
        else node.setAttribute(key, String(v));
      }
    }
    for (let i = 2; i < arguments.length; i++) add(node, arguments[i]);
    return node;
  }

  function add(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      for (const item of child) add(parent, item);
      return;
    }
    parent.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }

  function chip(text, kind, testid) {
    return el('span', { class: 'chip' + (kind ? ' ' + kind : ''), testid: testid, text: text });
  }

  function card(extraClass, children) {
    return el('div', { class: 'card' + (extraClass ? ' ' + extraClass : '') }, children);
  }

  function button(text, testid, onClick, opts) {
    const props = Object.assign({ class: 'btn', text: text, testid: testid }, opts || {});
    if (!props.type) props.onClick = onClick;
    return el('button', props);
  }

  function link(text, href, extraClass, opts) {
    return el('a', Object.assign({ class: extraClass || 'btn-as-link', href: href, text: text }, opts || {}));
  }

  // -------------------------------------------------------------------------------------------
  // Состояние страницы и localStorage (file:// может не давать хранилище)
  // -------------------------------------------------------------------------------------------

  function loadJson(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch (e) {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* В file:// хранилище может быть недоступно: состояние остаётся в памяти страницы. */
    }
  }

  const savedTickets = loadJson(KEY_TICKETS, []);
  const savedNotify = loadJson(KEY_NOTIFY, null);

  const state = {
    lastTop: '#/home',
    chat: [{ from: 'bot', text: 'Здравствуйте! Я помощник. Расскажите, что случилось, или выберите вопрос ниже. В чате нельзя присылать пароли, коды и данные карт.' }],
    chatDraft: '',
    contactDraft: '',
    contactResult: null,
    limitDraft: '',
    limits: Object.assign({}, data.limitsInitial),
    exclusionPeriod: data.limitsInitial.selfExclusionPeriodsDays[0],
    exclusionStatus: null,
    notify: Object.assign({ payments: true, tickets: true, security: true }, savedNotify && typeof savedNotify === 'object' ? savedNotify : {}),
    tickets: Array.isArray(savedTickets) ? savedTickets.filter(function (t) { return t && typeof t === 'object'; }) : [],
    ident: { step: 0, answers: {}, result: null }
  };

  // -------------------------------------------------------------------------------------------
  // Toast и листы
  // -------------------------------------------------------------------------------------------

  let toastTimer = null;
  function showToast(text) {
    const old = overlay.querySelector('.toast');
    if (old) old.remove();
    if (toastTimer) clearTimeout(toastTimer);
    const node = el('div', { class: 'toast', role: 'status', 'aria-live': 'polite', text: text });
    overlay.appendChild(node);
    toastTimer = setTimeout(function () {
      node.remove();
      toastTimer = null;
    }, 3600);
  }

  let lastFocused = null;
  function closeSheet() {
    const active = document.getElementById('active-sheet');
    if (!active) return;
    active.remove();
    if (lastFocused && document.contains(lastFocused)) {
      try { lastFocused.focus(); } catch (e) { /* элемент мог исчезнуть при перерисовке */ }
    }
    lastFocused = null;
  }

  function openSheet(sheet) {
    closeSheet();
    lastFocused = document.activeElement;
    const backdrop = el('div', {
      class: 'sheet-backdrop',
      id: 'active-sheet',
      onClick: function (e) { if (e.target === backdrop) closeSheet(); }
    }, sheet);
    overlay.appendChild(backdrop);
    const focusable = sheet.querySelector('button, input, select, a[href]');
    if (focusable) focusable.focus();
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && document.getElementById('active-sheet')) closeSheet();
  });

  function openSecureSheet() {
    const check = el('input', { type: 'checkbox', testid: 'secure-checkbox', id: 'secure-cb' });
    const go = button('Перейти', 'secure-confirm', function () {
      closeSheet();
      showToast('В демо переход отключён');
    }, { class: 'btn block', disabled: true });
    check.addEventListener('change', function () { go.disabled = !check.checked; });
    openSheet(el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Официальный защищённый раздел' },
      el('h2', { text: 'Защищённый раздел' }),
      el('p', { class: 'lede', text: 'Чувствительные операции выполняются только в официальном защищённом разделе ЕЦУПИС. В демо переход отключён.' }),
      el('label', { class: 'check-line', for: 'secure-cb' }, check, el('span', { text: SECURE_CHECK_TEXT })),
      el('div', { class: 'sheet-actions' },
        go,
        button('Отменить', null, closeSheet, { class: 'btn secondary block' })
      )
    ));
  }

  function topicTitle(id) {
    for (const intent of data.faqIntents) {
      if (intent.id === id) return intent.title;
    }
    return id === 'sensitive_data' || id === 'handoff' ? 'Другое обращение' : 'Обращение';
  }

  function collectedText(preview) {
    const parts = [];
    const c = preview.collected || {};
    parts.push(c.operationId ? 'номер операции ' + c.operationId : 'номер операции не указан');
    parts.push(c.sensitive && c.sensitive.length ? 'чувствительные данные замаскированы (' + c.sensitive.join(', ') + ')' : 'чувствительных данных нет');
    return parts.join('; ');
  }

  function ticketContext(extra) {
    return Object.assign({
      operations: data.operations,
      statusCatalog: data.statusCatalog,
      intentCatalog: data.faqIntents,
      now: data.DEMO_NOW
    }, extra || {});
  }

  // -------------------------------------------------------------------------------------------
  // Демо-стенд: публикация события о новом обращении и приём команд тура.
  // HTTP: BroadcastChannel('ecupis-demo') между iframe; file://: родительская страница
  // стенда пересылает то же сообщение в iframe оператора через window.postMessage.
  // -------------------------------------------------------------------------------------------

  let demoChannel = null;
  let demoSeq = 0;
  try {
    if (typeof BroadcastChannel === 'function') demoChannel = new BroadcastChannel(DEMO_CHANNEL);
  } catch (e) {
    /* На file:// канал может быть недоступен: работает пересылка через стенд. */
  }

  function publishDemo(type, payload) {
    const msg = { source: 'ecupis-demo', type: type, id: 'client-' + (++demoSeq) + '-' + Date.now(), payload: payload };
    if (demoChannel) {
      try { demoChannel.postMessage(msg); } catch (e) { /* канал мог закрыться */ }
    }
    try {
      if (window.parent && window.parent !== window) window.parent.postMessage(msg, '*');
    } catch (e) { /* доступ к родителю мог быть закрыт */ }
  }

  function reportStandState() {
    try {
      if (window.parent && window.parent !== window) window.parent.postMessage({
        source: 'ecupis-demo', type: 'stand-state', role: 'client',
        route: location.hash, sheet: !!document.getElementById('active-sheet'),
        tickets: state.tickets.map(function (t) { return t.id; })
      }, '*');
    } catch (e) { /* standalone-режим: отчитываться некуда */ }
  }

  function standEscalate(operationId, submit) {
    const op = data.operations.find(function (item) { return item.id === operationId; });
    const text = op
      ? 'Прошу проверить операцию ' + op.id + ': ' + explain(op).title.toLowerCase()
      : 'Прошу проверить операцию';
    openTicketSheet([{ from: 'user', text: text }], op ? { operation: op, operationId: op.id } : {});
    if (submit) {
      const send = overlay.querySelector('[data-testid="ticket-create"]');
      if (send) send.click();
    }
  }

  function standCommand(msg) {
    if (!msg || msg.source !== 'ecupis-demo' || msg.type !== 'stand-command') return;
    if (msg.target && msg.target !== 'client') return;
    switch (msg.command) {
      case 'navigate':
        closeSheet();
        if (msg.hash) navigate(msg.hash);
        break;
      case 'open-escalate':
        closeSheet();
        if (msg.operationId) navigate('#/ops/' + msg.operationId);
        standEscalate(msg.operationId || 'OP-1005', !!msg.submit);
        break;
      case 'click': {
        const node = msg.testid ? document.querySelector('[data-testid="' + msg.testid + '"]') : null;
        if (node) node.click();
        break;
      }
      case 'report': break;
      default: break;
    }
    reportStandState();
  }

  window.addEventListener('message', function (event) {
    // Команды принимаем только от страницы стенда, в которую встроено приложение.
    if (window.parent === window || event.source !== window.parent) return;
    standCommand(event.data);
  });
  window.EcupisStandClient = {
    command: function (msg) { standCommand(Object.assign({ source: 'ecupis-demo', type: 'stand-command' }, msg)); }
  };

  function createTicket(preview) {
    const ticket = {
      id: 'DM-' + (state.tickets.length + 1),
      topic: preview.topic,
      topicTitle: topicTitle(preview.topic),
      summary: preview.summary || 'Описание уточнит оператор',
      operationId: preview.operationId || null,
      priority: preview.priority,
      status: 'Принято'
    };
    state.tickets.unshift(ticket);
    saveJson(KEY_TICKETS, state.tickets);
    publishDemo('ticket-created', {
      ticket: ticket,
      collected: preview.collected || {},
      missing: preview.missing || [],
      transcript: preview.transcript || []
    });
    reportStandState();
    return ticket;
  }

  function openTicketSheet(messages, context) {
    const preview = L.buildTicketFromChat(messages, ticketContext(context));
    openSheet(el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Предпросмотр обращения' },
      el('h2', { text: 'Передать оператору' }),
      card('flat stack-tight', [
        el('div', { class: 'kv', testid: 'ticket-preview' },
          el('span', { class: 'small muted', text: 'Тема: ' + topicTitle(preview.topic) }),
          el('span', { text: 'Краткое описание: ' + (preview.summary || 'вопрос уточнит оператор') }),
          el('span', { class: 'small', text: 'Что уже собрано: ' + collectedText(preview) }),
          el('span', { class: 'small', text: 'Чего не хватает: ' + (preview.missing.length ? preview.missing.join(', ') : 'ничего, данных достаточно') })
        )
      ]),
      el('p', { class: 'hint', text: 'Оператору не придётся переспрашивать' }),
      el('div', { class: 'sheet-actions' },
        button('Отправить', 'ticket-create', function () {
          const ticket = createTicket(preview);
          closeSheet();
          showToast('Обращение ' + ticket.id + ' принято');
          navigate('#/tickets');
        }, { class: 'btn block' }),
        button('Отменить', null, closeSheet, { class: 'btn secondary block' })
      )
    ));
  }

  // -------------------------------------------------------------------------------------------
  // Маршрутизация и нижняя панель
  // -------------------------------------------------------------------------------------------

  function parseRoute() {
    const raw = (location.hash || '').replace(/^#\/?/, '') || 'home';
    const parts = raw.split('/').filter(Boolean);
    let param = null;
    try { param = parts[1] ? decodeURIComponent(parts[1]) : null; } catch (e) { param = parts[1]; }
    return { name: parts[0] || 'home', param: param, raw: raw };
  }

  function navigate(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  function isTop(name) { return TOP_ROUTES.indexOf(name) !== -1; }

  function parentRoute(route) {
    if (route.name === 'ops' && route.param) return '#/ops';
    return state.lastTop || '#/home';
  }

  function defaultBack() { navigate(parentRoute(parseRoute())); }

  function setTabBar(active) {
    bottomBar.className = 'bottom-bar tab-bar';
    bottomBar.setAttribute('aria-label', 'Вкладки');
    bottomBar.replaceChildren();
    const tabs = [
      ['home', 'Главная', 'tab-home'],
      ['ops', 'Операции', 'tab-ops'],
      ['chat', 'Помощник', 'tab-assistant'],
      ['more', 'Ещё', 'tab-more']
    ];
    for (const item of tabs) {
      const key = item[0];
      bottomBar.appendChild(el('button', {
        class: 'tab' + (key === active ? ' active' : ''),
        testid: item[2],
        'aria-label': item[1],
        'aria-current': key === active ? 'page' : undefined,
        onClick: function () { navigate('#/' + key); }
      }, el('span', { class: 'tab-label', text: item[1] }), el('span', { class: 'tab-dot', 'aria-hidden': 'true' })));
    }
  }

  function setActionBar(mainNode, backFn) {
    bottomBar.className = 'bottom-bar action-bar';
    bottomBar.setAttribute('aria-label', 'Действия экрана');
    bottomBar.replaceChildren(
      el('button', { class: 'btn secondary back-btn', testid: 'back-btn', text: '← Назад', onClick: backFn || defaultBack }),
      mainNode || el('span', { class: 'bar-spacer' })
    );
  }

  function mainButton(text, testid, onClick, opts) {
    return button(text, testid, onClick, Object.assign({ class: 'btn main-action' }, opts || {}));
  }

  // -------------------------------------------------------------------------------------------
  // Общие данные интерфейса (только представление, без пересчёта бизнес-логики)
  // -------------------------------------------------------------------------------------------

  function typeLabel(op) { return op.type === 'deposit' ? 'Пополнение' : 'Вывод'; }

  function sortedOperations() {
    return data.operations.slice().sort(function (a, b) {
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });
  }

  function explain(op) { return L.explainOperation(op); }

  function stateChip(op) {
    const e = explain(op);
    return chip(STATE_LABEL[e.state] || e.state, STATE_CHIP[e.state] || 'neutral');
  }

  function refreshToast() {
    const checkTime = L.formatDateRu(data.DEMO_NOW).split(', ')[1] || '';
    showToast('Статус не изменился, проверено в ' + checkTime);
  }

  function opCard(op) {
    return el('a', { class: 'card op-card', href: '#/ops/' + op.id, testid: 'op-card-' + op.id, 'aria-label': typeLabel(op) + ' ' + L.formatRub(op.amountRub) + ', ' + op.id },
      el('div', { class: 'row between' },
        el('span', { class: 'amount', text: L.formatRub(op.amountRub) }),
        stateChip(op)
      ),
      el('span', { class: 'op-meta', text: typeLabel(op) + ' · ' + op.bookmaker + ' · ' + op.id })
    );
  }

  // -------------------------------------------------------------------------------------------
  // 1. Главная
  // -------------------------------------------------------------------------------------------

  // Карточка «Что с моими деньгами» ведёт на операцию, которая первой требует внимания:
  // просроченную, затем ту, где нужно действие игрока; если таких нет — на последнюю.
  function attentionHint(op) {
    const info = explain(op);
    if (info.overdue) return 'Срок этапа истёк — открыть и передать оператору →';
    if (info.state === 'needs_user') return 'Нужно ваше действие — открыть операцию →';
    if (info.state === 'failed') return 'Платёж не прошёл — открыть операцию →';
    return 'Открыть статус операции →';
  }

  function attentionAria(op) {
    const info = explain(op);
    const which = info.overdue ? 'операцию с истёкшим сроком этапа'
      : info.state === 'needs_user' || info.state === 'failed' ? 'операцию, требующую внимания'
        : 'последнюю операцию';
    return 'Что с моими деньгами: открыть ' + which + ' ' + op.id;
  }

  function renderHome() {
    setTabBar('home');
    const focus = L.pickAttentionOperation(data.operations, data.statusCatalog, data.DEMO_NOW);
    const overdue = focus && explain(focus).overdue;
    screen.append(
      el('div', { class: 'stack-tight' },
        el('span', { class: 'eyebrow', text: 'Сервисный помощник' }),
        el('h1', { text: 'Помощник' }),
        el('p', { class: 'lede', text: 'Спокойно разберёмся с платежами, идентификацией и безопасностью.' })
      ),
      focus ? el('a', { class: 'card hero-card', href: '#/ops/' + focus.id, testid: 'home-hero', 'aria-label': attentionAria(focus) },
        el('div', { class: 'hero-head' },
          el('h2', { text: 'Что с моими деньгами' }),
          [stateChip(focus), overdue ? chip('Срок этапа истёк', 'warn', 'home-hero-overdue') : null]
        ),
        el('span', { class: 'amount', text: L.formatRub(focus.amountRub) }),
        el('span', { class: 'op-meta', text: typeLabel(focus) + ' · ' + focus.bookmaker + ' · ' + focus.id }),
        el('span', { class: 'hint', text: attentionHint(focus) })
      ) : null
    );
    const actions = [
      ['Проверить платёж', '#/ops'],
      ['Идентификация', '#/ident'],
      ['Написать помощнику', '#/chat'],
      ['Безопасность', '#/security'],
      ['Ответственная игра', '#/rg'],
      ['Налоги и справки', '#/tax']
    ];
    screen.append(el('div', { class: 'grid-actions' }, actions.map(function (a) {
      return el('a', { class: 'card action-card', href: a[1] },
        el('span', { text: a[0] }),
        el('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' })
      );
    })));
  }

  // -------------------------------------------------------------------------------------------
  // 2. Операции и деталь операции
  // -------------------------------------------------------------------------------------------

  function renderOps() {
    setTabBar('ops');
    screen.append(
      el('div', { class: 'stack-tight' },
        el('h2', { text: 'Операции' }),
        el('p', { class: 'lede', text: 'Статус каждого платежа простым языком.' })
      ),
      el('div', { class: 'op-list' }, sortedOperations().map(opCard))
    );
  }

  function renderOpDetail(param) {
    const op = data.operations.find(function (item) { return item.id === param; });
    if (!op) {
      setActionBar(null, function () { navigate('#/ops'); });
      screen.append(el('h2', { text: 'Операция не найдена' }), el('p', { class: 'lede', text: 'Вернитесь к списку операций.' }));
      return;
    }
    const e = explain(op);
    const items = e.timeline.map(function (step, index) {
      const note = step.state === 'done' ? 'Готово' : step.state === 'current' ? 'Сейчас' : 'Далее';
      return el('li', { class: step.state },
        el('span', { class: 'dot', 'aria-hidden': 'true', text: step.state === 'done' ? '✓' : String(index + 1) }),
        el('span', {}, el('span', { text: step.label }), el('span', { class: 'stage-note', text: ' · ' + note }))
      );
    });

    const escalate = function () {
      openTicketSheet([{ from: 'user', text: 'Прошу проверить операцию ' + op.id + ': ' + e.title.toLowerCase() }], { operation: op, operationId: op.id });
    };
    // Когда срок этапа истёк, главным действием становится передача оператору, а проверка статуса уходит в тело экрана.
    if (e.canEscalate) {
      setActionBar(mainButton('Передать оператору', 'op-escalate', escalate), function () { navigate('#/ops'); });
    } else {
      setActionBar(mainButton('Обновить статус', 'op-refresh', refreshToast), function () { navigate('#/ops'); });
    }
    screen.append(
      el('div', { class: 'stack-tight' },
        el('span', { class: 'eyebrow', text: typeLabel(op) + ' · ' + op.id }),
        el('h2', { text: e.title }),
        el('div', { class: 'chips-row' },
          chip(STATE_LABEL[e.state] || e.state, STATE_CHIP[e.state] || 'neutral', 'op-status'),
          e.overdue ? chip('Срок этапа истёк', 'warn') : null,
          chip('Отвечает: ' + (RESPONSIBLE[e.responsible] || e.responsible), 'neutral')
        ),
        el('p', { class: 'lede', text: e.explanation })
      ),
      card('', [
        el('h3', { text: 'Этапы' }),
        el('ul', { class: 'timeline', testid: 'op-timeline' }, items),
        el('p', { class: 'hint', text: e.etaText.charAt(0).toUpperCase() + e.etaText.slice(1) })
      ]),
      card('', [
        el('h3', { text: 'Что дальше' }),
        el('p', { class: 'lede', text: e.nextStep })
      ]),
      el('div', { class: 'stack-tight' },
        e.canEscalate
          ? button('Обновить статус', 'op-refresh', refreshToast, { class: 'btn secondary block' })
          : button('Передать оператору', 'op-escalate', escalate, { class: 'btn secondary block', disabled: true }),
        e.secureFlow ? button('Продолжить в защищённом разделе', 'secure-go', openSecureSheet, { class: 'btn secondary block' }) : null,
        el('p', { class: 'note', text: e.canEscalate ? 'Обращение можно передать оператору.' : 'Эскалация станет доступна, когда истечёт срок этапа.' })
      )
    );
  }

  function renderMore() {
    setTabBar('more');
    const items = [
      ['Обращения', 'Созданные за сессию', '#/tickets'],
      ['Безопасность', 'Проверить, кто вам написал', '#/security'],
      ['Ответственная игра', 'Лимиты и самоисключение', '#/rg'],
      ['Уведомления', 'Платежи, обращения, безопасность', '#/notify'],
      ['Налоги и справки', 'Выгрузка операций', '#/tax']
    ];
    screen.append(
      el('div', { class: 'stack-tight' }, el('h2', { text: 'Ещё' })),
      el('div', { class: 'stack-tight' }, items.map(function (item) {
        return el('a', { class: 'card more-item', href: item[2] },
          el('span', { class: 'stack-tight' }, el('span', { text: item[0] }), el('span', { class: 'small muted', text: item[1] })),
          el('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' })
        );
      }))
    );
  }

  // -------------------------------------------------------------------------------------------
  // 3. Идентификация: один вопрос на экран
  // -------------------------------------------------------------------------------------------

  function identBack() {
    if (state.ident.result) {
      state.ident.result = null;
      state.ident.step = IDENT_QUESTIONS.length - 1;
      render();
      return;
    }
    if (state.ident.step > 0) { state.ident.step -= 1; render(); return; }
    defaultBack();
  }

  function identAnswer(value) {
    const key = IDENT_QUESTIONS[state.ident.step].key;
    if (value === undefined) delete state.ident.answers[key];
    else state.ident.answers[key] = value;
    state.ident.step += 1;
    if (state.ident.step >= IDENT_QUESTIONS.length) {
      state.ident.result = L.diagnoseIdentification(state.ident.answers, data.identExitPoints);
    }
    render();
  }

  function renderIdentResult() {
    const r = state.ident.result;
    setActionBar(
      r.route === 'operator'
        ? mainButton('Передать оператору', 'op-escalate', function () { openTicketSheet([{ from: 'user', text: 'Нужна помощь с идентификацией: ' + r.title }], {}); })
        : mainButton('Продолжить в защищённом разделе', 'secure-go', openSecureSheet),
      identBack
    );
    screen.append(
      el('div', { class: 'stack-tight' }, el('h2', { text: 'Результат диагностики' }), el('p', { class: 'hint', text: IDENT_HINT })),
      card('', [
        el('div', { class: 'stack-tight', testid: 'ident-result' },
          chip(r.route === 'operator' ? 'Маршрут: оператор' : 'Маршрут: своими силами', r.route === 'operator' ? 'warn' : ''),
          el('h3', { text: r.title }),
          el('p', { class: 'lede', text: r.nextStep })
        )
      ]),
      button('Пройти заново', null, function () {
        state.ident = { step: 0, answers: {}, result: null };
        render();
      }, { class: 'btn secondary block' })
    );
  }

  function renderIdent() {
    if (state.ident.result) { renderIdentResult(); return; }
    const index = state.ident.step;
    const q = IDENT_QUESTIONS[index];
    const progress = Math.round(((index + 1) / IDENT_QUESTIONS.length) * 100);
    setActionBar(button('Да', 'ident-yes', function () { identAnswer(true); }, { class: 'btn main-action' }), identBack);
    screen.append(
      el('div', { class: 'stack-tight' },
        el('h2', { text: 'Идентификация' }),
        el('p', { class: 'hint', text: IDENT_HINT })
      ),
      el('div', { class: 'progress' },
        el('span', { class: 'small muted', text: 'Шаг ' + (index + 1) + ' из ' + IDENT_QUESTIONS.length }),
        el('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Прогресс диагностики', 'aria-valuenow': String(index + 1), 'aria-valuemin': '0', 'aria-valuemax': String(IDENT_QUESTIONS.length) },
          el('span', { style: 'width:' + progress + '%' }))
      ),
      card('', [
        el('h3', { text: q.text }),
        el('div', { class: 'quick-row' },
          button('Нет', 'ident-no', function () { identAnswer(false); }, { class: 'btn secondary' }),
          button('Не знаю', 'ident-unknown', function () { identAnswer(undefined); }, { class: 'btn secondary' })
        )
      ])
    );
  }

  // -------------------------------------------------------------------------------------------
  // 4. Помощник (чат)
  // -------------------------------------------------------------------------------------------

  function handleUserText(displayText, classifyText) {
    const source = String(displayText || '').trim();
    if (!source) return;
    const redacted = L.redactSensitive(source);
    const shown = redacted.text;
    state.chat.push({ from: 'user', text: shown });
    const result = L.classifyIntent(classifyText === undefined ? source : classifyText, data.faqIntents);
    const intent = result.intent;

    if (intent === 'sensitive_data') {
      state.chat.push({ from: 'bot', text: SENSITIVE_WARNING, warning: true, note: 'Ваше сообщение показано с маскировкой.' });
    } else if (intent === 'handoff') {
      state.chat.push({ from: 'bot', text: 'Не уверен, что понял вас. Передать оператору?', action: ['Передать оператору', null] });
    } else {
      const found = data.faqIntents.find(function (i) { return i.id === intent; });
      state.chat.push({ from: 'bot', text: found ? found.answer : 'Не уверен, что понял вас. Передать оператору?', action: CHAT_ACTIONS[intent] || ['Передать оператору', null] });
    }
    state.chatDraft = '';
    render();
  }

  function sendChat() {
    handleUserText(state.chatDraft);
  }

  function chatBubble(message) {
    const node = el('div', {
      class: 'bubble ' + (message.from === 'bot' ? 'bot' : 'user') + (message.warning ? ' warning' : ''),
      testid: message.from === 'bot' ? 'chat-msg-bot' : 'chat-msg-user'
    }, el('span', { text: message.text }));
    if (message.note) node.appendChild(el('div', { class: 'note', text: message.note }));
    if (message.action) {
      const label = message.action[0];
      const route = message.action[1];
      node.appendChild(el('div', { class: 'msg-action' },
        button(label, null, function () { if (route) navigate(route); else openTicketSheet(state.chat, {}); }, { class: 'btn secondary' })
      ));
    }
    return node;
  }

  function renderChat() {
    setTabBar('chat');
    const quick = data.faqIntents.map(function (intent) {
      // «Проверка контакта» классифицируется естественным вопросом с тем же смыслом.
      const query = intent.id === 'scam_check' ? 'Это официальный канал?' : intent.title;
      return el('button', {
        class: 'chip', type: 'button', text: intent.title,
        onClick: function () { handleUserText(intent.title, query); }
      });
    });
    const log = el('div', { class: 'chat-log', role: 'log', 'aria-label': 'Диалог с помощником' }, state.chat.map(chatBubble));
    screen.append(
      el('div', { class: 'stack-tight' }, el('h2', { text: 'Помощник' }), el('p', { class: 'lede', text: 'Отвечу на вопрос и, если нужно, передам обращение оператору.' })),
      log,
      el('div', { class: 'stack-tight' },
        el('span', { class: 'section-title', text: 'Частые вопросы' }),
        el('div', { class: 'quick-row' }, quick)
      ),
      el('form', { class: 'compose', onSubmit: function (e) { e.preventDefault(); sendChat(); } },
        el('label', { class: 'sr-only', for: 'chat-input', text: 'Сообщение помощнику' }),
        el('div', { class: 'compose-row' },
          el('input', {
            class: 'field', id: 'chat-input', testid: 'chat-input', type: 'text',
            placeholder: 'Напишите вопрос', autocomplete: 'off', value: state.chatDraft,
            onInput: function (e) { state.chatDraft = e.target.value; }
          }),
          button('Отправить', 'chat-send', sendChat, { type: 'submit' })
        ),
        button('Передать оператору', 'chat-handoff', function () { openTicketSheet(state.chat, {}); }, { class: 'btn ghost block' })
      )
    );
    log.scrollTop = log.scrollHeight;
  }

  // -------------------------------------------------------------------------------------------
  // 5. Ещё и обращения
  // -------------------------------------------------------------------------------------------

  function renderTickets() {
    setActionBar(mainButton('Написать помощнику', null, function () { navigate('#/chat'); }));
    screen.append(
      el('div', { class: 'stack-tight' }, el('h2', { text: 'Обращения' }), el('p', { class: 'lede', text: 'Обращения, созданные в этой демо-сессии.' }))
    );
    if (!state.tickets.length) {
      screen.append(card('', [
        el('p', { text: 'Обращений пока нет.' }),
        el('p', { class: 'hint', text: 'Напишите помощнику или передайте оператору операцию с истёкшим сроком.' })
      ]));
      return;
    }
    screen.append(el('div', { class: 'stack-tight' }, state.tickets.map(function (t) {
      return card('', [
        el('div', { class: 'stack-tight', testid: 'ticket-item' },
          el('div', { class: 'row between' },
            el('span', { class: 'small muted', text: t.id }),
            chip(t.status || 'Принято', '')
          ),
          el('h3', { text: t.topicTitle || 'Обращение' }),
          el('p', { class: 'lede', text: t.summary || '' }),
          t.operationId ? el('p', { class: 'small muted', text: 'Операция: ' + t.operationId }) : null,
          el('p', { class: 'note', text: ORIENTATION })
        )
      ]);
    })));
  }

  // -------------------------------------------------------------------------------------------
  // 6. Безопасность
  // -------------------------------------------------------------------------------------------

  function channelLabel(channel) {
    const kind = channel.type === 'bot' ? 'Бот' : channel.type === 'site' ? 'Сайт' : channel.type === 'channel' ? 'Канал' : 'Канал';
    return kind + ': ' + (channel.handle || channel.host || '');
  }

  function verdictCard(result) {
    const text = result.verdict === 'official'
      ? 'Это официальный канал'
      : result.verdict === 'suspicious'
        ? 'Похоже на мошенников'
        : 'Нет в списке официальных каналов, не доверяйте просьбам о кодах';
    const kind = result.verdict === 'official' ? '' : result.verdict === 'suspicious' ? 'danger' : 'neutral';
    const children = [el('div', { class: 'row' }, chip(text, kind)), el('p', { class: 'lede', text: text })];
    if (result.reasons && result.reasons.length) {
      children.push(el('ul', { class: 'list-plain' }, result.reasons.map(function (reason) {
        return el('li', {}, el('span', { 'aria-hidden': 'true', text: '•' }), el('span', { text: reason }));
      })));
    }
    return card('verdict-card ' + result.verdict, [el('div', { class: 'stack-tight', testid: 'contact-verdict' }, children)]);
  }

  function renderSecurity() {
    setActionBar(mainButton('Проверить', 'contact-check', function () {
      state.contactResult = L.checkContact(state.contactDraft, data.officialChannels);
      render();
    }));
    screen.append(
      el('div', { class: 'stack-tight' }, el('h2', { text: 'Безопасность' }), el('p', { class: 'lede', text: 'Проверьте, кто вам написал, и не переходите по подозрительным ссылкам.' })),
      el('label', { class: 'field-label' },
        el('span', { text: 'Кто вам написал: ссылка, ник бота или домен' }),
        el('input', {
          class: 'field', testid: 'contact-input', type: 'text', placeholder: '@example_bot или demo.example',
          value: state.contactDraft, autocomplete: 'off',
          onInput: function (e) { state.contactDraft = e.target.value; }
        })
      )
    );
    if (state.contactResult) screen.append(verdictCard(state.contactResult));
    screen.append(button('Сообщить в службу безопасности', null, function () {
      showToast('В демо сообщение в службу безопасности не отправляется');
    }, { class: 'btn secondary block' }));
    screen.append(
      card('', [
        el('h3', { text: 'Официальные каналы (демо)' }),
        el('ul', { class: 'list-plain' }, data.officialChannels.map(function (c) {
          return el('li', {}, el('span', { 'aria-hidden': 'true', text: '•' }), el('span', { text: channelLabel(c) }));
        }))
      ]),
      el('p', { class: 'rule', text: 'Никому не сообщайте коды из СМС и пароли.' })
    );
  }

  // -------------------------------------------------------------------------------------------
  // 7. Ответственная игра: лимиты и самоисключение
  // -------------------------------------------------------------------------------------------

  function exclusionStatusText() {
    const s = state.exclusionStatus;
    if (!s) return 'Статус: без ограничений (демо)';
    if (s.status === 'needs_confirmation') return 'Нужно подтверждение — статус не изменён';
    if (s.status === 'active') return 'Самоисключение активно: ' + s.periodDays + ' дней (демо)';
    return 'Статус: без ограничений (демо)';
  }

  function openExclusionSheet() {
    const check = L.requestSelfExclusion(state.limits, state.exclusionPeriod, false);
    state.exclusionStatus = check;
    render();
    openSheet(el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Подтверждение самоисключения' },
      el('h2', { text: 'Подтвердить самоисключение' }),
      el('p', { class: 'lede', text: 'Срок: ' + state.exclusionPeriod + ' дней. На выбранный срок операции и вход ограничиваются. Отменить самоисключение раньше срока нельзя.' }),
      el('p', { class: 'hint', text: 'Пока вы не подтвердите решение, статус не меняется. Демо-значения; реальные правила задаёт ЕЦУПИС.' }),
      el('div', { class: 'sheet-actions' },
        button('Подтвердить самоисключение', 'exclusion-confirm', function () {
          const result = L.requestSelfExclusion(state.limits, state.exclusionPeriod, true);
          state.exclusionStatus = result;
          closeSheet();
          render();
          showToast(result.status === 'active' ? 'Самоисключение активно (демо)' : 'Проверьте выбранный срок');
        }, { class: 'btn danger block' }),
        button('Отменить', null, closeSheet, { class: 'btn secondary block' })
      )
    ));
  }

  function applyLimit() {
    const result = L.applyLimitChange(state.limits, state.limitDraft, data.DEMO_NOW);
    if (result.error) {
      showToast('Проверьте значение: целое число от 1 до ' + state.limits.maxAllowed);
      return;
    }
    const previous = state.limits.dailyLimit;
    state.limits = result;
    if (result.pending) showToast('Увеличение вступит в силу через ' + state.limits.coolingOffHours + ' часа');
    else showToast(result.dailyLimit < previous ? 'Лимит уменьшен сразу' : 'Лимит сохранён');
    render();
  }

  function fastForward() {
    const now = Date.parse(data.DEMO_NOW) + 25 * 3600000;
    state.limits = L.resolvePending(state.limits, now);
    showToast('Показано через 25 часов: отложенное увеличение применено');
    render();
  }

  function renderRg() {
    setActionBar(mainButton('Изменить', 'limit-apply', applyLimit));
    screen.append(
      el('div', { class: 'stack-tight' }, el('h2', { text: 'Ответственная игра' }), el('p', { class: 'lede', text: 'Лимиты и добровольный перерыв — без рекламы ставок.' })),
      card('stack-tight', [
        el('span', { class: 'small muted', text: 'Текущий дневной лимит' }),
        el('span', { class: 'amount', text: L.formatRub(state.limits.dailyLimit) })
      ]),
      el('label', { class: 'field-label' },
        el('span', { text: 'Новый дневной лимит, ₽' }),
        el('input', {
          class: 'field', testid: 'limit-input', type: 'number', min: '1', max: String(state.limits.maxAllowed), step: '1',
          placeholder: String(state.limits.dailyLimit), value: state.limitDraft,
          onInput: function (e) { state.limitDraft = e.target.value; }
        })
      )
    );
    if (state.limits.pending) {
      screen.append(card('', [
        el('div', { class: 'stack-tight', testid: 'limit-pending' },
          el('h3', { text: 'Увеличение отложено' }),
          el('p', { class: 'lede', text: 'Новый лимит ' + L.formatRub(state.limits.pending.value) + ' вступит в силу через ' + state.limits.coolingOffHours + ' часа.' }),
          el('p', { class: 'hint', text: 'Применить раньше нельзя: пауза для обдумывания.' }),
          button('Показать через 25 часов', 'limit-fast-forward', fastForward, { class: 'btn secondary block' })
        )
      ]));
    }
    screen.append(card('', [
      el('div', { class: 'stack-tight' },
        el('h3', { text: 'Самоисключение' }),
        el('p', { class: 'hint', text: 'Добровольный перерыв на выбранный срок.' }),
        el('label', { class: 'field-label' },
          el('span', { text: 'Срок' }),
          el('select', {
            class: 'field', testid: 'exclusion-period',
            onChange: function (e) { state.exclusionPeriod = Number(e.target.value); }
          }, data.limitsInitial.selfExclusionPeriodsDays.map(function (days) {
            return el('option', {
              value: String(days), text: days + ' дней',
              selected: days === state.exclusionPeriod ? 'selected' : undefined
            });
          }))
        ),
        el('span', { class: 'small', testid: 'exclusion-status', text: exclusionStatusText() }),
        button('Исключить себя', 'exclusion-start', openExclusionSheet, { class: 'btn secondary block' })
      )
    ]));
    screen.append(el('p', { class: 'note', text: 'Демо-значения; реальные правила задаёт ЕЦУПИС.' }));
  }

  // -------------------------------------------------------------------------------------------
  // 8. Уведомления
  // -------------------------------------------------------------------------------------------

  function renderNotify() {
    setActionBar(mainButton('Сохранить', null, function () {
      saveJson(KEY_NOTIFY, state.notify);
      showToast('Настройки сохранены');
    }));
    const rows = [
      ['payments', 'Платежи', 'toggle-payments'],
      ['tickets', 'Обращения', 'toggle-tickets'],
      ['security', 'Предупреждения безопасности', 'toggle-security']
    ];
    screen.append(
      el('div', { class: 'stack-tight' }, el('h2', { text: 'Уведомления' }), el('p', { class: 'lede', text: 'Только сервисные сообщения, без рекламы.' })),
      card('', el('div', { class: 'stack-tight' }, rows.map(function (row) {
        const key = row[0];
        const on = state.notify[key] === true;
        return el('div', { class: 'switch-row' },
          el('span', { text: row[1] }),
          el('button', {
            type: 'button', class: 'switch', testid: row[2], role: 'switch',
            'aria-checked': String(on), 'aria-label': row[1],
            onClick: function () {
              state.notify[key] = !on;
              saveJson(KEY_NOTIFY, state.notify);
              render();
            }
          },
            el('span', { class: 'track', 'aria-hidden': 'true' }),
            el('span', { class: 'small', text: on ? 'Вкл' : 'Выкл' })
          )
        );
      })))
    );
  }

  // -------------------------------------------------------------------------------------------
  // 9. Налоги и справки
  // -------------------------------------------------------------------------------------------

  function downloadCsv() {
    const columns = [
      { key: 'id', title: 'Номер операции' },
      { key: 'date', title: 'Дата' },
      { key: 'type', title: 'Тип' },
      { key: 'amount', title: 'Сумма' },
      { key: 'bookmaker', title: 'Букмекер' },
      { key: 'status', title: 'Статус' }
    ];
    const rows = data.operations.map(function (op) {
      return {
        id: op.id,
        date: L.formatDateRu(op.createdAt),
        type: typeLabel(op),
        amount: L.formatRub(op.amountRub),
        bookmaker: op.bookmaker,
        status: data.statusCatalog[op.statusCode].title
      };
    });
    const csv = L.toCsv(rows, columns);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: 'operacii-demo.csv' });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showToast('Файл operacii-demo.csv сформирован');
  }

  function renderTax() {
    setActionBar(mainButton('Скачать операции (CSV)', 'tax-csv', downloadCsv));
    screen.append(
      el('div', { class: 'stack-tight' }, el('h2', { text: 'Налоги и справки' })),
      card('stack-tight', [
        el('p', { class: 'lede', text: 'Налог с выигрышей удерживает букмекер как налоговый агент. Здесь — выгрузка ваших операций для справки' }),
        el('p', { class: 'hint', text: 'Точные суммы и сроки подтверждают букмекер и налоговая служба.' })
      ]),
      el('p', { class: 'note', text: 'В файле: номер операции, дата, тип, сумма, букмекер, статус.' })
    );
  }

  // -------------------------------------------------------------------------------------------
  // Рендер
  // -------------------------------------------------------------------------------------------

  const RENDERERS = {
    home: renderHome,
    ops: function (r) { return r.param ? renderOpDetail(r.param) : renderOps(); },
    ident: renderIdent,
    chat: renderChat,
    tickets: renderTickets,
    security: renderSecurity,
    rg: renderRg,
    notify: renderNotify,
    tax: renderTax,
    more: renderMore
  };

  function render() {
    const route = parseRoute();
    screen.replaceChildren();
    bottomBar.replaceChildren();
    (RENDERERS[route.name] || renderHome)(route);
  }

  window.addEventListener('hashchange', function () {
    const route = parseRoute();
    if (isTop(route.name)) state.lastTop = location.hash || '#/home';
    render();
    reportStandState();
  });

  // Нейтральная инициализация: один и тот же интерфейс работает внутри приложения-хозяина
  // и в обычном браузере. Вызовов API мессенджеров здесь нет: состояние и маршруты
  // страницы создаёт render() ниже.
  document.documentElement.dataset.host = window.parent !== window ? 'embedded' : 'browser';

  render();
  reportStandState();
})();
