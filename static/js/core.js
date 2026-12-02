// Gemeinsame Bausteine: Daten vom Server, Hilfsfunktionen und kleine Bedienelemente.

export const S = { me: null, teams: [], rooms: [], walls: [], shelves: [], boxes: [], categories: [], items: [], holdings: [], wishlist: [], users: [], reports: [] };

export async function api(path, { method = 'GET', body, raw, type } = {}) {
  const options = { method, headers: {}, credentials: 'same-origin' };
  if (raw !== undefined) { options.body = raw; options.headers['Content-Type'] = type; }
  else if (body !== undefined) { options.body = JSON.stringify(body); options.headers['Content-Type'] = 'application/json'; }
  const response = await fetch(path, options);
  let data = null;
  try { data = await response.json(); } catch { /* keine JSON-Antwort */ }
  if (!response.ok) {
    const detail = data && typeof data.detail === 'string' ? data.detail : 'Die Eingabe ist unvollständig oder ungültig';
    const error = new Error(detail);
    error.status = response.status;
    throw error;
  }
  return data;
}

export async function reload() {
  Object.assign(S, await api('/api/state'));
  document.dispatchEvent(new Event('lager:state'));
}

// Führt eine Aktion aus und zeigt Fehler als Hinweis an. Gibt false zurück, wenn sie scheitert.
export async function attempt(action) {
  try { await action(); return true; }
  catch (error) { toast(error.message, true); return false; }
}

// ---------- Abgeleitete Daten ----------
export const byId = (list, id) => list.find((entry) => entry.id === id);
// Rechte kommen aus den Teams (GET /api/state liefert sie zusammengefasst in S.me)
export const AREA_LABELS = { meldungen: 'Meldungen', entnommen: 'Entnommen', artikel: 'Artikel', lager: 'Räume', nutzer: 'Nutzer und Teams' };
export const can = (area) => Boolean(S.me?.areas?.includes(area));
export const canManage = () => Boolean(S.me?.areas?.length);
export const canBorrow = (item) => item.can_borrow !== false;
export const roomAllowed = (roomId) => S.me?.rooms == null || S.me.rooms.includes(roomId);

export function boxLabel(boxId) {
  const box = byId(S.boxes, boxId);
  const shelf = box && byId(S.shelves, box.shelf_id);
  return shelf ? `${shelf.name}-${box.level}-${box.slot}` : null;
}
// Räume: jeder Artikel gehört zu genau einem Raum, Kisten über ihr Regal
export const roomName = (roomId) => byId(S.rooms, roomId)?.name ?? '';
export function boxRoomId(boxId) {
  const box = byId(S.boxes, boxId);
  return box ? byId(S.shelves, box.shelf_id)?.room_id ?? null : null;
}
export const boxTitle = (boxId) => `Kiste ${boxLabel(boxId)}` + (S.rooms.length > 1 ? ` · ${roomName(boxRoomId(boxId))}` : '');
// Kisten pro Reihe eines Regals, von unten nach oben (Reihe 1 ist die unterste). Die Zahl der Reihen ergibt sich aus den Kisten.
export function levelsOf(shelf) {
  const boxes = S.boxes.filter((box) => box.shelf_id === shelf.id);
  const rows = Math.max(1, ...boxes.map((box) => box.level));
  return Array.from({ length: rows }, (_, index) => boxes.filter((box) => box.level === index + 1).length);
}
export const shelvesIn = (roomId) => S.shelves.filter((shelf) => shelf.room_id === roomId);
export const holdersOf = (item) => S.holdings.filter((entry) => entry.item_id === item.id);
export const lentOf = (item) => holdersOf(item).reduce((sum, entry) => sum + entry.quantity, 0);
export const availableOf = (item) => (item.kind === 'consumable' ? item.quantity : item.quantity - lentOf(item));
export const categoryName = (item) => byId(S.categories, item.category_id)?.name ?? '';
export const wishOf = (item) => S.wishlist.find((entry) => entry.item_id === item.id);
export const myHoldings = () => S.holdings.filter((entry) => entry.user_id === S.me.id);
export const lowStock = () => S.items.filter((item) => item.kind === 'consumable' && item.quantity < item.min_stock);

export function statusText(item) {
  const available = availableOf(item);
  if (item.kind === 'consumable') return available > 0 ? `${available} ${item.unit} vorrätig` : 'Aufgebraucht';
  const holders = holdersOf(item).map((entry) => (item.quantity > 1 ? `${entry.user_name} (${entry.quantity})` : entry.user_name)).join(', ');
  if (item.quantity === 1) return available ? 'Verfügbar' : `Bei ${holders}`;
  return `${available} von ${item.quantity} verfügbar` + (holders ? `, bei ${holders}` : '');
}

// ---------- DOM ----------
export function h(tag, attrs, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key === 'class') element.className = value;
    else if (key in element && key !== 'value') element[key] = value;
    else if (key !== 'value') element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...clean(children));
  // value erst nach den Kindern setzen, damit es bei <select> die passende Option trifft
  if (attrs && attrs.value != null) element.value = attrs.value;
  return element;
}
const clean = (children) => children.flat(Infinity).filter((child) => child != null && child !== false && child !== '');
export function fill(element, ...children) { element.replaceChildren(...clean(children)); return element; }

export function svg(tag, attrs, ...children) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (value != null && value !== false) element.setAttribute(key, value);
  }
  element.append(...clean(children));
  return element;
}

// Linien-Icons aus einem Satz: 24er-Raster, 1,5 px Strich, Farbe vom umgebenden Text
const ICONS = {
  check: ['M4.5 12.5l5 5L19.5 7'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  minus: ['M5 12h14'],
  plus: ['M5 12h14', 'M12 5v14'],
  box: ['M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z', 'm3.3 7 8.7 5 8.7-5', 'M12 22V12'],
};
export function icon(name, size = 18) {
  return svg('svg', { class: 'icon', viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 36 / size, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    ICONS[name].map((d) => svg('path', { d })));
}

export function toast(message, isError = false) {
  const host = document.getElementById('toasts');
  const element = h('div', { class: 'toast' + (isError ? ' error' : ''), role: isError ? 'alert' : 'status' }, message);
  host.append(element);
  try { host.hidePopover(); host.showPopover(); } catch { /* ältere Browser */ }
  setTimeout(() => { element.remove(); if (!host.children.length) { try { host.hidePopover(); } catch { /* egal */ } } }, isError ? 5000 : 2800);
}

// Ort eines Artikels: Raum und Kistennummer, z. B. „Lager A-1-3“
export function locTag(item) {
  const label = boxLabel(item.box_id);
  return h('span', { class: 'place' },
    h('span', { class: 'room-name' }, roomName(item.room_id)),
    label ? h('span', { class: 'loc', title: 'Regal-Reihe-Kiste' }, label) : h('span', {}, 'keine Kiste'));
}

export function thumb(item) {
  return item.photo
    ? h('img', { class: 'thumb', src: `/uploads/${item.photo}`, alt: '', loading: 'lazy' })
    : h('div', { class: 'thumb', 'aria-hidden': 'true' }, icon('box', 20));
}

export function stepper({ value = 0, min = 0, max = Infinity, onChange, label = 'Menge' }) {
  let current = Math.max(min, Math.min(max, value));
  let locked = false;
  const output = h('output', {});
  const minus = h('button', { type: 'button', 'aria-label': `${label} verringern`, onclick: () => change(current - 1) }, icon('minus'));
  const plus = h('button', { type: 'button', 'aria-label': `${label} erhöhen`, onclick: () => change(current + 1) }, icon('plus'));
  const sync = () => {
    output.textContent = current;
    minus.disabled = locked || current <= min;
    plus.disabled = locked || current >= max;
  };
  const change = (next) => { current = Math.max(min, Math.min(max, next)); sync(); onChange?.(current); };
  const element = h('div', { class: 'stepper', role: 'group', 'aria-label': label }, minus, output, plus);
  element.get = () => current;
  element.lock = (state) => { locked = state; sync(); };
  sync();
  return element;
}

export function openDialog({ title, body, actions = [], wide = false, onClose }) {
  const dialog = h('dialog', { class: 'sheet' + (wide ? ' wide' : '') },
    h('header', {}, h('h2', {}, title), h('button', { class: 'close', type: 'button', 'aria-label': 'Schließen', onclick: () => dialog.close() }, icon('close'))),
    h('div', { class: 'sheet-body' }, body),
    actions.length ? h('footer', {}, actions) : null);
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { dialog.remove(); onClose?.(); });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export function field(label, control) { return h('label', { class: 'field' }, h('span', {}, label), control); }

// Schadensmeldung: für alle Nutzer aus Bestand und "Bei mir" erreichbar
export function openReportDialog(item, after) {
  const own = item.kind === 'consumable' ? (S.holdings.find((entry) => entry.item_id === item.id && entry.user_id === S.me.id)?.quantity ?? 0) : 0;
  const limit = Math.max(1, item.quantity + own);
  const amount = stepper({ value: 1, min: 1, max: limit, label: 'Anzahl' });
  const note = h('textarea', { placeholder: 'Was ist kaputt?', maxLength: 500 });
  const dialog = openDialog({
    title: `${item.name} als defekt melden`,
    body: [
      h('p', { class: 'muted' }, 'Die Verwaltung wird benachrichtigt und entscheidet, ob der Gegenstand aus dem Bestand entfernt wird.'),
      limit > 1 ? field('Anzahl defekter Stücke', amount) : null,
      field('Beschreibung', note),
    ],
    actions: [h('button', { class: 'btn', type: 'button', onclick: async () => {
      const ok = await attempt(() => api('/api/reports', { method: 'POST', body: { item_id: item.id, quantity: amount.get(), note: note.value } }));
      if (!ok) return;
      dialog.close();
      toast('Defekt gemeldet');
      await reload();
      after?.();
    } }, 'Defekt melden')],
  });
}
