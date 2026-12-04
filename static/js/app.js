// Einstieg: Anmeldung, Rahmen mit Navigation und Wechsel zwischen den Ansichten.
import { S, api, reload, attempt, h, icon, fill, can, canManage, myHoldings, lowStock } from './core.js';
import { viewBestand, viewMerkliste, viewMeine } from './views-user.js';
import { viewPick } from './pick.js';
import { viewAdmin, viewAssign } from './admin.js';
import { viewStart } from './start.js';

// Bei jeder Änderung am Frontend erhöhen; steht oben rechts neben dem Namen
export const VERSION = '0.4.7';

const root = document.getElementById('app');
const routes = {
  start: { label: 'Start', icon: 'home', view: viewStart },
  bestand: { label: 'Bestand', icon: 'box', view: viewBestand },
  merkliste: { label: 'Merkliste', icon: 'bookmark', view: viewMerkliste, count: () => S.wishlist.length },
  raussuchen: { label: 'Raussuchen', icon: 'search', view: viewPick },
  meine: { label: 'Bei mir', icon: 'user', view: viewMeine, count: () => myHoldings().length },
  zuweisen: { label: 'Zuweisen', icon: 'assign', view: viewAssign, allowed: () => can('entnommen') },
  verwaltung: { label: 'Verwaltung', icon: 'sliders', view: viewAdmin, allowed: canManage, wide: true, count: () => (can('meldungen') ? S.reports.length + lowStock().length : 0) },
};
const allowed = (route) => !route.allowed || route.allowed();
const SLOT = 52; // Breite eines Punkts der Navigation in Pixel (3,25rem)
let cleanup = null;
let drawNav = () => {};
document.addEventListener('lager:state', () => drawNav());

async function start() {
  // Erstes Laden: solange nichts da ist, steht ein Hinweis (der Balken oben läuft über data-busy)
  if (!root.childElementCount) fill(root, h('main', { class: 'loading', role: 'status' }, h('p', { class: 'muted' }, 'Lager wird geladen')));
  try { await reload(); }
  catch (error) {
    if (error.status === 401) return showLogin();
    return fill(root, h('main', {}, h('h1', {}, 'Der Server antwortet nicht'),
      h('p', {}, error.network ? 'Es besteht keine Verbindung zum Server. Prüfe das WLAN und ob „python run.py“ noch läuft.' : 'Läuft „python run.py“ noch?'),
      h('button', { class: 'btn', type: 'button', onclick: start }, 'Erneut versuchen')));
  }
  showShell();
}

function showLogin() {
  cleanup?.(); cleanup = null; drawNav = () => {};
  const username = h('input', { type: 'text', autocomplete: 'username', autocapitalize: 'none', required: true });
  const password = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const submit = async (event) => {
    event.preventDefault();
    if (await attempt(() => api('/api/login', { method: 'POST', body: { username: username.value, password: password.value } }))) start();
  };
  const demo = (name) => h('button', { class: 'link', type: 'button', onclick: () => { username.value = name; password.value = name; } }, name);
  fill(root, h('div', { class: 'login' },
    h('h1', {}, 'Stadtpiraten App'),
    h('form', { onsubmit: submit },
      h('label', { class: 'field' }, h('span', {}, 'Benutzername'), username),
      h('label', { class: 'field' }, h('span', {}, 'Passwort'), password),
      h('button', { class: 'btn block', type: 'submit' }, 'Anmelden')),
    h('div', { class: 'demo' },
      h('p', {}, 'Testzugänge im Prototyp. Das Passwort entspricht jeweils dem Benutzernamen.'),
      demo('admin'), demo('anna'), demo('ben'))));
  username.focus();
}

function showShell() {
  const nav = h('nav', { class: 'nav', 'aria-label': 'Hauptmenü' });
  const main = h('main', {});
  const logout = async () => { await attempt(() => api('/api/logout', { method: 'POST' })); location.hash = ''; showLogin(); };
  fill(root,
    h('header', { class: 'top' },
      h('a', { class: 'brand', href: '#start' }, 'Übersicht'), nav,
      h('div', { class: 'who' }, h('span', { class: 'version', title: 'Version der App' }, `v${VERSION}`), h('span', { class: 'name' }, S.me.name), h('button', { class: 'link', type: 'button', onclick: logout }, 'Abmelden'))),
    main);

  // Navigation mit Icons; der Name steht als Tooltip und für Vorleseprogramme am Link.
  // Was nicht in die Leiste passt, liegt hinter „Mehr“ (dort mit Namen).
  let menuOpen = false;
  let slots = 0;
  drawNav = () => {
    const active = currentRoute().key;
    const entries = Object.entries(routes).filter(([, route]) => allowed(route));
    const link = ([key, route], named) => {
      const count = route.count?.() || 0;
      return h('a', { href: `#${key}`, 'aria-current': key === active ? 'page' : null, title: named ? null : route.label, 'aria-label': route.label + (count ? ` (${count})` : '') },
        icon(route.icon, 22), named ? h('span', {}, route.label) : null, count ? h('span', { class: 'count' }, String(count)) : null);
    };
    slots = Math.max(2, Math.floor(nav.clientWidth / SLOT));
    const shown = entries.length <= slots ? entries : entries.slice(0, slots - 1);
    const rest = entries.slice(shown.length);
    const toggle = (open) => { menuOpen = open; drawNav(); if (open) nav.querySelector('.nav-menu a')?.focus(); else nav.querySelector('.nav-more > button')?.focus(); };
    fill(nav, shown.map((entry) => link(entry, false)),
      rest.length ? h('div', { class: 'nav-more' },
        h('button', { type: 'button', class: rest.some(([key]) => key === active) ? 'current' : null, title: 'Mehr', 'aria-label': 'Mehr', 'aria-haspopup': 'true', 'aria-expanded': String(menuOpen), onclick: () => toggle(!menuOpen) }, icon('more', 22)),
        menuOpen ? h('div', { class: 'nav-menu', onkeydown: (event) => { if (event.key === 'Escape') toggle(false); } }, rest.map((entry) => link(entry, true))) : null) : null);
  };
  new ResizeObserver(() => { if (Math.max(2, Math.floor(nav.clientWidth / SLOT)) !== slots) drawNav(); }).observe(nav);
  document.addEventListener('click', (event) => { if (menuOpen && nav.isConnected && !event.target.closest?.('.nav-more')) { menuOpen = false; drawNav(); } });
  const show = () => {
    cleanup?.(); cleanup = null;
    const { key, rest } = currentRoute();
    const route = routes[key];
    menuOpen = false;
    main.className = route.wide ? 'wide' : '';
    fill(main);
    window.scrollTo(0, 0);
    cleanup = route.view(main, rest) || null;
    drawNav();
  };
  window.onhashchange = show;
  show();
}

function currentRoute() {
  const [key, ...rest] = location.hash.replace(/^#/, '').split('/');
  const known = routes[key] && allowed(routes[key]);
  return { key: known ? key : 'start', rest: rest.join('/') };
}

start();
