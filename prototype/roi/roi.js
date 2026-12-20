/*
 * Калькулятор пилота (демо). Только отображение: формула и форматирование — в ../shared/logic.js.
 * Пользовательский ввод попадает в DOM исключительно через createElement/textContent.
 */
(function () {
  'use strict';

  const logic = window.EcupisLogic;

  // Восемь полей roiScenario: id поля, ключ в аргументах функции и человеческое название.
  const FIELDS = [
    { id: 'roi-contacts', key: 'monthlyContacts', label: 'Обращения в месяц', unit: 'шт./мес.' },
    { id: 'roi-cost', key: 'costPerContactRub', label: 'Стоимость одного обращения', unit: '₽ / обращение' },
    { id: 'roi-deflection', key: 'deflectionPct', label: 'Доля решённых без оператора', unit: '%' },
    { id: 'roi-repeat-share', key: 'repeatSharePct', label: 'Доля повторных обращений', unit: '%' },
    { id: 'roi-repeat-reduction', key: 'repeatReductionPct', label: 'На сколько снижаются повторные', unit: '%' },
    { id: 'roi-fee', key: 'fixedPilotFeeRub', label: 'Фиксированная плата за пилот', unit: '₽' },
    { id: 'roi-license', key: 'monthlyLicenseRub', label: 'Ежемесячная лицензия', unit: '₽ / мес.' },
    { id: 'roi-months', key: 'months', label: 'Горизонт', unit: 'мес.' }
  ];

  // Пример для расчёта, не данные ЕЦУПИС: иллюстрация работы формулы.
  const EXAMPLE = {
    monthlyContacts: 100000,
    costPerContactRub: 120,
    deflectionPct: 15,
    repeatSharePct: 20,
    repeatReductionPct: 30,
    fixedPilotFeeRub: 3000000,
    monthlyLicenseRub: 800000,
    months: 12
  };

  const ERROR_LABELS = {
    monthlyContacts: 'Обращения в месяц',
    costPerContactRub: 'Стоимость одного обращения',
    deflectionPct: 'Доля решённых без оператора',
    repeatSharePct: 'Доля повторных обращений',
    repeatReductionPct: 'На сколько снижаются повторные',
    fixedPilotFeeRub: 'Фиксированная плата за пилот',
    monthlyLicenseRub: 'Ежемесячная лицензия',
    months: 'Горизонт'
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function byId(id) { return document.getElementById(id); }
  function num1(value) { return value.toFixed(1).replace('.', ','); }

  const SENS_ROWS = [10, 20, 30, 40, 50];
  const SENS_LICENSE = [
    { factor: 0.75, headId: 'roi-sens-h-low' },
    { factor: 1, headId: 'roi-sens-h-base' },
    { factor: 1.25, headId: 'roi-sens-h-high' }
  ];

  function readInputs() {
    const inputs = {};
    let blank = false;
    FIELDS.forEach(function (field) {
      const raw = byId(field.id).value.trim();
      if (!raw) blank = true;
      inputs[field.key] = raw ? Number(raw) : NaN;
    });
    return { inputs: inputs, blank: blank };
  }

  // empty — «Заполните поля», error — блок role="alert", ok — результаты.
  function showState(kind) {
    byId('roi-results').hidden = kind !== 'ok';
    byId('roi-empty').hidden = kind !== 'empty';
    if (kind !== 'error') {
      const errorEl = byId('roi-error');
      errorEl.hidden = true;
      errorEl.textContent = '';
    }
  }

  function renderError(errors) {
    const errorEl = byId('roi-error');
    errorEl.textContent = '';
    errorEl.appendChild(el('p', '', 'Проверьте ввод — результаты не рассчитаны:'));
    const list = el('ul', 'error-list');
    errors.forEach(function (message) {
      const parts = message.split(': ');
      const label = ERROR_LABELS[parts[0]] || parts[0];
      list.appendChild(el('li', '', label + ': ' + parts.slice(1).join(': ')));
    });
    errorEl.appendChild(list);
    errorEl.hidden = false;
  }

  // Отрицательные суммы помечены словом «убыток», а не только цветом.
  function setMoney(id, value) {
    const node = byId(id);
    node.textContent = logic.formatRub(value);
    node.className = 'value' + (value < 0 ? ' negative' : '');
    if (value < 0) node.appendChild(el('span', 'chip danger', 'убыток'));
  }

  function setTextValue(id, text, textual) {
    const node = byId(id);
    node.textContent = text;
    node.className = 'value' + (textual ? ' textual' : '');
  }

  function renderResults(scenario) {
    setMoney('roi-saving', scenario.monthlySavingRub);
    setMoney('roi-net', scenario.monthlyNetRub);
    if (scenario.paybackMonths === null) setTextValue('roi-payback', 'не окупается при этих числах', true);
    else setTextValue('roi-payback', num1(scenario.paybackMonths) + ' мес.', false);
    setMoney('roi-total', scenario.totalNetRub);
    if (scenario.breakEvenDeflectionPct === null) {
      setTextValue('roi-breakeven', 'не достигается при этих числах', true);
    } else {
      setTextValue('roi-breakeven', num1(scenario.breakEvenDeflectionPct) + ' %', false);
    }
  }

  // Строки — доля решённых без оператора, колонки — лицензия −25 %, как введено, +25 %.
  // Каждая ячейка считается той же функцией roiScenario, что и результаты выше.
  function renderSensitivity(scenario, read) {
    const wrap = byId('roi-sensitivity-wrap');
    const empty = byId('roi-sensitivity-empty');
    const body = byId('roi-sensitivity-body');
    body.textContent = '';
    if (!scenario || scenario.errors) {
      wrap.hidden = true;
      empty.hidden = false;
      SENS_LICENSE.forEach(function (column) { byId(column.headId).textContent = ''; });
      byId('roi-sensitivity-license').textContent = '';
      return;
    }
    wrap.hidden = false;
    empty.hidden = true;

    const license = read.inputs.monthlyLicenseRub;
    SENS_LICENSE.forEach(function (column) {
      byId(column.headId).textContent = '· ' + logic.formatRub(license * column.factor) + ' / мес.';
    });
    byId('roi-sensitivity-license').textContent = 'Сумма лицензии меняется только в этой таблице; ' +
      'в основных результатах и в печатной версии используется значение «как введено».';

    SENS_ROWS.forEach(function (deflection) {
      const row = el('tr');
      const head = el('th', '', deflection + ' %');
      head.setAttribute('scope', 'row');
      row.appendChild(head);
      SENS_LICENSE.forEach(function (column) {
        const cell = el('td');
        const args = Object.assign({}, read.inputs, {
          deflectionPct: deflection,
          monthlyLicenseRub: license * column.factor
        });
        const result = logic.roiScenario(args);
        if (result.errors) {
          cell.textContent = '—';
        } else {
          cell.textContent = logic.formatRub(result.monthlyNetRub);
          if (result.monthlyNetRub < 0) {
            cell.className = 'sens-negative';
            cell.appendChild(el('span', 'cell-neg', 'убыток'));
          }
        }
        row.appendChild(cell);
      });
      body.appendChild(row);
    });
  }

  // Печатная версия показывает введённые числа явно, а не только значения в полях ввода.
  function renderPrintValues() {
    const list = byId('roi-print-values');
    list.textContent = '';
    FIELDS.forEach(function (field) {
      const raw = byId(field.id).value.trim();
      list.appendChild(el('dt', '', field.label + ' (' + field.unit + ')'));
      list.appendChild(el('dd', '', raw || 'не заполнено'));
    });
  }

  function render() {
    const read = readInputs();
    const scenario = read.blank ? null : logic.roiScenario(read.inputs);
    if (read.blank) {
      showState('empty');
    } else if (scenario.errors) {
      showState('error');
      renderError(scenario.errors);
    } else {
      showState('ok');
      renderResults(scenario);
    }
    renderSensitivity(scenario, read);
    renderPrintValues();
  }

  function fillExample() {
    FIELDS.forEach(function (field) { byId(field.id).value = String(EXAMPLE[field.key]); });
  }

  function bind() {
    FIELDS.forEach(function (field) {
      byId(field.id).addEventListener('input', render);
    });
    byId('roi-fill-example').addEventListener('click', function () {
      fillExample();
      render();
    });
    byId('roi-clear').addEventListener('click', function () {
      FIELDS.forEach(function (field) { byId(field.id).value = ''; });
      render();
      byId('roi-contacts').focus();
    });
    byId('roi-print').addEventListener('click', function () { window.print(); });
  }

  fillExample();
  bind();
  render();
})();
