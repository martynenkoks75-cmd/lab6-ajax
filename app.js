'use strict';

const view = document.body.dataset.view;
const byId = (id) => document.getElementById(id);
const cookiePath = new URL('./', location.href).pathname;
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long' });

function writeCookie(name, value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const encoded = btoa(String.fromCharCode(...bytes));
  if (encoded.length > 3700) return false;
  document.cookie = 'lab6_' + name + '=' + encoded + '; Max-Age=604800; Path=' + cookiePath
    + '; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
  return true;
}

function readCookie(name) {
  const prefix = 'lab6_' + name + '=';
  const cookie = document.cookie.split('; ').find((part) => part.startsWith(prefix));
  try {
    if (!cookie) return null;
    const bytes = Uint8Array.from(atob(cookie.slice(prefix.length)), (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function make(tag, label, className) {
  const element = document.createElement(tag);
  if (label !== undefined) element.textContent = label;
  if (className) element.className = className;
  return element;
}

function button(label, action) {
  const element = make('button', label);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

class AjaxClient {
  async query(type, params, signal) {
    const response = await fetch('ajax.php?type=' + encodeURIComponent(type), {
      method: 'POST',
      body: new URLSearchParams({ type, ...params }),
      signal
    });
    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error('Сервер не вернул JSON. Откройте проект через PHP.');
    }
    if (!response.ok) throw new Error(payload.error || 'Ошибка HTTP ' + response.status);
    return payload;
  }
}

function setupSearch() {
  const api = new AjaxClient();
  const form = byId('filters');
  const results = byId('results');
  const status = byId('status');
  const more = byId('more');
  const pages = byId('pages');
  const restored = byId('restored');
  const isNews = view === 'news';
  let request;
  let detailRequest;
  let criteria = { q: '', sort: 'default' };
  let state = { items: [], page: 1, pages: 1, total: 0 };
  let inputTimer;
  let cacheCount = 0;

  function openNews(item) {
    const dialog = byId('article');
    detailRequest?.abort();
    const controller = new AbortController();
    detailRequest = controller;
    byId('article-title').textContent = item.title;
    byId('article-body').textContent = 'Загрузка…';
    dialog.showModal();
    api.query('news', { id: item.id }, controller.signal).then((article) => {
      if (detailRequest !== controller || !dialog.open) return;
      byId('article-title').textContent = article.title;
      byId('article-body').textContent = article.body;
    }).catch((error) => {
      if (error.name !== 'AbortError' && detailRequest === controller && dialog.open) {
        byId('article-body').textContent = error.message;
      }
    });
  }
  byId('article')?.addEventListener('close', () => detailRequest?.abort());

  function renderPagination() {
    pages.replaceChildren();
    if (state.pages <= 1) return;
    const prev = button('← Назад', () => load(state.page - 1));
    prev.disabled = state.page === 1;
    pages.append(prev);
    for (let page = 1; page <= state.pages; page++) {
      const item = button(String(page), () => load(page));
      item.setAttribute('aria-label', 'Страница ' + page);
      if (page === state.page) item.setAttribute('aria-current', 'page');
      pages.append(item);
    }
    const next = button('Далее →', () => load(state.page + 1));
    next.disabled = state.page >= state.pages;
    pages.append(next);
  }

  function render() {
    results.replaceChildren();
    state.items.forEach((item, index) => {
      const element = make(isNews ? 'article' : 'li', isNews ? undefined : item.name);
      element.classList.toggle('result--restored', index < cacheCount);
      if (isNews) {
        const date = make('time', dateFormat.format(new Date(item.date + 'T12:00:00')));
        date.dateTime = item.date;
        element.append(date, make('h2', item.title), make('p', item.summary), button('Прочитать больше', () => openNews(item)));
      }
      results.append(element);
    });
    restored.hidden = !cacheCount;
    if (isNews) renderPagination();
    else more.hidden = state.items.length >= state.total;
    status.textContent = state.total ? 'Найдено: ' + state.total + '. Показано: ' + state.items.length + '.' : 'Совпадений нет.';
  }

  function saveState() {
    const snapshot = { criteria, state: { ...state, items: [...state.items] } };
    while (!writeCookie(view, snapshot) && snapshot.state.items.length) snapshot.state.items.pop();
  }

  async function load(page = 1, append = false) {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    const params = isNews ? { page } : { offset: append ? state.items.length : 0 };
    if (more) more.disabled = true;
    status.textContent = 'Загрузка…';
    results.setAttribute('aria-busy', 'true');
    try {
      const payload = await api.query(view, { ...criteria, ...params }, controller.signal);
      if (request !== controller) return;
      if (!append) cacheCount = 0;
      state = { ...payload, items: append ? [...state.items, ...payload.items] : payload.items };
      render();
      saveState();
    } catch (error) {
      if (error.name !== 'AbortError' && request === controller) status.textContent = error.message;
    } finally {
      if (request === controller) {
        results.removeAttribute('aria-busy');
        if (more) more.disabled = false;
      }
    }
  }

  function search() {
    clearTimeout(inputTimer);
    const data = new FormData(form);
    criteria = { q: data.get('q').trim(), sort: data.get('sort') };
    state = { items: [], page: 1, pages: 1, total: 0 };
    cacheCount = 0;
    render();
    load();
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    search();
  });
  form.elements.q.addEventListener('input', () => {
    clearTimeout(inputTimer);
    inputTimer = setTimeout(search, 260);
  });
  form.elements.sort.addEventListener('change', search);
  more?.addEventListener('click', () => load(1, true));

  const saved = readCookie(view);
  if (saved?.state && Array.isArray(saved.state.items) && typeof saved.criteria?.q === 'string') {
    state = saved.state;
    criteria = saved.criteria;
    form.elements.q.value = criteria.q;
    form.elements.sort.value = criteria.sort;
    cacheCount = state.items.length;
    render();
    if (isNews) {
      // Keep the cookie results visible while checking the current page with AJAX.
      const current = new AbortController();
      request = current;
      api.query('news', { ...criteria, page: state.page }, current.signal).then((fresh) => {
        if (request !== current) return;
        if (JSON.stringify(fresh.items) !== JSON.stringify(state.items) || fresh.total !== state.total) {
          state = fresh;
          cacheCount = 0;
          render();
          saveState();
        }
      }).catch((error) => {
        if (request === current && error.name !== 'AbortError') status.textContent = 'Показаны данные из cookies. ' + error.message;
      });
    }
  } else {
    load();
  }
}

const days = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];

function weekInfo(date) {
  const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const year = date.getMonth() >= 8 ? date.getFullYear() : date.getFullYear() - 1;
  const september = new Date(Date.UTC(year, 8, 1));
  const offset = (september.getUTCDay() + 6) % 7;
  const elapsed = (today - september.getTime()) / 86400000 + offset;
  const number = Math.floor(elapsed / 7) + 1;
  return { number, parity: number % 2 ? 'upper' : 'lower' };
}

async function setupSchedule() {
  const now = new Date();
  const day = ((now.getDay() + 6) % 7) + 1;
  const term = weekInfo(now);
  byId('today').textContent = dateFormat.format(now);
  byId('today').dateTime = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  byId('week-name').textContent = term.parity === 'upper' ? 'Верхняя неделя' : 'Нижняя неделя';
  byId('week-tip').textContent = 'Учебная неделя № ' + term.number;
  byId('week').title = byId('week-tip').textContent;
  const form = byId('schedule-form');
  const status = byId('status');
  status.textContent = 'Загрузка расписания…';
  let lessons, slots;
  try {
    [lessons, slots] = await Promise.all(['schedule', 'bells'].map(async (name) => {
      const response = await fetch('data/' + name + '.json');
      if (!response.ok) throw new Error('Расписание недоступно.');
      return response.json();
    }));
  } catch {
    status.textContent = 'Не удалось загрузить расписание. Откройте проект через локальный сервер.';
    return;
  }
  const timeBySlot = new Map(slots.map((slot) => [slot.slot, slot]));
  for (const [field, values] of [
    ['course', [...new Set(lessons.map((row) => row.course))].sort()],
    ['group', [...new Set(lessons.map((row) => row.group))].sort()],
    ['day', days.map((_, index) => index + 1)]
  ]) {
    values.forEach((value) => {
      const option = make('option', field === 'day' ? days[value - 1] : field === 'course' ? value + ' курс' : value);
      option.value = value;
      form.elements[field].append(option);
    });
  }
  const defaults = { subject: '', course: '', group: '', day: String(day) };
  function apply(values) {
    for (const [key, fallback] of Object.entries(defaults)) {
      const input = form.elements[key];
      input.value = typeof values[key] === 'string' ? values[key] : fallback;
      if (input.tagName === 'SELECT' && input.selectedIndex < 0) input.value = fallback;
      input.classList.toggle('field--restored', Boolean(values[key]) && input.value !== fallback);
    }
  }
  const saved = readCookie('schedule');
  apply(saved || defaults);
  function render() {
    const values = Object.fromEntries(new FormData(form));
    const list = lessons.filter((row) => String(row.day) === values.day
      && (!values.course || String(row.course) === values.course)
      && (!values.group || row.group === values.group)
      && row.subject.toLocaleLowerCase('ru').includes(values.subject.trim().toLocaleLowerCase('ru'))
      && (row.week === 'both' || row.week === term.parity));
    const container = byId('lessons');
    container.replaceChildren();
    list.sort((a, b) => a.slot - b.slot).forEach((row) => {
      const slot = timeBySlot.get(row.slot);
      const time = slot ? slot.start + '–' + slot.end : 'Время уточняется';
      const box = make('details', undefined, 'lesson');
      box.name = 'lessons';
      const summary = make('summary');
      summary.append(make('span', days[row.day - 1]), make('span', row.slot + ' пара · ' + time), make('strong', row.subject), make('span', 'ауд. ' + row.room, 'lesson__room'));
      box.append(summary, make('p', row.format + ' · ' + row.teacher + ' · ' + row.course + ' курс · ' + row.group));
      container.append(box);
    });
    const marked = form.querySelector('.field--restored');
    status.textContent = (list.length ? 'Пар по фильтру: ' + list.length + '.' : 'На выбранный день по этим фильтрам пар нет.')
      + (marked ? ' Зелёные поля восстановлены из cookies.' : '');
  }
  form.addEventListener('input', (event) => {
    event.target.classList.remove('field--restored');
    writeCookie('schedule', Object.fromEntries(new FormData(form)));
    render();
  });
  form.addEventListener('submit', (event) => event.preventDefault());
  form.addEventListener('reset', (event) => {
    event.preventDefault();
    apply(defaults);
    document.cookie = 'lab6_schedule=; Max-Age=0; Path=' + cookiePath + '; SameSite=Lax';
    render();
  });
  render();
}

if (view === 'schedule') setupSchedule();
else setupSearch();

