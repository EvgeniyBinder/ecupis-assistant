/*
 * Поведение страницы продукта: список источников из sources.json и кнопка
 * «Обсудить на встрече». Разделы из film/script.json подставляет renderPage:
 * site/build.mjs при сборке dist/site/ и scripts/serve.mjs в dev-режиме.
 * Никаких внешних запросов: JSON лежит рядом с index.html, путь относительный.
 */
(function () {
  'use strict';

  function loadJson(name) {
    return fetch(new URL(name, document.baseURI)).then(function (res) {
      if (!res.ok) throw new Error(name + ': HTTP ' + res.status);
      return res.json();
    }).catch(function () { return null; });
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

  // Приложение загружаем, когда до него почти долистали: раньше оно отбирало канал у фильма.
  // loading="lazy" не подходит: на медленной сети Chrome начинает грузить за 2500 px.
  const app = document.getElementById('app-frame');
  if (app) {
    const open = function () { app.src = app.dataset.src; };
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries, observer) {
        if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
        observer.disconnect();
        open();
      }, { rootMargin: '300px' }).observe(app);
    } else open();
  }

  const cta = document.getElementById('meet-cta');
  if (cta) {
    cta.addEventListener('click', function () {
      const note = document.getElementById('meet-note');
      if (note) note.hidden = false;
    });
  }

  loadJson('sources.json').then(function (data) {
    renderSources(data && data.sources);
  });
})();
