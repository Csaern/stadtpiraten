// Startseite: der Weg ins Lager, dazu eingeklappt „Bei mir“, die Merkliste in Kurzform und die Verwaltung
// als Wegweiser in ihre Bereiche. Mit dem Bereich „Entnommen“ führt ein Knopf direkt zum Zuweisen.
import { S, h, fill, icon, byId, can, canManage, myHoldings, lowStock, locTag } from './core.js';

const SHORT = 5; // so viele Einträge der Merkliste zeigt die Startseite
const open = new Set(); // aufgeklappte Abschnitte, bleiben bis zum Neuladen der Seite so

export function viewStart(main) {
  // Eingeklappter Abschnitt mit der Zahl der Einträge in Klammern
  const section = (key, title, number, ...content) => {
    const details = h('details', { class: 'fold start-fold', open: open.has(key) },
      h('summary', {}, h('span', {}, title), number == null ? null : h('span', { class: 'muted' }, `(${number})`)), content);
    details.addEventListener('toggle', () => (details.open ? open.add(key) : open.delete(key)));
    return details;
  };
  const foot = (...content) => h('div', { class: 'fold-foot' }, content);
  const empty = (text) => foot(h('span', { class: 'muted' }, text), ' ', h('a', { class: 'link', href: '#bestand' }, 'Zum Bestand'));
  const row = (item, amount) => h('div', { class: 'row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'title' }, item.name),
      h('div', { class: 'row-meta' }, h('span', {}, amount), locTag(item))));
  // Zeile, die in einen Bereich der Verwaltung führt
  const way = (area, title, text, urgent = false) => (can(area) ? h('a', { class: 'row row-link', href: `#verwaltung/${area}` },
    h('div', { class: 'row-main' }, h('div', { class: 'title' }, title), h('div', { class: 'row-meta' }, h('span', { class: urgent ? 'alert' : null }, text))),
    h('span', { class: 'row-go', 'aria-hidden': 'true' }, icon('forward', 16))) : null);
  const plural = (number, one, many) => `${number} ${number === 1 ? one : many}`;

  const draw = () => {
    const holdings = myHoldings().map((holding) => ({ holding, item: byId(S.items, holding.item_id) })).filter((entry) => entry.item);
    const wishes = S.wishlist.map((wish) => ({ wish, item: byId(S.items, wish.item_id) })).filter((entry) => entry.item);
    const more = wishes.length - SHORT;
    const pending = S.reports.length + lowStock().length; // offene Schadensmeldungen und unterschrittene Mindestbestände
    const taken = S.holdings.length;

    // fill() statt append(), damit leere Abschnitte (null) nicht als Text erscheinen
    fill(main,
      h('h1', {}, 'Start'),
      h('div', { class: 'start-actions' },
        h('a', { class: 'btn block', href: '#raussuchen' }, 'Artikel entnehmen'),
        can('entnommen') ? h('a', { class: 'btn ghost block', href: '#zuweisen' }, 'Artikel zuweisen') : null),
      section('meine', 'Bei mir', holdings.length,
        holdings.length
          ? [h('div', { class: 'list' }, holdings.map(({ holding, item }) => row(item, `${holding.quantity} ${item.unit}`))),
            foot(h('a', { class: 'link', href: '#meine' }, 'Zurückgeben'))]
          : empty('Du hast zurzeit nichts entnommen.')),
      section('merkliste', 'Merkliste', wishes.length,
        wishes.length
          ? [h('div', { class: 'list' }, wishes.slice(0, SHORT).map(({ wish, item }) => row(item, `${wish.quantity} ${item.unit}`))),
            foot(more > 0 ? h('span', { class: 'muted' }, `und ${plural(more, 'weiterer Artikel', 'weitere Artikel')} · `) : null,
              h('a', { class: 'link', href: '#merkliste' }, 'Merkliste öffnen'))]
          : empty('Deine Merkliste ist leer.')),
      canManage() ? section('verwaltung', 'Verwaltung', can('meldungen') ? pending : null,
        h('div', { class: 'list' },
          way('meldungen', 'Meldungen', pending
            ? [S.reports.length ? plural(S.reports.length, 'offene Schadensmeldung', 'offene Schadensmeldungen') : null,
              lowStock().length ? `${lowStock().length} Artikel unter Mindestbestand` : null].filter(Boolean).join(', ')
            : 'Nichts offen', pending > 0),
          way('entnommen', 'Entnommen', taken ? `${plural(taken, 'Entnahme', 'Entnahmen')} · wer hat was, zurücknehmen` : 'Zurzeit ist nichts entnommen'),
          way('artikel', 'Artikel', `${S.items.length} Artikel · anlegen, bearbeiten, Kategorien`),
          way('lager', 'Räume', `${plural(S.rooms.length, 'Raum', 'Räume')} · Regale, Kisten und Wände`),
          way('nutzer', 'Personen und Teams', `${plural(S.users.length, 'Person', 'Personen')} · Teams und Rechte`))) : null);
  };
  draw();
}
