// Einstieg: Anmeldung, Rahmen mit Navigation und Wechsel zwischen den Ansichten.
import { S, api, reload, attempt, h, fill, can, canManage, myHoldings, lowStock } from './core.js';
import { viewBestand, viewMerkliste, viewMeine } from './views-user.js';
import { viewPick } from './pick.js';
import { viewAdmin } from './admin.js';
import { viewStart } from './start.js';

// Bei jeder Änderung am Frontend erhöhen; steht oben rechts neben dem Namen
export const VERSION = '0.4.6';

const root = document.getElementById('app');
const routes = {
  start: { label: 'Start', view: viewStart },
  bestand: { label: 'Bestand', view: viewBestand },
  merkliste: { label: 'Merkliste', view: viewMerkliste, count: () => S.wishlist.length },
  raussuchen: { label: 'Raussuchen', view: viewPick },
  meine: { label: 'Bei mir', view: viewMeine, count: () => myHoldings().length },
  verwaltung: { label: 'Verwaltung', view: viewAdmin, admin: true, wide: true, count: () => (can('meldungen') ? S.reports.length + lowStock().length : 0) },
};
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

  drawNav = () => {
    const active = currentRoute().key;
    fill(nav, Object.entries(routes).filter(([, route]) => !route.admin || canManage()).map(([key, route]) => {
      const count = route.count?.() || 0;
      return h('a', { href: `#${key}`, 'aria-current': key === active ? 'page' : null }, route.label, count ? h('span', { class: 'count' }, String(count)) : null);
    }));
    // Auf dem Smartphone passt die Leiste nicht immer ganz ins Bild: den aktiven Punkt sichtbar halten
    nav.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const show = () => {
    cleanup?.(); cleanup = null;
    const { key, rest } = currentRoute();
    const route = routes[key];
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
  const known = routes[key] && (!routes[key].admin || canManage());
  return { key: known ? key : 'start', rest: rest.join('/') };
}

start();
