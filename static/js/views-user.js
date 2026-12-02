// Ansichten für alle Nutzer: Bestand, Merkliste und "Bei mir" (Rückgabe).
import { roomStage } from './stage.js';
import { S, api, reload, attempt, h, fill, toast, byId, boxTitle, categoryName, roomName, canBorrow, roomAllowed, availableOf, holdersOf, wishOf, myHoldings, statusText, locTag, thumb, icon, stepper, openDialog, openReportDialog } from './core.js';

const typeTag = (item) => [item.kind === 'consumable' ? h('span', { class: 'tag' }, 'Verbrauch') : null, item.assign_only ? h('span', { class: 'tag' }, 'Nur Zuweisung') : null];

async function setWish(item, quantity, after) {
  if (await attempt(() => api(`/api/wishlist/${item.id}`, { method: 'PUT', body: { quantity } }))) { await reload(); after(); }
}

function openItemDialog(item, after) {
  const holders = holdersOf(item);
  const dialog = openDialog({
    title: item.name,
    body: [
      item.photo ? h('img', { class: 'photo-large', src: `/uploads/${item.photo}`, alt: item.name }) : null,
      item.description ? h('p', {}, item.description) : null,
      h('div', { class: 'row-meta' }, locTag(item), h('span', {}, statusText(item))),
      item.sku || item.category_id ? h('p', { class: 'muted small', style: 'margin-top:1rem' }, [categoryName(item), item.sku && `Artikelnummer ${item.sku}`].filter(Boolean).join(' · ')) : null,
      holders.length ? h('p', { class: 'small', style: 'margin-top:1rem' }, 'Aktuell bei: ' + holders.map((entry) => `${entry.user_name} (${entry.quantity})`).join(', ')) : null,
    ],
    actions: [h('button', { class: 'btn ghost', type: 'button', onclick: () => { dialog.close(); openReportDialog(item, after); } }, 'Defekt melden')],
  });
}

function wishControl(item, redraw) {
  const wish = wishOf(item);
  const available = availableOf(item);
  // Vormerken geht höchstens bis zur verfügbaren Menge; eine ältere höhere Menge lässt sich nur verringern
  return wish
    ? stepper({ value: wish.quantity, min: 0, max: Math.max(available, wish.quantity), label: `Menge ${item.name}`, onChange: (quantity) => setWish(item, quantity, redraw) })
    : h('button', { class: 'btn ghost compact', type: 'button', disabled: available < 1, onclick: () => setWish(item, 1, redraw) }, 'Merken');
}

function itemRow(item, redraw) {
  return h('div', { class: 'row' }, thumb(item),
    h('div', { class: 'row-main' },
      h('button', { class: 'title', type: 'button', onclick: () => openItemDialog(item, redraw) }, item.name, typeTag(item)),
      h('div', { class: 'row-meta' }, locTag(item), h('span', {}, statusText(item)))),
    h('div', { class: 'row-side' }, wishControl(item, redraw)));
}

function itemCard(item, redraw) {
  const open = () => openItemDialog(item, redraw);
  return h('article', { class: 'card' },
    h('button', { class: 'card-photo', type: 'button', tabIndex: -1, 'aria-hidden': 'true', onclick: open },
      item.photo ? h('img', { src: `/uploads/${item.photo}`, alt: '', loading: 'lazy' }) : icon('box', 32)),
    h('div', { class: 'card-body' },
      h('button', { class: 'title', type: 'button', onclick: open }, item.name, typeTag(item)),
      item.description ? h('p', { class: 'card-text' }, item.description) : null,
      h('div', { class: 'row-meta' }, h('span', {}, statusText(item)), S.rooms.length > 1 ? h('span', {}, roomName(item.room_id)) : null)),
    h('div', { class: 'card-foot' }, wishControl(item, redraw)));
}

// Gewählter Raum im Bestand (null = alle Räume), bleibt beim Wechsel zwischen Liste und Katalog erhalten
let bestandRoom = null;
const inBestandRoom = (item) => canBorrow(item) && (bestandRoom == null || item.room_id === bestandRoom);

// Bestand als Liste mit Suche oder als Katalog nach Kategorien, umschaltbar über #bestand/katalog
export function viewBestand(main, rest) {
  const mode = rest === 'katalog' ? 'katalog' : 'liste';
  if (bestandRoom != null && !byId(S.rooms, bestandRoom)) bestandRoom = null;
  const modeLink = (value, label) => h('button', { type: 'button', 'aria-pressed': String(mode === value), onclick: () => { location.hash = value === 'katalog' ? '#bestand/katalog' : '#bestand'; } }, label);
  const content = h('div', {});
  const show = () => { fill(content); mode === 'katalog' ? drawKatalog(content) : drawListe(content); };
  const rooms = S.rooms.filter((room) => roomAllowed(room.id));
  if (bestandRoom != null && !rooms.some((room) => room.id === bestandRoom)) bestandRoom = null;
  const roomSelect = rooms.length > 1
    ? h('select', { class: 'compact', 'aria-label': 'Raum', value: bestandRoom == null ? '' : String(bestandRoom), onchange: (event) => { bestandRoom = event.target.value ? Number(event.target.value) : null; show(); } },
      h('option', { value: '' }, 'Alle Räume'), rooms.map((room) => h('option', { value: String(room.id) }, room.name)))
    : null;
  main.append(h('div', { class: 'bar' },
    h('h1', { class: 'grow', style: 'margin:0' }, 'Bestand'),
    roomSelect,
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Darstellung' }, modeLink('liste', 'Liste'), modeLink('katalog', 'Katalog'))), content);
  show();
}

// Filter im Bestand, gelten für Liste und Katalog und bleiben beim Wechsel erhalten.
// category: null = alle, 0 = ohne Kategorie, sonst category_id
const filters = { category: null, available: false, consumable: false };
const filtersActive = () => filters.category != null || filters.available || filters.consumable;
const categoryOf = (item) => (byId(S.categories, item.category_id) ? item.category_id : 0);
const matchesFilters = (item) => inBestandRoom(item)
  && (filters.category == null || categoryOf(item) === filters.category)
  && (!filters.available || availableOf(item) > 0)
  && (!filters.consumable || item.kind === 'consumable');

// Kategorien als antippbare Filter (eine zur Zeit), darunter die beiden Schalter. Zur Wahl stehen
// nur Kategorien, die im gewählten Raum Artikel haben.
function filterBar(draw) {
  const categories = h('div', { class: 'chips', role: 'group', 'aria-label': 'Kategorie' });
  const toggles = h('div', { class: 'chips toggles', role: 'group', 'aria-label': 'Weitere Filter' });
  const chip = (pressed, label, onclick) => h('button', { type: 'button', 'aria-pressed': String(pressed), onclick: () => { onclick(); draw(); } }, label);
  const sync = () => {
    const items = S.items.filter(inBestandRoom);
    const used = [...S.categories.filter((category) => items.some((item) => item.category_id === category.id)),
      ...(items.some((item) => categoryOf(item) === 0) ? [{ id: 0, name: 'Ohne Kategorie' }] : [])];
    if (filters.category != null && !used.some((category) => category.id === filters.category)) filters.category = null;
    fill(categories, chip(filters.category == null, 'Alle', () => { filters.category = null; }),
      used.map((category) => chip(filters.category === category.id, category.name, () => { filters.category = category.id; })));
    fill(toggles,
      chip(filters.available, 'Nur verfügbar', () => { filters.available = !filters.available; }),
      chip(filters.consumable, 'Nur Verbrauchsmaterial', () => { filters.consumable = !filters.consumable; }));
    // Auf dem Smartphone ist die Reihe seitlich schiebbar: die gewählte Kategorie ins Bild holen
    const pressed = categories.querySelector('[aria-pressed="true"]');
    if (pressed && (pressed.offsetLeft < categories.scrollLeft || pressed.offsetLeft + pressed.offsetWidth > categories.scrollLeft + categories.clientWidth)) {
      categories.scrollLeft = pressed.offsetLeft - 16;
    }
  };
  return { elements: [categories, toggles], sync };
}

// Hinweis, wenn nichts passt, mit dem Weg zurück zu allen Artikeln
function emptyNote(text, draw, clearSearch) {
  const reset = () => { filters.category = null; filters.available = false; filters.consumable = false; clearSearch?.(); draw(); };
  return h('div', { class: 'empty' }, h('p', {}, text),
    filtersActive() || clearSearch ? h('button', { class: 'btn ghost compact', type: 'button', onclick: reset }, 'Filter zurücksetzen') : null);
}

function drawListe(main) {
  let query = '';
  const search = h('input', { class: 'grow', type: 'search', placeholder: 'Artikel suchen', 'aria-label': 'Artikel suchen', oninput: () => { query = search.value.trim().toLowerCase(); draw(); } });
  const bar = filterBar(() => draw());
  const list = h('div', { class: 'list' });
  const draw = () => {
    bar.sync();
    // Suche und Filter wirken zusammen
    const items = S.items.filter((item) => matchesFilters(item) && (!query || `${item.name} ${item.sku} ${item.description} ${categoryName(item)} ${roomName(item.room_id)}`.toLowerCase().includes(query)));
    fill(list, items.map((item) => itemRow(item, draw)),
      items.length ? null : emptyNote(query ? 'Kein Artikel passt zur Suche und zu den Filtern.' : 'Kein Artikel passt zu den Filtern.', draw, query ? () => { search.value = ''; query = ''; } : null));
  };
  main.append(h('div', { class: 'bar' }, search), ...bar.elements, list);
  draw();
}

function drawKatalog(main) {
  const bar = filterBar(() => draw());
  const body = h('div', {});
  const draw = () => {
    bar.sync();
    const items = S.items.filter(matchesFilters);
    const groups = [
      ...S.categories.map((category) => ({ id: category.id, name: category.name, items: items.filter((item) => item.category_id === category.id) })),
      { id: 0, name: 'Ohne Kategorie', items: items.filter((item) => categoryOf(item) === 0) },
    ].filter((group) => group.items.length);
    fill(body, groups.length
      ? groups.map((group) => h('section', { class: 'catalog-group' },
        h('h2', {}, group.name, h('span', { class: 'muted' }, ` ${group.items.length}`)),
        h('div', { class: 'cards' }, group.items.map((item) => itemCard(item, draw)))))
      : filtersActive() ? emptyNote('Kein Artikel passt zu den Filtern.', draw)
        : h('p', { class: 'empty' }, bestandRoom == null ? 'Im Bestand gibt es noch keine Artikel.' : 'In diesem Raum gibt es noch keine Artikel.'));
  };
  main.append(...bar.elements, body);
  draw();
}

export function viewMerkliste(main) {
  const body = h('div', {});
  const draw = () => {
    const entries = S.wishlist.map((wish) => ({ wish, item: byId(S.items, wish.item_id) })).filter((entry) => entry.item);
    if (!entries.length) {
      return fill(body, h('p', { class: 'empty' }, 'Die Merkliste ist leer. Wähle im Bestand aus, was du brauchst.'), h('a', { class: 'btn ghost', href: '#bestand' }, 'Zum Bestand'));
    }
    fill(body,
      h('p', { class: 'muted' }, 'Die Merkliste reserviert nichts. Entnommen wird erst im Lager.'),
      h('div', { class: 'list' }, entries.map(({ wish, item }) => {
        const available = availableOf(item);
        return h('div', { class: 'row' }, thumb(item),
          h('div', { class: 'row-main' },
            h('div', { class: 'title' }, item.name, typeTag(item)),
            h('div', { class: 'row-meta' }, locTag(item),
              !canBorrow(item) ? h('span', { class: 'alert' }, 'Keine Freigabe für dein Team')
                : wish.quantity > available ? h('span', { class: 'alert' }, available ? `Nur noch ${available} verfügbar` : 'Zurzeit nicht verfügbar') : null)),
          h('div', { class: 'row-side' }, stepper({ value: wish.quantity, min: 0, max: Math.max(available, wish.quantity), label: `Menge ${item.name}`, onChange: (quantity) => setWish(item, quantity, draw) })));
      })),
      h('div', { class: 'sticky-action' }, h('a', { class: 'btn block', href: '#raussuchen' }, 'Im Lager raussuchen')));
  };
  main.append(h('h1', {}, 'Merkliste'), body);
  draw();
}

// "Bei mir" in zwei Schritten: erst auswählen, was zurück ins Lager kommt, dann in der
// Raumansicht pro Kiste abhaken, dass es zurückgelegt wurde. Gebucht wird über die Abschlussliste.
export function viewMeine(main) {
  const selected = new Set();
  const placed = new Map(); // item_id -> zurückgelegte Menge, nur in dieser Ansicht
  let returning = false;
  const body = h('div', {});
  let view = null;
  const entries = () => myHoldings().map((holding) => ({ holding, item: byId(S.items, holding.item_id) })).filter((entry) => entry.item);
  const toggle = (item) => { selected.has(item.id) ? selected.delete(item.id) : selected.add(item.id); draw(); };
  const amount = (holding, item) => `${holding.quantity} ${item.unit}` + (item.kind === 'consumable' ? ' entnommen' : '');
  const closeView = () => { view?.dispose(); view = null; };
  const setReturning = (state) => { returning = state; if (!state) { placed.clear(); closeView(); } window.scrollTo(0, 0); draw(); };

  // Kiste in der Raumansicht angetippt: Menge anpassen und mit dem Haken als zurückgelegt bestätigen
  function openBox(boxId) {
    const here = entries().filter(({ item }) => selected.has(item.id) && (item.box_id ?? null) === boxId);
    const row = ({ holding, item }) => {
      const control = stepper({ value: placed.get(item.id) ?? holding.quantity, min: 0, max: holding.quantity, label: `Menge ${item.name}` });
      const check = h('button', { class: 'check', type: 'button', 'aria-label': `${item.name} zurückgelegt` }, icon('check', 20));
      const sync = () => { check.setAttribute('aria-pressed', String(placed.has(item.id))); control.lock(placed.has(item.id)); };
      check.onclick = () => {
        if (placed.has(item.id)) placed.delete(item.id);
        else if (control.get() < 1) return toast('Wähle mit + eine Menge.');
        else placed.set(item.id, control.get());
        sync();
        draw();
      };
      sync();
      return h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'title' }, item.name, typeTag(item)),
          h('div', { class: 'row-meta' }, h('span', {}, amount(holding, item)))),
        h('div', { class: 'row-side' }, control, check));
    };
    const hasConsumable = here.some(({ item }) => item.kind === 'consumable');
    const dialog = openDialog({
      title: boxId ? boxTitle(boxId) : 'Ohne Kiste',
      body: here.length
        ? [hasConsumable ? h('p', { class: 'muted' }, 'Bei Verbrauchsmaterial gibst du an, wie viel zurück in die Kiste kommt. Der Rest gilt als verbraucht.') : null,
          h('div', { class: 'list' }, here.map(row))]
        : h('p', { class: 'muted' }, 'Von den ausgewählten Gegenständen gehört nichts in diese Kiste.'),
      actions: [h('button', { class: 'btn', type: 'button', onclick: () => dialog.close() }, 'Fertig')],
    });
  }

  function drawSelect(all) {
    const chosen = all.filter((entry) => selected.has(entry.item.id));
    fill(body,
      h('p', { class: 'muted' }, 'Hake an, was du zurück ins Lager bringst.'),
      h('div', { class: 'list' }, all.map(({ holding, item }) => h('div', { class: 'row' },
        h('button', { class: 'check', type: 'button', 'aria-pressed': String(selected.has(item.id)), 'aria-label': `${item.name} zurückgeben`, onclick: () => toggle(item) }, icon('check', 20)),
        h('div', { class: 'row-main' },
          h('div', { class: 'title' }, item.name, typeTag(item)),
          h('div', { class: 'row-meta' }, h('span', {}, amount(holding, item)), h('span', {}, 'gehört in'), locTag(item),
            h('button', { class: 'link', type: 'button', onclick: () => openReportDialog(item, draw) }, 'Defekt melden')))))),
      chosen.length ? h('div', { class: 'sticky-action' }, h('button', { class: 'btn block', type: 'button', onclick: () => setReturning(true) }, `Rückgabe prüfen (${chosen.length})`)) : null);
  }

  function drawReturn(all) {
    const chosen = all.filter((entry) => selected.has(entry.item.id));
    const open = chosen.filter(({ item }) => !placed.has(item.id));
    const done = chosen.filter(({ item }) => placed.has(item.id));
    // Raumansicht nur, solange noch etwas zurückzulegen ist
    if (open.length) {
      view ??= roomStage({ onBoxClick: openBox });
      view.setMarks(new Set(open.map(({ item }) => item.box_id).filter(Boolean)));
    } else closeView();
    fill(body,
      open.length
        ? [h('div', { class: 'bar' }, h('p', { class: 'muted grow', style: 'margin:0' }, `${done.length} von ${chosen.length} zurückgelegt. Tippe auf eine grüne Kiste.`), view.switcher), view.stage]
        : h('p', { class: 'muted' }, 'Alles zurückgelegt. Schließe die Rückgabe ab.'),
      open.length ? [h('h3', {}, 'Noch zurücklegen'), h('div', { class: 'list' }, open.map(({ holding, item }) => h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('button', { class: 'title', type: 'button', onclick: () => openBox(item.box_id ?? null) }, item.name, typeTag(item)),
          h('div', { class: 'row-meta' }, h('span', {}, amount(holding, item)), h('span', {}, 'gehört in'), locTag(item))))))] : null,
      done.length ? [h('h3', {}, 'Zurückgelegt'), h('div', { class: 'list' }, done.map(({ item }) => h('div', { class: 'row' },
        h('div', { class: 'row-main' }, h('button', { class: 'title', type: 'button', onclick: () => openBox(item.box_id ?? null) }, item.name, typeTag(item)), h('div', { class: 'row-meta' }, locTag(item))),
        h('div', { class: 'row-side' }, h('strong', {}, `${placed.get(item.id)} ${item.unit}`)))))] : null,
      h('div', { class: 'sticky-action' },
        done.length ? h('button', { class: 'btn block', type: 'button', onclick: () => openReturnDialog(done.map((entry) => ({ ...entry, quantity: placed.get(entry.item.id) })), () => { selected.clear(); setReturning(false); }) }, `Rückgabe abschließen (${done.length})`) : null,
        h('button', { class: 'btn ghost block', type: 'button', onclick: () => setReturning(false) }, 'Zurück zur Auswahl')));
  }

  const draw = () => {
    const all = entries();
    for (const id of [...selected]) if (!all.some((entry) => entry.item.id === id)) { selected.delete(id); placed.delete(id); }
    if (!all.length) {
      returning = false; closeView();
      return fill(body, h('p', { class: 'empty' }, 'Du hast zurzeit nichts entnommen.'));
    }
    if (returning && !selected.size) { returning = false; placed.clear(); closeView(); }
    returning ? drawReturn(all) : drawSelect(all);
  };
  main.append(h('h1', {}, 'Bei mir'), body);
  draw();
  return closeView;
}

// Rückgabe: Liste mit korrigierbaren Mengen, erst die Bestätigung bucht
function openReturnDialog(entries, after) {
  const lines = entries.map(({ holding, item, quantity }) => ({ holding, item, control: stepper({ value: quantity ?? holding.quantity, min: 0, max: holding.quantity, label: `Menge ${item.name}` }) }));
  const hasConsumable = entries.some(({ item }) => item.kind === 'consumable');
  const dialog = openDialog({
    title: 'Rückgabe bestätigen',
    body: [
      hasConsumable ? h('p', { class: 'muted' }, 'Bei Verbrauchsmaterial gibst du an, wie viel zurück in die Kiste kommt. Der Rest gilt als verbraucht.') : null,
      h('div', { class: 'list' }, lines.map(({ holding, item, control }) => h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'title' }, item.name, typeTag(item)),
          h('div', { class: 'row-meta' }, item.kind === 'consumable' ? h('span', {}, `${holding.quantity} entnommen,`) : null, h('span', {}, 'zurück in'), locTag(item))),
        h('div', { class: 'row-side' }, control)))),
    ],
    actions: [h('button', { class: 'btn', type: 'button', onclick: async () => {
      const items = lines.map(({ item, control }) => ({ item_id: item.id, quantity: control.get() }));
      if (!(await attempt(() => api('/api/return', { method: 'POST', body: { items } })))) return;
      dialog.close();
      toast('Rückgabe gebucht');
      await reload();
      after();
    } }, 'Rückgabe bestätigen')],
  });
}
