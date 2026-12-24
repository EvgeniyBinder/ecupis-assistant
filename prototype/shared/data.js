/*
 * Помощник ЕЦУПИС — вымышленные данные демо-прототипа.
 *
 * Все операции, обращения, букмекеры и числа придуманы для демонстрации:
 * они не являются данными ЕЦУПИС, букмекеров или реальных людей.
 * Домены и ники вымышленные (.example, @ecupis_demo_*), реальные не используются.
 *
 * Файл работает и в браузере (обычный <script>, глобал EcupisData),
 * и в Node (require) — без сборки и зависимостей.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EcupisData = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Единое «сейчас» демо. Функции логики принимают время параметром,
  // а эта константа — значение по умолчанию, чтобы демо не зависело от системных часов.
  const DEMO_NOW = '2026-12-19T12:00:00+03:00';

  // Этапы операции: названия для шкалы прогресса, по четыре на поток.
  const flows = {
    deposit: ['Перевод в банк', 'Проверка лимитов', 'Подтверждение букмекера', 'Деньги на счёте'],
    withdrawal: ['Заявка принята', 'Проверка безопасности', 'Выплата в банке', 'Деньги на карте']
  };

  /*
   * Каталог статусов операции.
   * stageIndex — этап из flows, на котором стоит операция; etaHours — ожидаемый срок этапа
   * от updatedAt (null — ждать ничего не нужно); canEscalate — можно ли передать оператору
   * без просрочки; secureFlow — действие выполняется только в защищённом разделе, не в чате.
   */
  const statusCatalog = {
    PENDING_BANK: {
      flow: 'deposit',
      stageIndex: 0,
      state: 'in_progress',
      title: 'Платёж обрабатывается банком',
      explanation: 'Банк ещё не подтвердил перевод. Обычно это занимает около двух часов, от вас ничего не нужно.',
      responsible: 'bank',
      nextStep: 'Дождитесь изменения статуса. Если срок истечёт, обращение можно передать оператору.',
      etaHours: 2,
      canEscalate: false,
      secureFlow: false
    },
    WAIT_BOOKMAKER_CONFIRM: {
      flow: 'deposit',
      stageIndex: 2,
      state: 'in_progress',
      title: 'Ждём подтверждение букмекера',
      explanation: 'Деньги прошли проверку и отправлены букмекеру, который зачисляет их на счёт. Обычно это занимает несколько часов.',
      responsible: 'bookmaker',
      nextStep: 'Подождите подтверждение букмекера. Если срок истечёт, обращение можно передать оператору.',
      etaHours: 6,
      canEscalate: false,
      secureFlow: false
    },
    LIMIT_EXCEEDED: {
      flow: 'deposit',
      stageIndex: 1,
      state: 'needs_user',
      title: 'Сумма больше дневного лимита',
      explanation: 'Платёж не прошёл, потому что сумма превышает дневной лимит кошелька. Это защитная мера, деньги со счёта не списывались.',
      responsible: 'user',
      nextStep: 'Повторите платёж на меньшую сумму или измените лимит в разделе «Лимиты». Увеличение лимита вступает в силу после паузы для обдумывания.',
      etaHours: null,
      canEscalate: false,
      secureFlow: false
    },
    IDENT_REQUIRED: {
      flow: 'deposit',
      stageIndex: 1,
      state: 'needs_user',
      title: 'Нужно завершить идентификацию',
      explanation: 'Для операций с деньгами нужно завершить проверку данных. Документы и коды принимает только официальный защищённый раздел, в чате их никто не запрашивает.',
      responsible: 'user',
      nextStep: 'Откройте официальный защищённый раздел и завершите проверку. После этого платёж можно повторить.',
      etaHours: null,
      canEscalate: false,
      secureFlow: true
    },
    ANTIFRAUD_REVIEW: {
      flow: 'withdrawal',
      stageIndex: 1,
      state: 'in_progress',
      title: 'Выплата проходит проверку безопасности',
      explanation: 'Заявка на вывод проходит автоматическую проверку для защиты от мошенничества. Обычно она завершается в течение суток.',
      responsible: 'ecupis',
      nextStep: 'Дождитесь окончания проверки. Если срок истёк, передайте обращение оператору.',
      etaHours: 24,
      canEscalate: true,
      secureFlow: false
    },
    COMPLETED: {
      flow: 'deposit',
      stageIndex: 3,
      state: 'done',
      title: 'Операция завершена',
      explanation: 'Деньги зачислены, операция выполнена. Чек сохранён в истории операций.',
      responsible: 'ecupis',
      nextStep: 'Ничего делать не нужно. Проверьте баланс в приложении букмекера.',
      etaHours: null,
      canEscalate: false,
      secureFlow: false
    },
    REJECTED_BY_BANK: {
      flow: 'deposit',
      stageIndex: 0,
      state: 'failed',
      title: 'Банк отклонил платёж',
      explanation: 'Банк не провёл перевод: например, из-за недостатка средств или срабатывания защиты банка. Деньги не списывались.',
      responsible: 'bank',
      nextStep: 'Проверьте карту в приложении банка и повторите платёж. Если считаете, что это ошибка, передайте обращение оператору.',
      etaHours: null,
      canEscalate: true,
      secureFlow: false
    },
    PAYOUT_QUEUED: {
      flow: 'withdrawal',
      stageIndex: 2,
      state: 'in_progress',
      title: 'Выплата в очереди на перевод',
      explanation: 'Заявка на вывод одобрена и ждёт перевода в банк. Срок зависит от банка и обычно не превышает трёх суток.',
      responsible: 'ecupis',
      nextStep: 'Дождитесь перевода. Если срок истёк, передайте обращение оператору.',
      etaHours: 72,
      canEscalate: true,
      secureFlow: false
    }
  };

  // Восьмь операций игрока: по одной на каждый статус. OP-1005 просрочена
  // относительно etaHours статуса ANTIFRAUD_REVIEW при DEMO_NOW.
  const operations = [
    {
      id: 'OP-1001',
      type: 'deposit',
      amountRub: 1500,
      bookmaker: 'Букмекер А',
      createdAt: '2026-12-19T10:40:00+03:00',
      updatedAt: '2026-12-19T10:41:00+03:00',
      statusCode: 'PENDING_BANK'
    },
    {
      id: 'OP-1002',
      type: 'deposit',
      amountRub: 5000,
      bookmaker: 'Букмекер Б',
      createdAt: '2026-12-19T09:10:00+03:00',
      updatedAt: '2026-12-19T09:12:00+03:00',
      statusCode: 'WAIT_BOOKMAKER_CONFIRM'
    },
    {
      id: 'OP-1003',
      type: 'deposit',
      amountRub: 20000,
      bookmaker: 'Букмекер В',
      createdAt: '2026-12-19T11:30:00+03:00',
      updatedAt: '2026-12-19T11:31:00+03:00',
      statusCode: 'LIMIT_EXCEEDED'
    },
    {
      id: 'OP-1004',
      type: 'deposit',
      amountRub: 3000,
      bookmaker: 'Букмекер А',
      createdAt: '2026-12-18T20:05:00+03:00',
      updatedAt: '2026-12-18T20:06:00+03:00',
      statusCode: 'IDENT_REQUIRED'
    },
    {
      id: 'OP-1005',
      type: 'withdrawal',
      amountRub: 18000,
      bookmaker: 'Букмекер Г',
      createdAt: '2026-12-17T15:00:00+03:00',
      updatedAt: '2026-12-17T15:02:00+03:00',
      statusCode: 'ANTIFRAUD_REVIEW'
    },
    {
      id: 'OP-1006',
      type: 'deposit',
      amountRub: 1000,
      bookmaker: 'Букмекер Д',
      createdAt: '2026-12-15T18:00:00+03:00',
      updatedAt: '2026-12-15T18:04:00+03:00',
      statusCode: 'COMPLETED'
    },
    {
      id: 'OP-1007',
      type: 'deposit',
      amountRub: 750,
      bookmaker: 'Букмекер Б',
      createdAt: '2026-12-16T12:30:00+03:00',
      updatedAt: '2026-12-16T12:31:00+03:00',
      statusCode: 'REJECTED_BY_BANK'
    },
    {
      id: 'OP-1008',
      type: 'withdrawal',
      amountRub: 4200,
      bookmaker: 'Букмекер Е',
      createdAt: '2026-12-18T09:00:00+03:00',
      updatedAt: '2026-12-18T09:05:00+03:00',
      statusCode: 'PAYOUT_QUEUED'
    }
  ];

  /*
   * Точки выхода из идентификации: почему игрок не завершил проверку и что делать дальше.
   * route: 'self' — игрок справится сам в защищённом разделе, 'operator' — нужна помощь оператора.
   */
  const identExitPoints = {
    form_not_finished: {
      title: 'Анкета не завершена',
      nextStep: 'Вернитесь в защищённый раздел и заполните анкету до конца — это занимает около десяти минут.',
      secureFlow: true,
      route: 'self'
    },
    data_mismatch: {
      title: 'Данные не совпали',
      nextStep: 'Проверьте, что фамилия, имя и паспорт указаны точно как в документе, и отправьте анкету ещё раз.',
      secureFlow: true,
      route: 'self'
    },
    phone_not_confirmed: {
      title: 'Телефон не подтверждён',
      nextStep: 'Подтвердите номер телефона в защищённом разделе. Код из СМС называйте только там, в чате его никто не запрашивает.',
      secureFlow: true,
      route: 'self'
    },
    unclear_next_step: {
      title: 'Непонятно, что делать дальше',
      nextStep: 'Бот покажет, на каком шаге вы остановились, и откроет защищённый раздел с этого места.',
      secureFlow: false,
      route: 'self'
    },
    tech_error: {
      title: 'Техническая ошибка',
      nextStep: 'Сигнал уже передан специалистам. Попробуйте снова через 15–20 минут или обратитесь к оператору.',
      secureFlow: false,
      route: 'operator'
    },
    manual_review: {
      title: 'Нужна ручная проверка',
      nextStep: 'Данные отправлены на ручную проверку. Обычно она занимает до двух рабочих дней, от вас ничего не нужно.',
      secureFlow: false,
      route: 'operator'
    },
    none: {
      title: 'Проблем не найдено',
      nextStep: 'Продолжите идентификацию в защищённом разделе с того места, где остановились.',
      secureFlow: true,
      route: 'self'
    }
  };

  /*
   * Темы частых вопросов для классификатора намерений.
   * Ключевые слова — в нижнем регистре и без «ё» (так же нормализуется текст игрока).
   * В каждом ответе — напоминание, что в чате нельзя присылать пароли, коды и данные карт.
   */
  const faqIntents = [
    {
      id: 'payment_status',
      title: 'Статус платежа',
      keywords: ['статус', 'платеж', 'чек', 'история операций', 'где деньги', 'деньги не', 'не пришли', 'не поступил', 'зачисл', 'депозит'],
      answer: 'Статус платежа виден в разделе «Мои операции»: там показаны этапы, ответственный за них и ожидаемый срок. Если срок истёк, обращение можно передать оператору. Напоминаем: в чате нельзя присылать пароли, коды из СМС и данные карт — сотрудники ЕЦУПИС их никогда не запрашивают.'
    },
    {
      id: 'identification',
      title: 'Идентификация',
      keywords: ['идентификац', 'верификац', 'анкет', 'паспорт', 'подтвердить личность', 'подтверждение телефона', 'данные не совпадают'],
      answer: 'Идентификация проходит в защищённом разделе: нужно завершить анкету и подтвердить телефон. Бот подскажет, на каком шаге вы остановились, но документы и коды принимает только защищённый раздел. В чате нельзя присылать пароли, коды и данные карт.'
    },
    {
      id: 'withdrawal_delay',
      title: 'Задержка вывода',
      keywords: ['вывод', 'выве', 'выплат', 'сняти', 'долго', 'заявка на вывод'],
      answer: 'Выплата проходит несколько этапов: проверку безопасности и перевод в банк, обычно это занимает до трёх суток. Если срок в приложении истёк, передайте обращение оператору — он запросит статус выплаты. В чате нельзя присылать пароли, коды и данные карт.'
    },
    {
      id: 'topup_failed',
      title: 'Не прошло пополнение',
      keywords: ['не прошло', 'не прошел', 'не пополняет', 'не могу пополнить', 'ошибк', 'отклон', 'сбой', 'отказ', 'повторить платеж'],
      answer: 'Чаще всего платёж отклоняется банком: например, из-за недостатка средств или срабатывания защиты банка. Проверьте карту в приложении банка и повторите платёж; если ошибка повторится, передайте обращение оператору. В чате нельзя присылать пароли, коды и данные карт.'
    },
    {
      id: 'limits',
      title: 'Лимиты',
      keywords: ['лимит', 'превышен', 'дневной', 'суточн', 'увеличить', 'снизить'],
      answer: 'Дневной лимит можно снизить сразу, а увеличение вступает в силу после паузы для обдумывания — это защита от импульсивных решений. Текущие лимиты и сроки видны в разделе «Лимиты». В чате нельзя присылать пароли, коды и данные карт.'
    },
    {
      id: 'self_exclusion',
      title: 'Самоисключение',
      keywords: ['самоисключ', 'исключить', 'заблокировать себя', 'пауза', 'перестать играть', 'ограничить', 'не могу остановиться', 'лудоман', 'ответственная игра'],
      answer: 'Самоисключение — это добровольный перерыв: на выбранный срок операции и вход ограничиваются. Выберите срок от 30 до 365 дней и подтвердите решение; отменить его раньше нельзя. В чате нельзя присылать пароли, коды и данные карт.'
    },
    {
      id: 'tax',
      title: 'Налоги и справки',
      keywords: ['налог', 'ндфл', 'налоговая', 'справк', 'декларац', '3-ндфл'],
      answer: 'Бот покажет справку по вашим операциям и объяснит, какие документы могут понадобиться. Точную сумму налога и сроки подтверждают букмекер и налоговая служба. В чате нельзя присылать пароли, коды и данные карт.'
    },
    {
      id: 'scam_check',
      title: 'Проверка контакта',
      keywords: ['мошенник', 'мошенничеств', 'подозрительн', 'обман', 'кинул', 'фальшив', 'фейк', 'взлом', 'официальный ли', 'официальный канал', 'проверить канал', 'это официальный'],
      answer: 'Официальные каналы ЕЦУПИС перечислены в приложении; любые другие боты и сайты, которые просят коды или пароли, — мошенники. Проверьте отправителя и не переходите по подозрительным ссылкам. В чате нельзя присылать пароли, коды и данные карт.'
    },
    {
      id: 'operator',
      title: 'Передать оператору',
      keywords: ['оператор', 'человек', 'позвонить', 'живой', 'сотрудник', 'связаться с поддержкой', 'передать обращение', 'не бот'],
      answer: 'Оператор подключается к чату, если бот не смог помочь или операция просрочена. Опишите проблему и укажите номер операции, если она есть. В чате нельзя присылать пароли, коды и данные карт.'
    }
  ];

  // Официальные каналы — только вымышленные ники и домен демо.
  const officialChannels = [
    { type: 'bot', handle: '@ecupis_demo_bot' },
    { type: 'site', host: 'demo.ecupis.example' },
    { type: 'channel', handle: '@ecupis_demo_news' }
  ];

  // Демо-значения, правила уточнить у ЕЦУПИС.
  const limitsInitial = {
    dailyLimit: 15000,
    maxAllowed: 100000,
    coolingOffHours: 24,
    selfExclusionPeriodsDays: [30, 90, 180, 365],
    pending: null
  };

  /*
   * Двенадцать обращений для консоли оператора. topic — id из faqIntents,
   * slaDueAt — крайний срок ответа, handleMinutes — сколько минут заняло (или уже заняло) обращение.
   * Необязательные поля collected, missing, transcript и history — структурированная карточка
   * помощника (что собрано, чего не хватает, переписка); она есть не у каждого демо-обращения.
   */
  const tickets = [
    {
      id: 'TK-2401',
      createdAt: '2026-12-19T11:20:00+03:00',
      topic: 'payment_status',
      operationId: 'OP-1001',
      channel: 'bot',
      handledBy: 'bot',
      resolved: true,
      handleMinutes: 2,
      repeatContact: false,
      priority: 'normal',
      slaDueAt: '2026-12-19T12:20:00+03:00',
      summary: 'Игрок спрашивает, где его платёж; бот показал статус и ожидаемый срок.'
    },
    {
      id: 'TK-2402',
      createdAt: '2026-12-19T11:05:00+03:00',
      topic: 'withdrawal_delay',
      operationId: 'OP-1008',
      channel: 'bot',
      handledBy: 'bot',
      resolved: true,
      handleMinutes: 3,
      repeatContact: false,
      priority: 'normal',
      slaDueAt: '2026-12-19T12:05:00+03:00',
      summary: 'Игрок спрашивает про срок вывода; бот объяснил этапы выплаты.'
    },
    {
      id: 'TK-2403',
      createdAt: '2026-12-19T10:50:00+03:00',
      topic: 'withdrawal_delay',
      operationId: 'OP-1005',
      channel: 'chat',
      handledBy: 'operator',
      resolved: false,
      handleMinutes: 18,
      repeatContact: true,
      priority: 'high',
      slaDueAt: '2026-12-19T11:20:00+03:00',
      summary: 'Выплата на проверке дольше срока; оператор запрашивает статус у службы безопасности.',
      // Структурированная карточка помощника: переписка по OP-1005 за три дня и что уже проверено.
      // Шаблонные ответы бота — по справке темы withdrawal_delay из faqIntents.
      collected: {
        operationId: 'OP-1005',
        sensitive: [],
        checks: [
          'Номер операции OP-1005 найден в переписке и сверен с операциями игрока',
          'Сумма и тип операции: вывод 18 000 ₽',
          'Срок этапа истёк 18 дек., 15:02 — обращение передано оператору',
          'Паролей, кодов и данных карт в переписке нет'
        ]
      },
      missing: [],
      transcript: [
        { from: 'user', text: 'Вывод 18 000 ₽ висит третий день. Где деньги?' }
      ],
      history: [
        { at: '2026-12-17T15:40:00+03:00', from: 'user', text: 'Сделал вывод 18 000 ₽. Когда придут деньги?' },
        { at: '2026-12-17T15:41:00+03:00', from: 'bot', template: true, text: 'Выплата идёт до трёх суток. Пожалуйста, ожидайте.' },
        { at: '2026-12-18T16:00:00+03:00', from: 'user', ticketId: 'TK-2411', text: 'Второй день жду вывод. Где деньги?' },
        { at: '2026-12-18T16:01:00+03:00', from: 'bot', template: true, text: 'Проверка идёт до трёх суток. Пожалуйста, ожидайте.' },
        { at: '2026-12-19T10:50:00+03:00', from: 'user', ticketId: 'TK-2403', text: 'Вывод 18 000 ₽ висит третий день. Где деньги?' }
      ]
    },
    {
      id: 'TK-2404',
      createdAt: '2026-12-19T10:12:00+03:00',
      topic: 'scam_check',
      operationId: null,
      channel: 'chat',
      handledBy: 'operator',
      resolved: false,
      handleMinutes: 9,
      repeatContact: false,
      priority: 'high',
      slaDueAt: '2026-12-19T10:42:00+03:00',
      summary: 'Игрок получил сообщение с просьбой назвать код; оператор проверяет канал отправителя.'
    },
    {
      id: 'TK-2405',
      createdAt: '2026-12-19T09:40:00+03:00',
      topic: 'identification',
      operationId: null,
      channel: 'bot',
      handledBy: 'bot',
      resolved: true,
      handleMinutes: 4,
      repeatContact: false,
      priority: 'normal',
      slaDueAt: '2026-12-19T10:40:00+03:00',
      summary: 'Анкета не завершена; бот объяснил, как продолжить в защищённом разделе.'
    },
    {
      id: 'TK-2406',
      createdAt: '2026-12-19T09:15:00+03:00',
      topic: 'limits',
      operationId: null,
      channel: 'bot',
      handledBy: 'bot',
      resolved: true,
      handleMinutes: 2,
      repeatContact: false,
      priority: 'normal',
      slaDueAt: '2026-12-19T10:15:00+03:00',
      summary: 'Вопрос про дневной лимит; бот показал текущие лимиты и паузу перед увеличением.'
    },
    {
      id: 'TK-2407',
      createdAt: '2026-12-19T08:55:00+03:00',
      topic: 'topup_failed',
      operationId: 'OP-1007',
      channel: 'phone',
      handledBy: 'operator',
      resolved: true,
      handleMinutes: 11,
      repeatContact: false,
      priority: 'normal',
      slaDueAt: '2026-12-19T09:55:00+03:00',
      summary: 'Банк отклонил платёж; оператор объяснил причину и порядок повтора.'
    },
    {
      id: 'TK-2408',
      createdAt: '2026-12-18T21:30:00+03:00',
      topic: 'payment_status',
      operationId: 'OP-1006',
      channel: 'bot',
      handledBy: 'bot',
      resolved: true,
      handleMinutes: 1,
      repeatContact: false,
      priority: 'normal',
      slaDueAt: '2026-12-18T22:30:00+03:00',
      summary: 'Платёж завершён; бот показал чек и время зачисления.'
    },
    {
      id: 'TK-2409',
      createdAt: '2026-12-18T19:45:00+03:00',
      topic: 'tax',
      operationId: null,
      channel: 'bot',
      handledBy: 'bot',
      resolved: true,
      handleMinutes: 3,
      repeatContact: false,
      priority: 'normal',
      slaDueAt: '2026-12-18T20:45:00+03:00',
      summary: 'Вопрос про налог с выигрыша; бот показал справку по операциям и напомнил, где узнать срок.'
    },
    {
      id: 'TK-2410',
      createdAt: '2026-12-18T18:10:00+03:00',
      topic: 'self_exclusion',
      operationId: null,
      channel: 'chat',
      handledBy: 'operator',
      resolved: true,
      handleMinutes: 25,
      repeatContact: false,
      priority: 'normal',
      slaDueAt: '2026-12-18T19:10:00+03:00',
      summary: 'Игрок попросил самоисключение; оператор подтвердил срок и активировал его.'
    },
    {
      id: 'TK-2411',
      createdAt: '2026-12-18T16:00:00+03:00',
      topic: 'payment_status',
      operationId: 'OP-1005',
      channel: 'bot',
      handledBy: 'bot',
      resolved: true,
      handleMinutes: 2,
      repeatContact: true,
      priority: 'normal',
      slaDueAt: '2026-12-18T17:00:00+03:00',
      summary: 'Повторное обращение по выплате на проверке; бот повторил ожидаемый срок.'
    },
    {
      id: 'TK-2412',
      createdAt: '2026-12-18T14:20:00+03:00',
      topic: 'operator',
      operationId: null,
      channel: 'chat',
      handledBy: 'operator',
      resolved: false,
      handleMinutes: 30,
      repeatContact: true,
      priority: 'high',
      slaDueAt: '2026-12-18T14:50:00+03:00',
      summary: 'Игрок повторно просит оператора; обращение ожидает ответа службы поддержки.'
    }
  ];

  /*
   * Качество интеграций букмекеров для B2B-панели — вымышленные значения.
   * daily7 и daily30 — число ошибок по дням для графика (последние 7 и 30 дней);
   * сумма daily30 равна incidents30d, daily7 — это последние 7 значений daily30.
   */
  const bookmakerStats = [
    {
      name: 'Букмекер А',
      depositSuccessPct: 99.4,
      avgPayoutHours: 2.8,
      apiResponseMs: 180,
      incidents30d: 1,
      repeatErrors: 0,
      daily7: [0, 0, 0, 0, 0, 0, 0],
      daily30: [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    },
    {
      name: 'Букмекер Б',
      depositSuccessPct: 98.9,
      avgPayoutHours: 4.2,
      apiResponseMs: 320,
      incidents30d: 3,
      repeatErrors: 1,
      daily7: [1, 0, 0, 0, 0, 0, 0],
      daily30: [0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]
    },
    {
      name: 'Букмекер В',
      depositSuccessPct: 98.1,
      avgPayoutHours: 6.5,
      apiResponseMs: 410,
      incidents30d: 5,
      repeatErrors: 2,
      daily7: [0, 0, 0, 1, 0, 0, 0],
      daily30: [1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]
    },
    {
      name: 'Букмекер Г',
      depositSuccessPct: 97.2,
      avgPayoutHours: 9.1,
      apiResponseMs: 760,
      incidents30d: 9,
      repeatErrors: 4,
      daily7: [0, 1, 0, 0, 1, 0, 0],
      daily30: [0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0]
    },
    {
      name: 'Букмекер Д',
      depositSuccessPct: 98.6,
      avgPayoutHours: 5.0,
      apiResponseMs: 390,
      incidents30d: 4,
      repeatErrors: 1,
      daily7: [0, 0, 1, 0, 0, 0, 0],
      daily30: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0]
    },
    {
      name: 'Букмекер Е',
      depositSuccessPct: 95.8,
      avgPayoutHours: 14.7,
      apiResponseMs: 1250,
      incidents30d: 14,
      repeatErrors: 7,
      daily7: [1, 0, 0, 1, 0, 1, 0],
      daily30: [0, 1, 1, 1, 0, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 1, 0]
    }
  ];

  // Иллюстрация, не данные ЕЦУПИС: доли завершивших идентификацию в контрольной
  // и пилотной группах за 12 недель.
  const pilotGroups = {
    control: { n: 1200, completed: 792 },
    pilot: { n: 1200, completed: 888 },
    weeks: 12
  };

  return {
    DEMO_NOW,
    statusCatalog,
    flows,
    operations,
    identExitPoints,
    faqIntents,
    officialChannels,
    limitsInitial,
    tickets,
    bookmakerStats,
    pilotGroups
  };
});
