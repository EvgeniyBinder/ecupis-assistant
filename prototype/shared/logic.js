/*
 * Помощник ЕЦУПИС — чистая логика демо-прототипа.
 *
 * Все функции чистые: каталоги и время передаются параметрами, ничего не пишется
 * в глобальное состояние, системные часы не используются. Модуль данных нужен
 * только как значения по умолчанию (каталоги и DEMO_NOW), когда параметр не передан:
 * в Node он подключается через require, в браузере берётся из window.EcupisData.
 *
 * Работает и в браузере (обычный <script> после data.js, глобал EcupisLogic),
 * и в Node (require) — без сборки и зависимостей.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./data.js'));
  else root.EcupisLogic = factory(root.EcupisData);
})(typeof self !== 'undefined' ? self : this, function (data) {
  'use strict';

  const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000; // Москва: UTC+3, без перехода на летнее время
  const MONTHS_RU = ['янв.', 'фев.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
  const THOUSANDS_SEPARATOR = '\u00a0'; // неразрывный пробел
  const SENSITIVE_ORDER = ['card', 'passport', 'code', 'password'];
  const PAYMENT_TOPICS = ['payment_status', 'withdrawal_delay', 'topup_failed'];
  const URL_SHORTENERS = ['bit.ly', 't.cn', 'clck.ru', 'tinyurl.com', 'cutt.ly'];
  const SUMMARY_MAX = 160;
  const ROI_FIELDS = ['monthlyContacts', 'costPerContactRub', 'deflectionPct', 'repeatSharePct', 'repeatReductionPct', 'fixedPilotFeeRub', 'monthlyLicenseRub', 'months'];
  const ROI_PERCENT_FIELDS = ['deflectionPct', 'repeatSharePct', 'repeatReductionPct'];

  // Цифры, разделённые одиночными пробелами или дефисами: кандидат на номер карты.
  const CARD_RUN_RE = /\d(?:[ -]?\d)*/g;
  // Серия и номер паспорта: 1234 567890.
  const PASSPORT_RE = /\b\d{4}[ -]\d{6}\b/g;
  // Значение после «пароль:» — до конца слова (до пробела). Уже поставленная маска не трогается,
  // поэтому повторное маскирование того же текста ничего не находит.
  const PASSWORD_RE = /((?:парол|password)[а-яё]*\s*[:=]\s*)(?!\[ПАРОЛЬ\])\S+/gi;
  // Код (4–8 цифр) после слов «код», «смс», «пароль»; между словом и цифрами может стоять
  // до двух поясняющих слов («код подтверждения: 1234», «код из смс: 1234»).
  const CODE_RE = /((?:код|смс|sms|парол|password)[а-яё]*(?:[^а-яёa-z\d\n]{0,6}[а-яё]{1,24}){0,2}[^а-яёa-z\d\n]{0,6})(\d{4,8})(?!\d)/gi;
  const OPERATION_ID_RE = /\bop[-–\s]?(\d{3,8})\b|операци[а-яё]*\s*(?:№\s*)?[-–]?\s*(\d{3,8})\b/;

  const HANDLE_RE = /@([a-z0-9_]{3,})/gi;
  const TG_LINK_RE = /\bt\.me\/([a-z0-9_]{3,})/gi;
  // Хост с необязательными схемой, «www.» и путём: путь поглощается, чтобы официальный
  // домен в пути чужой ссылки не считался официальным каналом.
  const HOST_RE = /(?:https?:\/\/)?(?:www\.)?([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)(?![a-z0-9-])(?:[/?#][^\s"'<>]*)?/gi;

  // Просьба сообщить код, пароль или данные карты — признак мошеннического сообщения.
  const REQUEST_VERB_RE = /(пришлит|пришли|отправля|отправь|вышлит|вышли|скажите|скажи|назовит|назови|введит|введи|сообщит|сообщи|продиктуй|прошу|просим|запрос)[а-яё]*/g;
  const NEGATION_RE = /(?:^|\s)(?:не|никогда)\s+[а-яё]*\s*$/;
  const AUTH_OBJECT_RE = /код|парол|cvv|cvc/;
  const CARD_OBJECT_RE = /(?:номер|данн|реквизит|фото|скан|снимок)[а-яё]*\s*(?:ваш[а-яё]*\s*)?карт/;
  // Срочная «разблокировка кошелька»: требование, а не вопрос игрока.
  const WALLET_RE = /(?:срочн|немедленн|как можно скорее)[а-яё]*[^.!?]{0,40}(?:разблокир|блокир)|разблокиру[йте][а-яё]*[^.!?]{0,30}кошел|кошел[а-яё]*[^.!?]{0,30}заблокирован[^.!?]{0,60}(?:срочн|немедленн|разблокир|перейд|ссылк)/;
  // Инструкция официального сервиса («введите код в приложении») — не просьба мошенников.
  const OFFICIAL_CONTEXT_RE = /в приложени|в официальн[а-яё]*|в защищ[а-яё]*|в боте|никому/;
  const LINK_RE = /ссылк/;

  // ---------------------------------------------------------------------------------------------
  // Внутренние помощники
  // ---------------------------------------------------------------------------------------------

  function isObject(value) {
    return value !== null && typeof value === 'object';
  }

  function toText(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  function unique(list) {
    const out = [];
    for (const item of list) {
      if (out.indexOf(item) === -1) out.push(item);
    }
    return out;
  }

  // Время всегда приходит параметром: ISO-строка, число (мс) или Date. Невалидное → null.
  function parseDate(value) {
    let date = null;
    if (isObject(value) && typeof value.getTime === 'function') date = new Date(value.getTime());
    else if (typeof value === 'number') date = new Date(value);
    else if (typeof value === 'string') date = new Date(value.trim());
    return date && !isNaN(date.getTime()) ? date : null;
  }

  // «Сейчас» для функции: параметр now, если передан, иначе DEMO_NOW из модуля данных.
  function nowDate(now) {
    const date = parseDate(now === undefined ? (data ? data.DEMO_NOW : undefined) : now);
    if (!date) throw new Error('invalid date: now');
    return date;
  }

  function requireValue(value, name) {
    if (value === undefined || value === null) throw new Error(name + ' is required');
    return value;
  }

  // Значение по умолчанию: параметр, если передан, иначе каталог из модуля данных.
  function catalogOr(value, name) {
    return requireValue(value === undefined ? (data ? data[name] : undefined) : value, name);
  }

  // Просрочен ли ожидаемый срок этапа: есть etaHours и от updatedAt прошло больше.
  function isOverdue(op, status, now) {
    if (!isObject(op) || !isObject(status) || typeof status.etaHours !== 'number' || !isFinite(status.etaHours)) return false;
    const updated = parseDate(op.updatedAt);
    if (!updated) return false;
    return now.getTime() - updated.getTime() > status.etaHours * 3600000;
  }

  function truncate(text, max) {
    if (text.length <= max) return text;
    let cut = text.slice(0, max - 1);
    const space = cut.lastIndexOf(' ');
    if (space > max / 2) cut = cut.slice(0, space);
    return cut.replace(/[\s,;:.!?]+$/, '') + '…';
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let previous = [];
    for (let j = 0; j <= b.length; j++) previous.push(j);
    for (let i = 1; i <= a.length; i++) {
      const current = [i];
      for (let j = 1; j <= b.length; j++) {
        current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      previous = current;
    }
    return previous[b.length];
  }

  function nearestOfficial(candidate, officials) {
    let distance = Infinity;
    let official = null;
    for (const item of officials) {
      const d = levenshtein(candidate, item);
      if (d < distance) {
        distance = d;
        official = item;
      }
    }
    return { distance, official };
  }

  function pluralRu(n, one, few, many) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function extractHandles(text) {
    const handles = [];
    let match;
    HANDLE_RE.lastIndex = 0;
    while ((match = HANDLE_RE.exec(text)) !== null) handles.push('@' + match[1].toLowerCase());
    TG_LINK_RE.lastIndex = 0;
    while ((match = TG_LINK_RE.exec(text)) !== null) handles.push('@' + match[1].toLowerCase());
    return unique(handles);
  }

  function extractHosts(text) {
    const hosts = [];
    let match;
    HOST_RE.lastIndex = 0;
    while ((match = HOST_RE.exec(text)) !== null) hosts.push(match[1].toLowerCase());
    return unique(hosts);
  }

  // Возвращает причину (строку), если текст похож на мошенническое сообщение, иначе null.
  function detectFraudPattern(normalized) {
    let match;
    for (const sentence of normalized.split(/[.!?]+/)) {
      // «Введите код в приложении» — инструкция официального сервиса; ссылка отменяет это исключение.
      if (!LINK_RE.test(sentence) && OFFICIAL_CONTEXT_RE.test(sentence)) continue;
      REQUEST_VERB_RE.lastIndex = 0;
      while ((match = REQUEST_VERB_RE.exec(sentence)) !== null) {
        const before = sentence.slice(Math.max(0, match.index - 24), match.index);
        if (NEGATION_RE.test(before)) continue; // «никогда не сообщайте код» — предупреждение, а не просьба
        const after = sentence.slice(match.index + match[0].length);
        if (AUTH_OBJECT_RE.test(after)) return 'В сообщении просят назвать код или пароль — официальный ЕЦУПИС их никогда не запрашивает';
        if (CARD_OBJECT_RE.test(after)) return 'В сообщении просят данные карты — официальный ЕЦУПИС их никогда не запрашивает';
      }
    }
    if (WALLET_RE.test(normalized)) return 'В сообщении требуют срочно разблокировать кошелёк — типичный приём мошенников';
    return null;
  }

  function extractOperationId(normalizedText) {
    const match = OPERATION_ID_RE.exec(normalizedText);
    return match ? 'OP-' + (match[1] || match[2]) : null;
  }

  function findOperation(context, operationId) {
    if (!operationId) return null;
    if (isObject(context.operation) && (!context.operation.id || context.operation.id === operationId)) return context.operation;
    const list = Array.isArray(context.operations) ? context.operations : [];
    for (const op of list) {
      if (isObject(op) && op.id === operationId) return op;
    }
    return null;
  }

  // Дополнительная функция ошибок (|x| ≥ 0), аппроксимация Numerical Recipes, точность ~1e-7.
  function erfc(x) {
    const z = Math.abs(x);
    const t = 1 / (1 + 0.5 * z);
    const ans = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? ans : 2 - ans;
  }

  // ---------------------------------------------------------------------------------------------
  // 1. Текст
  // ---------------------------------------------------------------------------------------------

  function normalize(text) {
    return toText(text).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  }

  // 2. Маскировка чувствительных данных; found — какие типы найдены (card, passport, code, password).
  function redactSensitive(text) {
    const original = toText(text);
    const found = {};

    const withoutCards = original.replace(CARD_RUN_RE, (run) => (run.replace(/\D/g, '').length >= 13 ? '[КАРТА]' : run));
    if (withoutCards !== original) found.card = true;

    const withoutPassports = withoutCards.replace(PASSPORT_RE, '[ПАСПОРТ]');
    if (withoutPassports !== withoutCards) found.passport = true;

    // «пароль: …» маскируем раньше кодов: после двоеточия это значение пароля, даже если оно из цифр.
    const withoutPasswords = withoutPassports.replace(PASSWORD_RE, '$1[ПАРОЛЬ]');
    if (withoutPasswords !== withoutPassports) found.password = true;

    const result = withoutPasswords.replace(CODE_RE, '$1[КОД]');
    if (result !== withoutPasswords) found.code = true;

    return { text: result, found: SENSITIVE_ORDER.filter((kind) => found[kind] === true) };
  }

  // 3. Намерение по ключевым словам; чувствительные данные имеют приоритет.
  function classifyIntent(text, intents) {
    const catalog = intents === undefined ? catalogOr(undefined, 'faqIntents') : (Array.isArray(intents) ? intents : []);
    const sensitive = redactSensitive(text).found;
    if (sensitive.length) return { intent: 'sensitive_data', confidence: 1, matched: sensitive.slice() };

    const normalized = normalize(text);
    let best = null;
    for (const intent of catalog) {
      if (!isObject(intent)) continue;
      const keywords = (Array.isArray(intent.keywords) ? intent.keywords : []).map(normalize).filter(Boolean);
      const matched = keywords.filter((keyword) => normalized.indexOf(keyword) !== -1);
      if (matched.length && (!best || matched.length > best.matched.length)) {
        best = { intent: intent.id, matched, total: keywords.length };
      }
    }
    if (!best) return { intent: 'handoff', confidence: 0, matched: [] };
    const confidence = Math.max(0.3, best.matched.length / best.total);
    return { intent: best.intent, confidence, matched: best.matched };
  }

  // ---------------------------------------------------------------------------------------------
  // 4–5. Операции и идентификация
  // ---------------------------------------------------------------------------------------------

  function explainOperation(op, catalog, flows, now) {
    const statusCatalog = catalogOr(catalog, 'statusCatalog');
    const flowCatalog = catalogOr(flows, 'flows');
    const status = isObject(op) ? statusCatalog[op.statusCode] : null;
    if (!isObject(status)) throw new Error('unknown status');

    // Названия этапов — по типу операции; если типа нет, по потоку из каталога.
    const flowKey = op.type && Array.isArray(flowCatalog[op.type]) ? op.type : status.flow;
    const labels = flowCatalog[flowKey];
    if (!Array.isArray(labels) || !labels.length) throw new Error('unknown flow');

    const stageIndex = Number.isFinite(status.stageIndex) ? Math.trunc(status.stageIndex) : 0;
    const current = Math.min(Math.max(stageIndex, 0), labels.length - 1);
    const timeline = labels.map((label, index) => ({
      label,
      state: status.state === 'done' || index < current ? 'done' : index === current ? 'current' : 'todo'
    }));

    const at = nowDate(now);
    const overdue = isOverdue(op, status, at);
    const updated = parseDate(op.updatedAt);
    // Ожидаемый конец этапа: updatedAt + etaHours. Нужен карточке оператора, чтобы показать срок словами.
    const due = typeof status.etaHours === 'number' && isFinite(status.etaHours) && updated
      ? new Date(updated.getTime() + status.etaHours * 3600000)
      : null;
    let etaText = 'ожидание не требуется';
    if (due) {
      etaText = overdue ? 'срок прошёл — можно передать оператору' : 'ожидаем до ' + formatDateRu(due);
    }

    return {
      title: status.title,
      explanation: status.explanation,
      responsible: status.responsible,
      nextStep: status.nextStep,
      state: status.state,
      timeline,
      etaText,
      etaDueAt: due ? due.toISOString() : null,
      overdue,
      canEscalate: status.canEscalate === true || overdue,
      secureFlow: status.secureFlow === true
    };
  }

  // Операция для карточки «Что с моими деньгами» на главной игрока.
  // Первой идёт операция, которой нужно внимание: с истёкшим сроком этапа (раньше истёкший — первым),
  // затем та, где нужно действие игрока или платёж не прошёл (свежее — первым).
  // Если таких нет — последняя операция по дате создания.
  function pickAttentionOperation(operations, catalog, now) {
    const list = (Array.isArray(operations) ? operations : []).filter(isObject);
    if (!list.length) return null;
    const statusCatalog = catalogOr(catalog, 'statusCatalog');
    const at = nowDate(now);

    const ranked = list.map((op) => {
      const status = isObject(statusCatalog[op.statusCode]) ? statusCatalog[op.statusCode] : {};
      const overdue = isOverdue(op, status, at);
      const due = overdue ? parseDate(op.updatedAt).getTime() + status.etaHours * 3600000 : 0;
      const needsAction = !overdue && (status.state === 'needs_user' || status.state === 'failed');
      const created = parseDate(op.createdAt);
      return { op, rank: overdue ? 0 : needsAction ? 1 : 2, due, created: created ? created.getTime() : 0 };
    });
    ranked.sort((a, b) => a.rank - b.rank || (a.rank === 0 ? a.due - b.due : b.created - a.created) || String(a.op.id).localeCompare(String(b.op.id)));
    return ranked[0].op;
  }

  function diagnoseIdentification(answers, exitPoints) {
    const points = catalogOr(exitPoints, 'identExitPoints');
    const a = isObject(answers) ? answers : {};
    let exitPoint = 'none';
    if (a.techError === true) exitPoint = 'tech_error';
    else if (a.manualReview === true) exitPoint = 'manual_review';
    else if (a.dataMatches === false) exitPoint = 'data_mismatch';
    else if (a.phoneConfirmed === false) exitPoint = 'phone_not_confirmed';
    else if (a.formFinished === false) exitPoint = 'form_not_finished';
    else if (a.understandsNext === false) exitPoint = 'unclear_next_step';

    const point = isObject(points[exitPoint]) ? points[exitPoint] : {};
    return Object.assign({ exitPoint }, point);
  }

  // ---------------------------------------------------------------------------------------------
  // 6–7. Обращения и проверка контакта
  // ---------------------------------------------------------------------------------------------

  function buildTicketFromChat(messages, context) {
    const ctx = isObject(context) ? context : {};
    const list = (Array.isArray(messages) ? messages : []).filter(isObject);

    const redacted = list.map((message) => redactSensitive(message.text));
    const transcript = redacted.map((item, index) => ({ from: list[index].from === 'bot' ? 'bot' : 'user', text: item.text }));
    const sensitive = unique([].concat(...redacted.map((item) => item.found)));

    const userTexts = transcript.filter((item) => item.from === 'user').map((item) => item.text);
    const summarySource = userTexts.join(' ').replace(/\s+/g, ' ').trim();
    const normalizedUser = normalize(userTexts.join(' '));

    const given = ctx.operationId === undefined || ctx.operationId === null ? '' : String(ctx.operationId).trim();
    const operationId = given || extractOperationId(normalizedUser);

    const classified = classifyIntent(normalizedUser, ctx.intentCatalog);
    // Если вопрос не распознан, но игрок прислал чувствительные данные — помечаем обращение этим.
    const topic = classified.intent === 'handoff' && sensitive.length ? 'sensitive_data' : classified.intent;
    const missing = PAYMENT_TOPICS.indexOf(topic) !== -1 && !operationId ? ['номер операции'] : [];

    const now = nowDate(ctx.now);
    const operation = findOperation(ctx, operationId);
    const statusCatalog = catalogOr(ctx.statusCatalog, 'statusCatalog');
    const overdue = operation ? isOverdue(operation, statusCatalog[operation.statusCode], now) : false;
    const priority = topic === 'scam_check' || overdue ? 'high' : 'normal';

    return {
      topic,
      summary: truncate(summarySource, SUMMARY_MAX),
      operationId: operationId || null,
      collected: { operationId: operationId || null, sensitive },
      missing,
      priority,
      transcript
    };
  }

  function checkContact(input, officialChannels) {
    const channels = catalogOr(officialChannels, 'officialChannels');
    const normalized = normalize(toText(input));
    const reasons = [];
    const officialReasons = [];

    const fraudReason = detectFraudPattern(normalized);
    if (fraudReason) reasons.push(fraudReason);

    const officialHandles = [];
    const officialHosts = [];
    for (const channel of Array.isArray(channels) ? channels : []) {
      if (!isObject(channel)) continue;
      if (typeof channel.handle === 'string') officialHandles.push(channel.handle.toLowerCase());
      if (typeof channel.host === 'string') officialHosts.push(channel.host.toLowerCase());
    }

    // Подозрительное важнее официального: даже при точном совпадении канала просьба
    // о коде или пароле — признак мошенничества, официальный сервис их не запрашивает.
    for (const handle of extractHandles(normalized)) {
      if (officialHandles.indexOf(handle) !== -1) {
        officialReasons.push('Хэндл ' + handle + ' совпадает с официальным каналом');
        continue;
      }
      const near = nearestOfficial(handle.slice(1), officialHandles.map((item) => item.slice(1)));
      if (near.official && near.distance > 0 && near.distance <= 2) {
        reasons.push('Похоже на официальный канал @' + near.official + ', но написание отличается на ' + near.distance + ' ' + pluralRu(near.distance, 'символ', 'символа', 'символов'));
      }
    }

    for (const host of extractHosts(normalized)) {
      const bare = host.replace(/^www\./, '');
      if (officialHosts.indexOf(bare) !== -1) {
        officialReasons.push('Домен ' + bare + ' совпадает с официальным сайтом');
        continue;
      }
      if (URL_SHORTENERS.indexOf(bare) !== -1) {
        reasons.push('Сокращатель ссылок ' + bare + ' скрывает настоящий адрес');
        continue;
      }
      const near = nearestOfficial(bare, officialHosts);
      if (near.official && near.distance > 0 && near.distance <= 2) {
        reasons.push('Похоже на официальный сайт ' + near.official + ', но написание отличается на ' + near.distance + ' ' + pluralRu(near.distance, 'символ', 'символа', 'символов'));
      }
    }

    if (reasons.length) return { verdict: 'suspicious', reasons };
    if (officialReasons.length) return { verdict: 'official', reasons: officialReasons };
    return { verdict: 'unknown', reasons: [] };
  }

  // ---------------------------------------------------------------------------------------------
  // 8–9. Лимиты и самоисключение
  // ---------------------------------------------------------------------------------------------

  function applyLimitChange(state, requestedValue, now) {
    const base = isObject(state) ? state : null;
    const raw = typeof requestedValue === 'string' && requestedValue.trim() ? Number(requestedValue.trim()) : requestedValue;
    if (!base || typeof raw !== 'number' || !isFinite(raw) || Math.trunc(raw) !== raw || raw <= 0 || raw > base.maxAllowed) {
      return { error: 'invalid' };
    }

    const current = Number.isFinite(base.dailyLimit) ? base.dailyLimit : 0;
    if (raw <= current) {
      // Уменьшение или то же значение действует сразу и отменяет отложенное увеличение.
      return Object.assign({}, base, { dailyLimit: raw, pending: null });
    }

    const effectiveAt = new Date(nowDate(now).getTime() + (Number.isFinite(base.coolingOffHours) ? base.coolingOffHours : 0) * 3600000).toISOString();
    return Object.assign({}, base, { pending: { value: raw, effectiveAt } });
  }

  function resolvePending(state, now) {
    const base = isObject(state) ? state : {};
    const pending = base.pending;
    if (!isObject(pending) || !pending.effectiveAt) return Object.assign({}, base);

    const effectiveAt = parseDate(pending.effectiveAt);
    if (!effectiveAt || nowDate(now).getTime() < effectiveAt.getTime()) {
      return Object.assign({}, base, { pending: Object.assign({}, pending) });
    }
    return Object.assign({}, base, { dailyLimit: pending.value, pending: null });
  }

  function requestSelfExclusion(state, periodDays, confirmed) {
    if (confirmed !== true) return { status: 'needs_confirmation' };
    const periods = isObject(state) && Array.isArray(state.selfExclusionPeriodsDays) ? state.selfExclusionPeriodsDays.map(Number) : [];
    const period = Number(periodDays);
    if (!isFinite(period) || periods.indexOf(period) === -1) return { status: 'invalid_period' };
    return { status: 'active', periodDays: period };
  }

  // ---------------------------------------------------------------------------------------------
  // 10–12. Отчёты и метрики
  // ---------------------------------------------------------------------------------------------

  function csvCell(value) {
    let text;
    if (value === null || value === undefined) text = '';
    else if (isObject(value) && typeof value.toISOString === 'function') text = value.toISOString();
    else if (isObject(value)) text = JSON.stringify(value);
    else text = String(value);
    // Защита от формул в электронных таблицах: текст, начинающийся с =, +, -, @, дополняется апострофом.
    if (typeof value === 'string' && /^\s*[=+\-@]/.test(text)) text = "'" + text;
    if (/[",\r\n]/.test(text)) text = '"' + text.replace(/"/g, '""') + '"';
    return text;
  }

  function toCsv(rows, columns) {
    const cols = (Array.isArray(columns) ? columns : []).filter(isObject);
    if (!cols.length) return '';
    const lines = [cols.map((column) => csvCell(column.title)).join(',')];
    for (const row of (Array.isArray(rows) ? rows : []).filter(isObject)) {
      lines.push(cols.map((column) => csvCell(row[column.key])).join(','));
    }
    return lines.join('\r\n') + '\r\n';
  }

  function summarizeTickets(tickets) {
    const list = (Array.isArray(tickets) ? tickets : []).filter(isObject);
    const total = list.length;
    let resolvedByBot = 0;
    let resolvedByOperator = 0;
    let repeats = 0;
    let firstContact = 0;
    let operatorMinutes = 0;
    let operatorCount = 0;

    for (const ticket of list) {
      const resolved = ticket.resolved === true;
      const operator = ticket.handledBy === 'operator';
      const repeat = ticket.repeatContact === true;
      if (resolved && ticket.handledBy === 'bot') resolvedByBot++;
      if (resolved && operator) resolvedByOperator++;
      if (repeat) repeats++;
      if (resolved && !repeat) firstContact++;
      const minutes = Number(ticket.handleMinutes);
      if (operator && isFinite(minutes)) {
        operatorMinutes += minutes;
        operatorCount++;
      }
    }

    return {
      total,
      resolvedByBot,
      resolvedByOperator,
      deflectionRate: total ? resolvedByBot / total : 0,
      avgHandleMin: operatorCount ? operatorMinutes / operatorCount : 0,
      repeatRate: total ? repeats / total : 0,
      firstContactResolution: total ? firstContact / total : 0
    };
  }

  function validGroup(group) {
    return isObject(group) && typeof group.n === 'number' && isFinite(group.n) && group.n > 0
      && typeof group.completed === 'number' && isFinite(group.completed) && group.completed >= 0 && group.completed <= group.n;
  }

  // Двухвыборочный z-тест для долей с объединённой долей; pValue двусторонний.
  function pilotKpis(control, pilot) {
    if (!validGroup(control) || !validGroup(pilot)) return { error: 'no_data' };

    const controlRate = control.completed / control.n;
    const pilotRate = pilot.completed / pilot.n;
    const absLift = pilotRate - controlRate;
    const relLift = controlRate > 0 ? absLift / controlRate : null;
    const pooled = (control.completed + pilot.completed) / (control.n + pilot.n);
    const standardError = Math.sqrt(pooled * (1 - pooled) * (1 / control.n + 1 / pilot.n));
    const zScore = standardError > 0 ? absLift / standardError : 0;
    const pValue = Math.min(1, Math.max(0, erfc(Math.abs(zScore) / Math.SQRT2)));

    return { controlRate, pilotRate, absLift, relLift, zScore, pValue, significant: pValue < 0.05 };
  }

  // ---------------------------------------------------------------------------------------------
  // 13. Калькулятор экономики
  // ---------------------------------------------------------------------------------------------

  function roiScenario(inputs) {
    const source = isObject(inputs) ? inputs : {};
    const errors = [];
    const values = {};
    for (const field of ROI_FIELDS) {
      const raw = source[field];
      if (typeof raw !== 'number' || !isFinite(raw)) {
        errors.push(field + ': ожидается число');
      } else if (raw < 0) {
        errors.push(field + ': ожидается неотрицательное число');
      } else if (ROI_PERCENT_FIELDS.indexOf(field) !== -1 && raw > 100) {
        errors.push(field + ': ожидается число от 0 до 100');
      } else {
        values[field] = raw;
      }
    }
    if (errors.length) return { errors };

    const d = values.deflectionPct / 100;
    const s = values.repeatSharePct / 100;
    const r = values.repeatReductionPct / 100;
    const contacts = values.monthlyContacts;
    const cost = values.costPerContactRub;
    const license = values.monthlyLicenseRub;
    const fee = values.fixedPilotFeeRub;

    const monthlySavingRub = contacts * cost * (d + (1 - d) * s * r);
    const monthlyNetRub = monthlySavingRub - license;
    const paybackMonths = monthlyNetRub > 0 ? fee / monthlyNetRub : null;
    const totalNetRub = values.months * monthlyNetRub - fee;

    // Доля обращений, при которой экономия равна лицензии: saved(d) = license.
    let breakEvenDeflectionPct = null;
    const base = contacts * cost;
    const denominator = 1 - s * r;
    if (base > 0) {
      if (denominator > 0) {
        const breakEven = (license / base - s * r) / denominator;
        if (breakEven <= 1) breakEvenDeflectionPct = Math.max(0, breakEven) * 100;
      } else if (Math.abs(license - base) < 1e-9) {
        breakEvenDeflectionPct = 0; // экономия не зависит от доли и уже равна лицензии
      }
    }

    return { monthlySavingRub, monthlyNetRub, paybackMonths, totalNetRub, breakEvenDeflectionPct };
  }

  // ---------------------------------------------------------------------------------------------
  // 14. Форматирование
  // ---------------------------------------------------------------------------------------------

  function formatRub(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '';
    const sign = n < 0 ? '-' : '';
    const kopecks = Math.round(Math.abs(n) * 100);
    const whole = Math.floor(kopecks / 100);
    const fraction = kopecks % 100;
    const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS_SEPARATOR);
    const fractionText = fraction ? ',' + String(fraction < 10 ? '0' + fraction : fraction).replace(/0$/, '') : '';
    return sign + grouped + fractionText + THOUSANDS_SEPARATOR + '₽';
  }

  // Дата и время по Москве, без зависимости от часового пояса машины.
  function formatDateRu(iso) {
    const date = parseDate(iso);
    if (!date) return '';
    const moscow = new Date(date.getTime() + MOSCOW_OFFSET_MS);
    const day = String(moscow.getUTCDate());
    const month = MONTHS_RU[moscow.getUTCMonth()];
    const hours = String(moscow.getUTCHours()).padStart(2, '0');
    const minutes = String(moscow.getUTCMinutes()).padStart(2, '0');
    return day + ' ' + month + ', ' + hours + ':' + minutes;
  }

  return {
    normalize,
    redactSensitive,
    classifyIntent,
    explainOperation,
    pickAttentionOperation,
    diagnoseIdentification,
    buildTicketFromChat,
    checkContact,
    applyLimitChange,
    resolvePending,
    requestSelfExclusion,
    toCsv,
    summarizeTickets,
    pilotKpis,
    roiScenario,
    formatRub,
    formatDateRu
  };
});
