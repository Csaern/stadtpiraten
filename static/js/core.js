// Gemeinsame Bausteine: Daten vom Server, Hilfsfunktionen und kleine Bedienelemente.
import { attachSheet } from './motion.js';

export const S = { me: null, teams: [], rooms: [], walls: [], shelves: [], boxes: [], categories: [], items: [], holdings: [], wishlist: [], users: [], reports: [] };

// ---------- Anfragen, Ladeanzeige und Verbindung ----------
// Solange eine Anfrage läuft, steht data-busy am <html>: oben läuft ein Balken, Schaltflächen sind gesperrt
// (Klicks werden abgefangen, der Fokus bleibt wo er ist), damit nichts doppelt gebucht wird.
let pending = 0;
let held = false; // gesperrt, solange die Frage „Erneut versuchen?“ offen ist
const syncBusy = () => document.documentElement.toggleAttribute('data-busy', pending > 0 || held);
const busy = (step) => { pending += step; syncBusy(); };
const blockWhileBusy = (event) => {
  if (!document.documentElement.hasAttribute('data-busy')) return;
  if (event.type === 'click' && (!event.target.closest?.('button, [role="button"]') || event.target.closest('#toasts'))) return;
  event.preventDefault();
  event.stopPropagation();
};
document.addEventListener('click', blockWhileBusy, true);
document.addEventListener('submit', blockWhileBusy, true);

// Dezenter Hinweis, solange das Gerät offline ist oder der Server zuletzt nicht erreichbar war
let unreachable = false;
const syncOffline = () => { const note = document.getElementById('offline'); if (note) note.hidden = navigator.onLine && !unreachable; };
window.addEventListener('online', syncOffline);
window.addEventListener('offline', syncOffline);
syncOffline();

// Jede schreibende Anfrage trägt eine Kennung. Wiederholt „Erneut versuchen“ dieselbe Anfrage, erkennt der
// Server sie daran und bucht nicht doppelt, falls die erste doch angekommen war (nur die Antwort ging verloren).
let scope = null; // { id, calls } während attempt() läuft
const shortHash = (text) => { let hash = 5381; for (let index = 0; index < text.length; index++) hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0; return hash.toString(36); };
const randomId = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

// Ohne Sitzung (401) geht es zur Anmeldung, je Seitenaufruf aber nur ein einziges Mal: Liefern mehrere
// Aufrufe nebeneinander 401, begänne sonst jeder eine eigene Anmeldung bei Microsoft, und die scheitern
// aneinander (AADSTS165000).
let loginStarted = false;
function toLogin() {
  if (loginStarted) return;
  loginStarted = true;
  location.assign('/auth/login');
}
// Für „Zurück“ von Microsoft: sagt, ob von hier aus eine Anmeldung begonnen wurde, und gibt die nächste frei
export function loginReturned() {
  const started = loginStarted;
  loginStarted = false;
  return started;
}

export async function api(path, { method = 'GET', body, raw, type } = {}) {
  const options = { method, headers: {}, credentials: 'same-origin' };
  if (raw !== undefined) { options.body = raw; options.headers['Content-Type'] = type; }
  else if (body !== undefined) { options.body = JSON.stringify(body); options.headers['Content-Type'] = 'application/json'; }
  if (method !== 'GET') {
    const content = typeof options.body === 'string' ? options.body : raw ? `${raw.name}:${raw.size}` : '';
    options.headers['X-Request-Id'] = `${scope ? `${scope.id}.${scope.calls++}` : randomId()}.${shortHash(`${method} ${path} ${content}`)}`;
  }
  // Bei schwachem Netz nicht endlos warten (Uploads dürfen länger dauern)
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), raw !== undefined ? 60000 : 15000);
  options.signal = abort.signal;
  busy(1);
  let response;
  try { response = await fetch(path, options); }
  catch {
    unreachable = true; syncOffline();
    const error = new Error(method === 'GET' ? 'Keine Verbindung zum Server.' : 'Keine Verbindung zum Server. Es wurde nichts gebucht.');
    error.network = true;
    throw error;
  } finally { clearTimeout(timer); busy(-1); }
  unreachable = false; syncOffline();
  let data = null;
  try { data = await response.json(); } catch { /* keine JSON-Antwort */ }
  if (!response.ok) {
    const detail = data && typeof data.detail === 'string' ? data.detail : 'Die Eingabe ist unvollständig oder ungültig';
    const error = new Error(detail);
    error.status = response.status;
    if (response.status === 401) toLogin();
    throw error;
  }
  return data;
}

export async function reload() {
  Object.assign(S, await api('/api/state'));
  document.dispatchEvent(new Event('lager:state'));
}

// Führt eine Aktion aus und zeigt Fehler als Hinweis an. Gibt false zurück, wenn sie scheitert.
// Fehlt die Verbindung, bleibt alles stehen (auch Eingaben im offenen Dialog) und es erscheint
// „Erneut versuchen“; erst danach geht es beim Aufrufer weiter.
export async function attempt(action) {
  const id = randomId();
  for (;;) {
    scope = { id, calls: 0 };
    try { await action(); return true; }
    catch (error) {
      if (!error.network) { toast(error.message, true); return false; }
      scope = null;
      if (!(await askRetry(error.message))) return false;
    } finally { scope = null; }
  }
}

// Bleibender Hinweis mit „Erneut versuchen“ und „Abbrechen“. Bis zur Antwort bleiben die übrigen Schaltflächen gesperrt.
function askRetry(message) {
  return new Promise((resolve) => {
    const host = document.getElementById('toasts');
    const answer = (again) => { element.remove(); hideToasts(host); held = false; syncBusy(); resolve(again); };
    const retry = h('button', { class: 'btn compact', type: 'button', onclick: () => answer(true) }, 'Erneut versuchen');
    const element = h('div', { class: 'toast error ask', role: 'alert' },
      h('span', {}, message),
      h('div', { class: 'toast-actions' }, retry, h('button', { class: 'btn ghost compact', type: 'button', onclick: () => answer(false) }, 'Abbrechen')));
    held = true; syncBusy();
    host.append(element);
    try { host.hidePopover(); host.showPopover(); } catch { /* ältere Browser */ }
    retry.focus();
  });
}
const hideToasts = (host) => { if (!host.children.length) { try { host.hidePopover(); } catch { /* egal */ } } };

// ---------- Abgeleitete Daten ----------
export const byId = (list, id) => list.find((entry) => entry.id === id);
// Rechte kommen aus den Teams (GET /api/state liefert sie zusammengefasst in S.me)
export const AREA_LABELS = { meldungen: 'Meldungen', entnommen: 'Entnommen', artikel: 'Artikel', lager: 'Räume', nutzer: 'Personen und Teams' };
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
  chevron: ['m6 9 6 6 6-6'],
  back: ['m15 5-7 7 7 7'],
  edit: ['M4 20h4L19 9l-4-4L4 16Z', 'm13.5 6.5 4 4'],
  wall: ['M3 6h18v12H3Z', 'M3 12h18', 'M9 6v6', 'M15 12v6'],
  shelf: ['M5 3v18', 'M19 3v18', 'M5 7h14', 'M5 13h14', 'M5 19h14'],
  forward: ['m9 5 7 7-7 7'],
  bell: ['M6 9a6 6 0 0 1 12 0c0 6 2 7.5 2 7.5H4S6 15 6 9Z', 'M10 20a2 2 0 0 0 4 0'],
  out: ['M12 15V4', 'm7.5 8 4.5-4 4.5 4', 'M4 14v5h16v-5'],
  in: ['M12 4v11', 'm7.5 11 4.5 4 4.5-4', 'M4 14v5h16v-5'],
  rooms: ['M4 4h16v16H4Z', 'M4 13h9', 'M13 4v16'],
  users: ['M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M2 21a7 7 0 0 1 14 0', 'M16.5 4.5a4 4 0 0 1 0 7', 'M18.5 14.6A7 7 0 0 1 22 21'],
  home: ['M3 10.5 12 3l9 7.5', 'M5 9.5V20h14V9.5', 'M10 20v-6h4v6'],
  bookmark: ['M6 4h12v17l-6-4-6 4Z'],
  search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z', 'm20 20-4-4'],
  user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M4 21a8 8 0 0 1 16 0'],
  assign: ['M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M2.5 21a7.5 7.5 0 0 1 11-6.6', 'M15 18h7', 'm19 15 3 3-3 3'],
  sliders: ['M4 6h16', 'M4 12h16', 'M4 18h16', 'M15 4v4', 'M8 10v4', 'M17 16v4'],
  more: ['M5 11.5a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1Z', 'M12 11.5a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1Z', 'M19 11.5a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1Z'],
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
  setTimeout(() => { element.remove(); hideToasts(host); }, isError ? 5000 : 2800);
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
  const head = h('header', {});
  const dialog = h('dialog', { class: 'sheet' + (wide ? ' wide' : '') },
    fill(head, h('h2', {}, title), h('button', { class: 'close', type: 'button', 'aria-label': 'Schließen', onclick: () => dialog.close() }, icon('close'))),
    h('div', { class: 'sheet-body' }, body),
    actions.length ? h('footer', {}, actions) : null);
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { dialog.remove(); onClose?.(); });
  document.body.append(dialog);
  dialog.showModal();
  attachSheet(dialog, head); // am Smartphone: fährt von unten herein und lässt sich am Kopf wegziehen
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
      h('p', { class: 'muted' }, 'Die Verwaltung wird benachrichtigt und entscheidet, ob der Artikel aus dem Bestand entfernt wird.'),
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

// Auswahl als eigenes Blatt statt als Aufklappmenü des Browsers (dessen Liste ist am Rechner winzig und lässt sich
// nicht gestalten): große Zeilen mit Zusatzangabe, bei vielen Einträgen mit Suche. Ersetzt in der ganzen App <select>
// und verhält sich so: `value` lesen und setzen, nach der Wahl ein „change“-Ereignis (also `onchange` wie gewohnt),
// `setOptions()` tauscht die Einträge. options: [{ value, label, meta, group, disabled }]; ein Eintrag mit value ''
// steht für „alle“ oder „keine“. `label` benennt das Feld für Vorleseprogramme, wenn kein sichtbares Etikett davorsteht.
export function picker({ title, label, placeholder = 'Bitte wählen', options = [], value = '', onChange, search, compact = false, ...attrs }) {
  let current = value == null ? '' : String(value);
  const text = h('span', { class: 'picker-text' });
  const button = h('button', { ...attrs, class: 'picker' + (compact ? ' compact' : ''), type: 'button', 'aria-haspopup': 'dialog' }, text, icon('chevron', 18));
  const sync = () => {
    const chosen = options.find((option) => String(option.value) === current);
    text.textContent = chosen ? chosen.label : placeholder;
    text.classList.toggle('muted', !chosen);
    if (label) button.setAttribute('aria-label', `${label}: ${text.textContent}`);
  };
  button.addEventListener('click', () => {
    const list = h('div', { class: 'list picker-list' });
    const choose = (option) => {
      current = String(option.value); sync(); dialog.close();
      onChange?.(current);
      button.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const draw = (needle = '') => {
      const words = needle.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const found = options.filter((option) => words.every((word) => `${option.label} ${option.meta ?? ''} ${option.group ?? ''}`.toLowerCase().includes(word)));
      let group = null;
      fill(list, found.length ? found.map((option) => {
        const chosen = String(option.value) === current;
        const head = option.group && option.group !== group ? h('div', { class: 'picker-group' }, option.group) : null;
        group = option.group ?? null;
        return [head, h('button', { class: 'row picker-row', type: 'button', disabled: Boolean(option.disabled), 'aria-pressed': String(chosen), onclick: () => choose(option) },
          h('div', { class: 'row-main' }, h('div', { class: 'title' }, option.label), option.meta ? h('div', { class: 'row-meta' }, option.meta) : null),
          chosen ? icon('check', 20) : null)];
      }) : h('p', { class: 'muted', style: 'margin:1rem 0' }, 'Nichts gefunden.'));
    };
    const name = title ?? label ?? 'Auswählen';
    const input = (search ?? options.length > 8) ? h('input', { type: 'search', class: 'picker-search', placeholder: 'Suchen', 'aria-label': `${name} durchsuchen`, oninput: () => draw(input.value) }) : null;
    draw();
    const dialog = openDialog({ title: name, body: [input, list] });
    list.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'center' });
  });
  Object.defineProperty(button, 'value', { get: () => current, set: (next) => { current = next == null ? '' : String(next); sync(); } });
  button.setOptions = (next) => { options = next; sync(); };
  sync();
  return button;
}
