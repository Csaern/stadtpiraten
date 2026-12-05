// Verwaltung: Seitenleiste mit den Bereichen, die die Teams der Person freigeben. Die Bereiche selbst liegen in admin/.
import { S, h, fill, icon, can, lowStock } from './core.js';
import { tabArtikel } from './admin/artikel.js';
import { tabEntnommen } from './admin/entnommen.js';
import { tabMeldungen } from './admin/meldungen.js';
import { tabNutzer } from './admin/personen.js';
import { tabLager } from './admin/raeume.js';

export { viewAssign } from './admin/entnommen.js';

const AREAS = {
  meldungen: { label: 'Meldungen', icon: 'bell', view: tabMeldungen, count: () => S.reports.length + lowStock().length },
  entnommen: { label: 'Entnommen', icon: 'out', view: tabEntnommen },
  artikel: { label: 'Artikel', icon: 'box', view: tabArtikel },
  lager: { label: 'Räume', icon: 'rooms', view: tabLager },
  nutzer: { label: 'Personen und Teams', icon: 'users', view: tabNutzer },
};
const NARROW = matchMedia('(max-width: 900px)');

export function viewAdmin(main, rest) {
  // Breit: links die Bereiche, rechts der gewählte. Schmal: erst die Liste der Bereiche, ein Tipp führt hinein
  // und „Verwaltung“ oben wieder zurück.
  const allowed = Object.keys(AREAS).filter(can);
  const chosen = allowed.includes(rest) ? rest : null;
  const narrow = NARROW.matches;
  const active = chosen ?? (narrow ? null : allowed[0]);
  const list = h('div', { class: 'list' });
  const drawSide = () => fill(list, allowed.map((key) => {
    const area = AREAS[key];
    const count = area.count?.() || 0;
    return h('a', { class: 'row row-link', href: `#verwaltung/${key}`, 'aria-current': key === active ? 'page' : null },
      icon(area.icon, 20), h('div', { class: 'row-main' }, area.label),
      count ? h('span', { class: 'badge', 'aria-label': `${count} offen` }, String(count)) : null,
      h('span', { class: 'row-go', 'aria-hidden': 'true' }, icon('forward', 16)));
  }));
  drawSide();
  const side = h('nav', { class: 'side', 'aria-label': 'Bereiche der Verwaltung' }, h('h1', {}, 'Verwaltung'), list);
  const body = h('div', {});
  const again = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  NARROW.addEventListener('change', again);
  document.addEventListener('lager:state', drawSide);
  main.append(h('div', { class: 'admin' }, narrow && active ? null : side,
    active ? h('div', { class: 'admin-main' },
      narrow ? h('a', { class: 'back', href: '#verwaltung' }, icon('back', 18), 'Verwaltung') : null,
      h('h1', {}, AREAS[active].label), body) : null));
  const cleanup = active ? AREAS[active].view(body) : null;
  return () => { NARROW.removeEventListener('change', again); document.removeEventListener('lager:state', drawSide); cleanup?.(); };
}
