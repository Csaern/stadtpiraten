// Startseite: was ich gerade habe, die Merkliste in Kurzform und der Weg ins Lager.
// Für Teams mit dem Bereich „Meldungen“ zusätzlich offene Schadensmeldungen und Mindestbestände.
import { S, h, fill, byId, can, myHoldings, lowStock, locTag } from './core.js';

const SHORT = 5; // so viele Einträge der Merkliste zeigt die Startseite

export function viewStart(main) {
  const section = (title, link, ...content) => h('section', { class: 'start-section' },
    h('div', { class: 'bar' }, h('h2', { class: 'grow' }, title), link), content);
  const empty = (text) => h('p', { class: 'muted' }, text, ' ', h('a', { class: 'link', href: '#bestand' }, 'Zum Bestand'));
  const row = (item, amount) => h('div', { class: 'row' },
    h('div', { class: 'row-main' },
      h('div', { class: 'title' }, item.name),
      h('div', { class: 'row-meta' }, h('span', {}, amount), locTag(item))));

  const holdings = myHoldings().map((holding) => ({ holding, item: byId(S.items, holding.item_id) })).filter((entry) => entry.item);
  const wishes = S.wishlist.map((wish) => ({ wish, item: byId(S.items, wish.item_id) })).filter((entry) => entry.item);
  const more = wishes.length - SHORT;

  // fill() statt append(), damit leere Abschnitte (null) nicht als Text erscheinen
  fill(main,
    h('h1', {}, 'Start'),
    h('a', { class: 'btn block', href: '#raussuchen' }, 'Gegenstände raussuchen'),
    section('Bei mir', holdings.length ? h('a', { class: 'link', href: '#meine' }, 'Zurückgeben') : null,
      holdings.length
        ? h('div', { class: 'list' }, holdings.map(({ holding, item }) => row(item, `${holding.quantity} ${item.unit}`)))
        : empty('Du hast zurzeit nichts entnommen.')),
    section('Merkliste', wishes.length ? h('a', { class: 'link', href: '#merkliste' }, 'Öffnen') : null,
      wishes.length
        ? [h('div', { class: 'list' }, wishes.slice(0, SHORT).map(({ wish, item }) => row(item, `${wish.quantity} ${item.unit}`))),
          more > 0 ? h('p', { class: 'muted small start-more' }, `und ${more} ${more === 1 ? 'weiterer Artikel' : 'weitere Artikel'}`) : null]
        : empty('Deine Merkliste ist leer.')),
    can('meldungen') ? section('Verwaltung', h('a', { class: 'link', href: '#verwaltung/meldungen' }, 'Meldungen öffnen'),
      h('div', { class: 'list' },
        count(S.reports.length, 'offene Schadensmeldung', 'offene Schadensmeldungen', 'Keine offenen Schadensmeldungen'),
        count(lowStock().length, 'Artikel unter Mindestbestand', 'Artikel unter Mindestbestand', 'Kein Artikel unter Mindestbestand'))) : null);
}

// Eine Zeile mit Zahl; ohne Treffer ein ruhiger Satz statt einer Null
function count(number, one, many, none) {
  return h('div', { class: 'row' }, h('div', { class: 'row-main' },
    number ? h('div', {}, h('strong', { class: 'start-count' }, String(number)), ' ', number === 1 ? one : many) : h('div', { class: 'muted' }, none)));
}
