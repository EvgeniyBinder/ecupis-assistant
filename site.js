/*
 * Поведение страницы продукта: заготовки секций из content.json, список источников
 * из sources.json и кнопка «Обсудить на встрече». Никаких внешних запросов:
 * оба JSON лежат рядом с index.html, пути относительные.
 */
(function () {
  'use strict';

  function loadJson(name) {
    return fetch(new URL(name, document.baseURI)).then(function (res) {
      if (!res.ok) throw new Error(name + ': HTTP ' + res.status);
      return res.json();
    }).catch(function () { return null; });
  }

  function renderItems(sectionId, bodyId, items) {
    const section = document.getElementById(sectionId);
    const body = document.getElementById(bodyId);
    if (!section || !body || !Array.isArray(items) || !items.length) return;
    for (const item of items) {
      const box = document.createElement('div');
      box.className = 'placeholder-item';
      const title = document.createElement('h3');
      title.textContent = String((item && item.title) || '');
      const text = document.createElement('p');
      text.textContent = String((item && item.text) || '');
      box.append(title, text);
      body.appendChild(box);
    }
    section.hidden = false;
  }

  function renderSources(entries) {
    const list = document.getElementById('sources-list');
    if (!list || !Array.isArray(entries) || !entries.length) return;
    for (const entry of entries) {
      if (!entry) continue;
      const li = document.createElement('li');
      li.setAttribute('data-testid', 'source-item');
      const url = String(entry.url || '');
      const title = String(entry.title || entry.id || '');
      if (/^https?:\/\//.test(url)) {
        const a = document.createElement('a');
        a.href = url;
        a.rel = 'noopener noreferrer';
        a.textContent = title;
        li.appendChild(a);
      } else {
        // Внутренние отчёты цитируем текстом: в dist/site/ самого репозитория нет.
        const span = document.createElement('span');
        span.textContent = title;
        li.appendChild(span);
      }
      const meta = document.createElement('span');
      meta.className = 'src-meta';
      meta.textContent = ' · ' + [entry.date, entry.label].filter(Boolean).join(' · ');
      li.append(meta);
      list.appendChild(li);
    }
  }

  const cta = document.getElementById('meet-cta');
  if (cta) {
    cta.addEventListener('click', function () {
      const note = document.getElementById('meet-note');
      if (note) note.hidden = false;
    });
  }

  loadJson('content.json').then(function (content) {
    if (!content) return;
    renderItems('new-modules', 'new-modules-body', content.newModules);
    renderItems('outcomes', 'outcomes-body', content.outcomes);
  });
  loadJson('sources.json').then(function (data) {
    renderSources(data && data.sources);
  });
})();
