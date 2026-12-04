// Verwaltung: Meldungen, Entnommen, Artikel, Räume, Nutzer und Teams. Welche Reiter jemand sieht, bestimmen die Teams.
import { S, api, reload, attempt, h, fill, svg, icon, toast, byId, can, AREA_LABELS, boxLabel, boxTitle, boxRoomId, shelvesIn, levelsOf, categoryName, lentOf, availableOf, lowStock, locTag, stepper, picker, openDialog, field } from './core.js';
import { shelfFront } from './room2d.js';
import { bounds, placeProblem, snapMove, freeSpot } from './layout.js';
import { roomStage } from './stage.js';

const SHELF = { depth: 0.6, minWidth: 0.5, maxWidth: 8 }; // Tiefe wie in room3d.js, Länge je Regal
const WALL = { thickness: 0.12 }; // wie in room3d.js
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

// Raum, der in Lager-Editor und Artikelformular gerade gewählt ist
let adminRoomId = null;
function activeRoom() {
  if (!byId(S.rooms, adminRoomId)) adminRoomId = S.rooms[0]?.id ?? null;
  return byId(S.rooms, adminRoomId);
}
const roomOptions = () => S.rooms.map((room) => ({ value: room.id, label: room.name }));

// Aufklappbarer Abschnitt, merkt sich offen/zu über Neuzeichnen hinweg
function fold(key, openSet, forceOpen, summary, content) {
  const element = h('details', { class: 'fold', open: forceOpen || openSet.has(key) }, h('summary', {}, summary), content);
  element.addEventListener('toggle', () => { if (!forceOpen) element.open ? openSet.add(key) : openSet.delete(key); });
  return element;
}

const number = (input, fallback = 0) => (input.value === '' || Number.isNaN(Number(input.value)) ? fallback : Number(input.value));

function boxSelect(value, roomId) {
  return picker({ title: 'Kiste wählen', value: value ?? '', options: [{ value: '', label: 'Keine Kiste' },
    ...shelvesIn(roomId).flatMap((shelf) => S.boxes.filter((box) => box.shelf_id === shelf.id).map((box) => {
      const inside = S.items.filter((item) => item.box_id === box.id).length;
      return { value: box.id, label: boxLabel(box.id), group: `Regal ${shelf.name}`, meta: inside ? `${inside} Artikel` : 'leer' };
    }))] });
}

function categorySelect(value) {
  return picker({ title: 'Kategorie wählen', value: value ?? '', options: [{ value: '', label: 'Keine Kategorie' },
    ...S.categories.map((category) => ({ value: category.id, label: category.name }))] });
}

// ---------- Entnommen: wer hat was gerade ----------
// Wer hat was aus welchem Raum: nach Raum gruppiert, eingeklappt, filterbar nach Raum, Objekt und Person
function tabEntnommen(body) {
  const filter = { room: '', item: '', user: '' };
  const opened = new Set();
  const out = h('div', {});
  const roomFilter = picker({ compact: true, label: 'Raum', title: 'Raum wählen', onchange: () => { filter.room = roomFilter.value; draw(); }, options: [{ value: '', label: 'Alle Räume' }, ...roomOptions()] });
  const userFilter = picker({ compact: true, label: 'Person', title: 'Person wählen', onchange: () => { filter.user = userFilter.value; draw(); } });
  const itemFilter = h('input', { class: 'grow', type: 'search', placeholder: 'Artikel suchen', 'aria-label': 'Artikel suchen', oninput: (event) => { filter.item = event.target.value.trim().toLowerCase(); draw(); } });

  const draw = () => {
    // Personen mit Entnahmen; nach einer Zuweisung kann jemand dazukommen
    const people = [...new Map(S.holdings.map((entry) => [entry.user_id, entry.user_name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
    if (filter.user && !people.some(([id]) => String(id) === filter.user)) filter.user = '';
    userFilter.setOptions([{ value: '', label: 'Alle Personen' }, ...people.map(([id, name]) => ({ value: id, label: name }))]);
    userFilter.value = filter.user;
    const filtered = Boolean(filter.room || filter.item || filter.user);
    const lines = S.holdings.map((entry) => ({ entry, item: byId(S.items, entry.item_id) })).filter(({ entry, item }) => item
      && (!filter.room || item.room_id === Number(filter.room))
      && (!filter.user || entry.user_id === Number(filter.user))
      && (!filter.item || `${item.name} ${item.sku} ${categoryName(item)}`.toLowerCase().includes(filter.item)));
    const groups = S.rooms.map((room) => ({ room, lines: lines.filter(({ item }) => item.room_id === room.id) })).filter((group) => group.lines.length);
    fill(out, groups.length
      ? groups.map(({ room, lines: rows }) => fold(room.id, opened, filtered,
        [room.name, h('span', { class: 'muted' }, `${rows.length} ${rows.length === 1 ? 'Entnahme' : 'Entnahmen'}, ${new Set(rows.map(({ entry }) => entry.user_id)).size} ${new Set(rows.map(({ entry }) => entry.user_id)).size === 1 ? 'Person' : 'Personen'}`)],
        h('div', { class: 'table-wrap' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Artikel'), h('th', {}, 'Person'), h('th', { class: 'num' }, 'Menge'), h('th', {}, 'Kategorie'), h('th', {}, 'Kiste'), h('th', {}, ''))),
          h('tbody', {}, rows.map(({ entry, item }) => h('tr', {},
            h('td', {}, h('strong', {}, item.name), item.kind === 'consumable' ? h('span', { class: 'tag' }, 'Verbrauch') : null, item.assign_only ? h('span', { class: 'tag' }, 'Nur Zuweisung') : null),
            h('td', {}, entry.user_name),
            h('td', { class: 'num' }, `${entry.quantity} ${item.unit}`),
            h('td', {}, categoryName(item) || '–'),
            h('td', {}, boxLabel(item.box_id) ? h('span', { class: 'loc' }, boxLabel(item.box_id)) : '–'),
            h('td', {}, h('button', { class: 'link', type: 'button', onclick: () => openTakeBack(entry, item, draw) }, 'Zurücknehmen')))))))))
      : h('p', { class: 'muted' }, filtered ? 'Keine Entnahme passt zum Filter.' : 'Zurzeit hat niemand etwas entnommen.'));
  };
  body.append(h('div', { class: 'bar' }, roomFilter, itemFilter, userFilter,
    h('button', { class: 'btn compact', type: 'button', onclick: () => openAssign({ after: draw }) }, 'Artikel zuweisen')), out);
  draw();
}

// Zuweisen: die Verwaltung bucht einen Gegenstand auf eine Person, als hätte sie ihn selbst entnommen.
// Das Formular steht im Dialog (Verwaltung) und direkt auf der Seite „Zuweisen“.
function assignForm({ userId = null, itemId = null, done }) {
  const preset = byId(S.items, itemId);
  // Auswahl über picker(): eigenes Blatt mit großen Zeilen statt des kleinen Aufklappmenüs des Browsers
  const person = picker({ title: 'Person wählen', placeholder: 'Person wählen', value: userId, options: S.users.map((user) => ({ value: user.id, label: user.name })) });
  const room = picker({ title: 'Raum wählen', placeholder: 'Raum wählen', value: preset?.room_id ?? activeRoom()?.id, onChange: () => drawItems(),
    options: S.rooms.map((entry) => ({ value: entry.id, label: entry.name, meta: `${S.items.filter((one) => one.room_id === entry.id).length} Artikel` })) });
  const itemHost = h('div', {});
  const amountHost = h('div', {});
  let item = null;
  let amount = null;
  const drawAmount = () => {
    const chosen = byId(S.items, Number(item.value));
    const free = chosen ? availableOf(chosen) : 0;
    amount = stepper({ value: 1, min: 1, max: Math.max(1, free), label: 'Menge' });
    fill(amountHost, chosen ? field(`Menge (${free} ${chosen.unit} verfügbar)`, amount) : null);
  };
  const drawItems = (value = null) => {
    const items = S.items.filter((entry) => entry.room_id === Number(room.value));
    item = picker({ title: 'Artikel wählen', placeholder: items.length ? 'Artikel wählen' : 'In diesem Raum gibt es keine Artikel', value, onChange: drawAmount, search: items.length > 6,
      options: items.map((entry) => {
        const free = availableOf(entry);
        return { value: entry.id, label: entry.name, disabled: free < 1, meta: [boxLabel(entry.box_id), free ? `${free} ${entry.unit} verfügbar` : 'nicht verfügbar'].filter(Boolean).join(' · ') };
      }) });
    fill(itemHost, field('Gegenstand', item));
    drawAmount();
  };
  drawItems(preset?.id);

  const save = async () => {
    if (!person.value) return toast('Wähle zuerst eine Person.', true);
    if (!item.value) return toast('Wähle zuerst einen Gegenstand.', true);
    const chosen = byId(S.items, Number(item.value));
    const who = byId(S.users, Number(person.value));
    if (!(await attempt(() => api('/api/assign', { method: 'POST', body: { item_id: chosen.id, user_id: who.id, quantity: amount.get() } })))) return;
    toast(`${amount.get()} × „${chosen.name}“ an ${who.name} zugewiesen`);
    await reload();
    done?.();
  };
  return {
    body: [
      h('p', { class: 'muted small' }, 'Wird wie eine Entnahme gebucht. Die Person sieht den Artikel danach unter „Bei mir“ und kann ihn selbst zurückgeben, auch ohne Freigabe für den Raum.'),
      field('Person', person),
      h('div', { class: 'cols' }, field('Raum', room), itemHost),
      amountHost,
    ],
    save,
  };
}

function openAssign({ after, userId = null, itemId = null }) {
  const form = assignForm({ userId, itemId, done: () => { dialog.close(); after?.(); } });
  const dialog = openDialog({
    title: 'Artikel zuweisen',
    body: form.body,
    actions: [h('button', { class: 'btn', type: 'button', onclick: form.save }, 'Zuweisen')],
  });
}

// Eigene Seite „Zuweisen“ (Bereich „entnommen“): das Formular direkt, nach dem Buchen wieder leer
export function viewAssign(main) {
  const host = h('div', { class: 'panel' });
  const draw = () => {
    const form = assignForm({ done: draw });
    fill(host, form.body, h('button', { class: 'btn block', type: 'button', onclick: form.save }, 'Zuweisen'));
  };
  draw();
  main.append(h('h1', {}, 'Zuweisen'), host,
    h('p', { class: 'muted small', style: 'margin-top:1rem' }, 'Wer gerade was hat und Zurücknehmen: ', h('a', { class: 'link', href: '#verwaltung/entnommen' }, 'Entnommen öffnen')));
}

// Zurücknehmen: wie eine Rückgabe der Person. Bei Verbrauchsmaterial gilt der Rest als verbraucht.
function openTakeBack(entry, item, after) {
  const consumable = item.kind === 'consumable';
  const amount = stepper({ value: entry.quantity, min: consumable ? 0 : 1, max: entry.quantity, label: 'Menge' });
  const dialog = openDialog({
    title: `${item.name} zurücknehmen`,
    body: [
      h('p', {}, `${entry.user_name} hat ${entry.quantity} ${item.unit}. Zurück in `, locTag(item), '.'),
      consumable ? h('p', { class: 'muted small' }, 'Bei Verbrauchsmaterial gibst du an, wie viel zurück in den Vorrat kommt. Der Rest gilt als verbraucht.') : null,
      field(consumable ? 'Zurück in den Vorrat' : 'Menge', amount),
    ],
    actions: [h('button', { class: 'btn', type: 'button', onclick: async () => {
      if (!(await attempt(() => api('/api/assign/return', { method: 'POST', body: { item_id: item.id, user_id: entry.user_id, quantity: amount.get() } })))) return;
      dialog.close();
      toast('Rücknahme gebucht');
      await reload();
      after?.();
    } }, 'Zurücknehmen')],
  });
}

// ---------- Artikel ----------
// Ein eigenes Inventar pro Raum, jeweils eingeklappt. Bei einer Suche klappen die Räume mit Treffern auf.
function tabArtikel(body) {
  let query = '';
  const opened = new Set();
  const out = h('div', {});
  const draw = () => {
    const matches = (item) => !query || `${item.name} ${item.sku} ${categoryName(item)}`.toLowerCase().includes(query);
    const groups = S.rooms.map((room) => ({ room, all: S.items.filter((item) => item.room_id === room.id) }))
      .map((group) => ({ ...group, items: group.all.filter(matches) }))
      .filter((group) => !query || group.items.length);
    fill(out, groups.length ? groups.map(({ room, all, items }) => fold(room.id, opened, Boolean(query),
      [room.name, h('span', { class: 'muted' }, query ? `${items.length} von ${all.length} Artikeln` : `${all.length} Artikel`)],
      h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'Artikelnummer'), h('th', {}, 'Kategorie'), h('th', {}, 'Typ'), h('th', { class: 'num' }, 'Bestand'), h('th', { class: 'num' }, 'Mindestbestand'), h('th', {}, 'Kiste'), h('th', {}, ''))),
        h('tbody', {}, items.length ? items.map((item) => {
          const lent = lentOf(item);
          const low = item.kind === 'consumable' && item.quantity < item.min_stock;
          return h('tr', {},
            h('td', {}, h('strong', {}, item.name)),
            h('td', {}, item.sku || '–'),
            h('td', {}, categoryName(item) || '–'),
            h('td', {}, (item.kind === 'consumable' ? 'Verbrauch' : 'Normal') + (item.assign_only ? ', nur Zuweisung' : '')),
            h('td', { class: 'num' + (low ? ' alert' : '') }, `${item.quantity} ${item.unit}` + (lent ? ` (${lent} entnommen)` : '')),
            h('td', { class: 'num' }, item.kind === 'consumable' ? String(item.min_stock) : '–'),
            h('td', {}, item.box_id ? h('span', { class: 'loc' }, boxLabel(item.box_id)) : h('span', { class: 'alert' }, 'Keine Kiste')),
            h('td', { class: 'actions' }, h('button', { class: 'link', type: 'button', onclick: () => openItemForm(item, draw) }, 'Bearbeiten'),
              can('entnommen') && availableOf(item) > 0 ? h('button', { class: 'link', type: 'button', onclick: () => openAssign({ after: draw, itemId: item.id }) }, 'Zuweisen') : null));
        }) : h('tr', {}, h('td', { colSpan: 8, class: 'muted' }, 'In diesem Raum gibt es noch keine Artikel.'))),
        h('tfoot', {}, h('tr', {}, h('td', { colSpan: 8 }, h('button', { class: 'link', type: 'button', onclick: () => openItemForm(null, draw, room.id) }, `Artikel in „${room.name}“ anlegen`))))))))
      : h('p', { class: 'muted' }, 'Kein Artikel gefunden.'));
  };
  body.append(
    h('div', { class: 'bar' },
      h('input', { class: 'grow', type: 'search', placeholder: 'Artikel in allen Räumen suchen', 'aria-label': 'Artikel suchen', oninput: (event) => { query = event.target.value.trim().toLowerCase(); draw(); } }),
      h('button', { class: 'btn ghost compact', type: 'button', onclick: () => openCategories(draw) }, 'Kategorien'),
      h('button', { class: 'btn ghost compact', type: 'button', onclick: () => openImport(draw) }, 'CSV importieren'),
      h('button', { class: 'btn compact', type: 'button', onclick: () => openItemForm(null, draw) }, 'Artikel anlegen')),
    out);
  draw();
}

function openItemForm(item, after, roomId = item?.room_id ?? activeRoom()?.id) {
  const name = h('input', { type: 'text', value: item?.name ?? '', required: true, maxLength: 120 });
  const description = h('textarea', { value: item?.description ?? '', maxLength: 1000 });
  const sku = h('input', { type: 'text', value: item?.sku ?? '', maxLength: 60 });
  const unit = h('input', { type: 'text', value: item?.unit ?? 'Stück', maxLength: 30 });
  const kind = picker({ title: 'Typ wählen', value: item?.kind ?? 'normal', options: [{ value: 'normal', label: 'Leihartikel', meta: 'wird zurückgegeben' }, { value: 'consumable', label: 'Verbrauchsmaterial', meta: 'wird aufgebraucht' }] });
  const quantity = h('input', { type: 'number', min: 0, step: 1, value: item?.quantity ?? 1 });
  const minStock = h('input', { type: 'number', min: 0, step: 1, value: item?.min_stock ?? 0 });
  const minField = field('Mindestbestand (Warnung, wenn unterschritten)', minStock);
  const assignOnly = h('input', { type: 'checkbox', checked: Boolean(item?.assign_only) });
  // Die Kistenauswahl zeigt nur Kisten des gewählten Raums
  const room = picker({ title: 'Raum wählen', value: roomId, options: roomOptions() });
  const boxHost = h('div', {});
  let box = null;
  // Raumansicht unten: zeigt den gewählten Raum, die gewählte Kiste ist markiert, Antippen wählt eine Kiste
  const view = roomStage({ roomId: Number(room.value), fixedRoom: true, onBoxClick: (boxId) => { box.value = String(boxId); syncMark(); } });
  const syncMark = () => view.setMarks(new Set(box.value ? [Number(box.value)] : []));
  const drawBoxes = (value) => {
    box = boxSelect(value, Number(room.value));
    box.onchange = syncMark;
    fill(boxHost, field('Kiste', box));
    syncMark();
  };
  room.onchange = () => { view.setRoom(Number(room.value)); drawBoxes(null); };
  drawBoxes(item?.box_id);
  const category = categorySelect(item?.category_id);
  const photo = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' });
  const syncKind = () => { minField.hidden = kind.value !== 'consumable'; };
  kind.onchange = syncKind;
  syncKind();

  const save = async () => {
    if (!name.value.trim()) return toast('Der Artikel braucht einen Namen.', true);
    const ok = await attempt(async () => {
      const payload = { name: name.value, description: description.value, sku: sku.value, unit: unit.value, kind: kind.value,
        quantity: number(quantity), min_stock: number(minStock), assign_only: assignOnly.checked, box_id: box.value ? Number(box.value) : null, room_id: Number(room.value),
        category_id: category.value ? Number(category.value) : null };
      const result = await api(item ? `/api/items/${item.id}` : '/api/items', { method: item ? 'PUT' : 'POST', body: payload });
      const file = photo.files[0];
      if (file) await api(`/api/items/${result.id}/photo`, { method: 'PUT', raw: file, type: file.type });
    });
    await reload();
    after();
    if (ok) { dialog.close(); toast(item ? 'Artikel gespeichert' : 'Artikel angelegt'); }
  };
  const remove = async () => {
    if (!confirm(`„${item.name}“ endgültig aus dem Bestand löschen?`)) return;
    if (!(await attempt(() => api(`/api/items/${item.id}`, { method: 'DELETE' })))) return;
    dialog.close();
    toast('Artikel gelöscht');
    await reload();
    after();
  };
  const dialog = openDialog({
    title: item ? 'Artikel bearbeiten' : 'Artikel anlegen',
    wide: true,
    body: [
      field('Name', name), field('Beschreibung', description),
      h('div', { class: 'cols' }, field('Artikelnummer', sku), field('Einheit', unit)),
      h('div', { class: 'cols' }, field('Kategorie', category), field('Typ', kind)),
      h('div', { class: 'cols' }, field(item?.kind === 'normal' && lentOf(item) ? `Gesamtbestand (${lentOf(item)} entnommen)` : item?.kind === 'consumable' ? 'Vorrat im Lager' : 'Bestand', quantity), minField),
      h('label', { class: 'check-line' }, assignOnly, h('span', {}, 'Nur zuweisen')),
      h('div', { class: 'cols' }, field('Raum', room), boxHost),
      field(item?.photo ? 'Foto ersetzen' : 'Foto', photo),
      h('div', { class: 'bar', style: 'margin:0.5rem 0 0.75rem' }, h('p', { class: 'muted small grow', style: 'margin:0' }, 'Kiste im Raum antippen, um sie zuzuordnen.'), view.switcher),
      view.stage,
    ],
    onClose: () => view.dispose(),
    actions: [
      item ? h('button', { class: 'btn danger', type: 'button', onclick: remove }, 'Löschen') : null,
      h('button', { class: 'btn', type: 'button', onclick: save }, 'Speichern'),
    ],
  });
}

// Kategorien anlegen, umbenennen und löschen. Artikel einer gelöschten Kategorie bleiben ohne Kategorie erhalten.
function openCategories(after) {
  const list = h('div', {});
  const name = h('input', { type: 'text', maxLength: 60, placeholder: 'Neue Kategorie' });
  const refresh = async () => { await reload(); after(); draw(); };
  const add = async () => {
    if (!name.value.trim()) return toast('Gib einen Namen ein.', true);
    if (!(await attempt(() => api('/api/categories', { method: 'POST', body: { name: name.value } })))) return;
    name.value = '';
    await refresh();
  };
  const draw = () => fill(list, S.categories.length
    ? h('div', { class: 'list' }, S.categories.map((category) => {
      const input = h('input', { type: 'text', value: category.name, maxLength: 60, 'aria-label': `Name der Kategorie ${category.name}` });
      const count = S.items.filter((item) => item.category_id === category.id).length;
      const rename = async () => {
        if (!input.value.trim() || input.value.trim() === category.name) return;
        if (await attempt(() => api(`/api/categories/${category.id}`, { method: 'PUT', body: { name: input.value } }))) { toast('Kategorie umbenannt'); await refresh(); }
      };
      const remove = async () => {
        if (!confirm(count ? `Kategorie „${category.name}“ löschen? ${count} Artikel stehen danach ohne Kategorie im Katalog.` : `Kategorie „${category.name}“ löschen?`)) return;
        if (await attempt(() => api(`/api/categories/${category.id}`, { method: 'DELETE' }))) await refresh();
      };
      input.onchange = rename;
      return h('div', { class: 'row' },
        h('div', { class: 'row-main' }, input, h('div', { class: 'row-meta' }, h('span', {}, count === 1 ? '1 Artikel' : `${count} Artikel`))),
        h('div', { class: 'row-side' }, h('button', { class: 'link', type: 'button', onclick: remove }, 'Löschen')));
    }))
    : h('p', { class: 'muted' }, 'Noch keine Kategorien angelegt.'));
  name.onkeydown = (event) => { if (event.key === 'Enter') add(); };
  draw();
  openDialog({
    title: 'Kategorien',
    body: [list, h('div', { class: 'bar', style: 'margin-top:1.5rem' }, h('div', { class: 'grow' }, name), h('button', { class: 'btn compact', type: 'button', onclick: add }, 'Anlegen'))],
  });
}

function openImport(after) {
  const file = h('input', { type: 'file', accept: '.csv,text/csv' });
  const result = h('div', {});
  const run = async () => {
    if (!file.files[0]) return toast('Wähle zuerst eine CSV-Datei.', true);
    await attempt(async () => {
      const data = await api('/api/items/import', { method: 'POST', raw: await file.files[0].text(), type: 'text/csv' });
      fill(result, h('p', {}, `${data.created} Artikel angelegt.`), data.errors.map((line) => h('p', { class: 'alert small' }, line)));
      await reload();
      after();
    });
  };
  openDialog({
    title: 'Artikel aus CSV importieren',
    wide: true,
    body: [
      h('p', {}, 'Die erste Zeile enthält die Spaltennamen. Pflicht ist nur „name“. Als Typ gilt „normal“ oder „verbrauch“, die Kiste wird als Regal-Reihe-Kiste angegeben. Unbekannte Kategorien werden angelegt. Der Raum ergibt sich aus der Kiste, sonst aus der Spalte „raum“.'),
      h('pre', { class: 'code' }, 'name;beschreibung;sku;einheit;typ;menge;mindestbestand;kiste;kategorie;raum\nLeiter;Aluminium, 5 Stufen;WZ-020;Stück;normal;2;;G-3-1;Werkzeug;\nSekundenkleber;3 g Tube;VB-020;Stück;verbrauch;10;4;;Verbrauchsmaterial;Werkstatt'),
      field('CSV-Datei', file), result,
    ],
    actions: [h('button', { class: 'btn', type: 'button', onclick: run }, 'Importieren')],
  });
}

// ---------- Lager: Raum-Editor und Regale ----------
const shelfPayload = (shelf, levels = levelsOf(shelf)) => ({ name: shelf.name, x: shelf.x, z: shelf.z, rotation: shelf.rotation, width: shelf.width, levels });

// Lager-Editor: Raum per Auswahl wechseln, Regale und Wände im Grundriss verschieben
function tabLager(body) {
  let selected = null; // { type: 'shelf' | 'wall', id }
  let preview = null;
  let alive = true;
  const bar = h('div', { class: 'bar' });
  const planHost = h('div', {});
  const panel = h('div', { class: 'panel' });
  const previewHost = h('div', { class: 'stage', hidden: true, style: 'margin-top:1.5rem' });
  const previewButton = h('button', { class: 'btn ghost compact', type: 'button', onclick: () => (preview ? closePreview() : openPreview()) }, '3D-Vorschau zeigen');
  const roomWalls = () => S.walls.filter((wall) => wall.room_id === activeRoom()?.id);
  const isSelected = (type, id) => selected?.type === type && selected.id === id;
  const planStatus = h('p', { class: 'plan-status', role: 'status' });
  const neighbours = (shelf) => S.shelves.filter((other) => other.room_id === shelf.room_id && other.id !== shelf.id);
  const nextShelfName = () => {
    const used = new Set(S.shelves.map((shelf) => shelf.name));
    return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((letter) => !used.has(letter)) || `R${S.shelves.length + 1}`;
  };

  const refresh = async () => { await reload(); draw(); };
  const draw = () => { drawBar(); drawPlan(); drawPanel(); preview?.rebuild(); };

  function drawBar() {
    const room = activeRoom();
    const select = picker({ compact: true, label: 'Raum', title: 'Raum wählen', value: room?.id ?? '', onchange: () => switchRoom(Number(select.value)), options: roomOptions() });
    fill(bar,
      select,
      room ? h('span', { class: 'muted small' }, `${room.width} × ${room.depth} m`) : null,
      room ? h('button', { class: 'btn ghost compact', type: 'button', onclick: () => openRoomForm(room) }, 'Raum bearbeiten') : null,
      h('button', { class: 'btn ghost compact', type: 'button', onclick: () => openRoomForm(null) }, 'Raum anlegen'),
      h('span', { class: 'grow' }),
      previewButton,
      h('button', { class: 'btn ghost compact', type: 'button', onclick: addWall }, 'Wand hinzufügen'),
      h('button', { class: 'btn compact', type: 'button', onclick: addShelf }, 'Regal hinzufügen'));
  }

  function switchRoom(roomId) {
    adminRoomId = roomId;
    selected = null;
    if (preview) { closePreview(); openPreview(); }
    draw();
  }

  function drawPlan() {
    const room = activeRoom();
    if (!room) return fill(planHost);
    const plan = svg('svg', { class: 'plan', viewBox: `0 0 ${room.width} ${room.depth}`, role: 'img', 'aria-label': `Grundriss von ${room.name} von oben` });
    for (let x = 1; x < room.width; x++) plan.append(svg('line', { class: 'grid-line', x1: x, y1: 0, x2: x, y2: room.depth }));
    for (let z = 1; z < room.depth; z++) plan.append(svg('line', { class: 'grid-line', x1: 0, y1: z, x2: room.width, y2: z }));
    const point = (event) => new DOMPoint(event.clientX, event.clientY).matrixTransform(plan.getScreenCTM().inverse());
    const snap = (value, max) => Math.round(Math.max(0, Math.min(max, value)) * 10) / 10;
    const markSelected = (node) => plan.querySelectorAll('.shelf, .wall-group').forEach((other) => other.classList.toggle('selected', other === node));
    const round2 = (value) => Math.round(value * 100) / 100;
    const guides = svg('g', { class: 'guides' });
    const showGuides = (lines) => fill(guides, lines.map((line) => svg('line', { x1: line.x1, y1: line.z1, x2: line.x2, y2: line.z2 })));
    // Regale, die schon ungültig stehen (ältere Daten, verkleinerter Raum), nennt die Zeile unter dem Grundriss
    const standing = () => shelvesIn(room.id).map((shelf) => placeProblem(shelf, room, neighbours(shelf))).filter(Boolean);
    const showStatus = (problem) => { planStatus.textContent = problem ? `${problem}. So wird es nicht gespeichert.` : standing().length ? `${standing()[0]}. Bitte verschieben.` : ''; };

    // Regale: ganzes Regal verschieben, beim gewählten Regal an den Enden länger oder kürzer ziehen
    shelvesIn(room.id).forEach((shelf) => {
      const chosen = isSelected('shelf', shelf.id);
      const rect = svg('rect', { y: -SHELF.depth / 2, height: SHELF.depth, rx: 0.03 });
      const front = svg('line', { class: 'front', y1: SHELF.depth / 2, y2: SHELF.depth / 2 });
      const ends = chosen ? [svg('circle', { class: 'handle', r: 0.16 }), svg('circle', { class: 'handle', r: 0.16 })] : [];
      const group = svg('g', { class: 'shelf' + (chosen ? ' selected' : '') }, rect, front,
        svg('text', { transform: `rotate(${-shelf.rotation})` }, shelf.name), ends);
      const place = () => {
        const half = shelf.width / 2;
        group.setAttribute('transform', `translate(${shelf.x} ${shelf.z}) rotate(${shelf.rotation})`);
        rect.setAttribute('x', -half); rect.setAttribute('width', shelf.width);
        front.setAttribute('x1', -half); front.setAttribute('x2', half);
        ends[0]?.setAttribute('cx', -half); ends[1]?.setAttribute('cx', half);
        const problem = placeProblem(shelf, room, others);
        group.classList.toggle('invalid', Boolean(problem));
        return problem;
      };
      const others = neighbours(shelf);
      place();
      let drag = null;
      const start = (event, side) => {
        event.stopPropagation();
        drag = { side, start: point(event), origin: { x: shelf.x, z: shelf.z, width: shelf.width }, moved: false, problem: null };
        event.currentTarget.setPointerCapture(event.pointerId);
        if (!chosen) { selected = { type: 'shelf', id: shelf.id }; markSelected(group); drawPanel(); }
      };
      const move = (event) => {
        if (!drag) return;
        const now = point(event);
        const dx = now.x - drag.start.x;
        const dz = now.y - drag.start.y;
        const o = drag.origin;
        if (!drag.side) {
          // Im Raster von 10 cm, das Regal bleibt dabei ganz im Raum
          const box = bounds({ ...shelf, x: 0, z: 0 });
          const within = (value, low, high) => (low > high ? value : Math.max(low, Math.min(high, value)));
          shelf.x = round2(within(snap(o.x + dx, room.width), -box.minX, room.width - box.maxX));
          shelf.z = round2(within(snap(o.z + dz, room.depth), -box.minZ, room.depth - box.maxZ));
          // An Kanten und Fluchten der Nachbarn einrasten (mit Alt-Taste frei verschieben)
          const snapped = event.altKey ? { dx: 0, dz: 0, guides: [] } : snapMove(shelf, others, room);
          shelf.x = round2(shelf.x + snapped.dx);
          shelf.z = round2(shelf.z + snapped.dz);
          showGuides(snapped.guides);
        } else {
          // Nur das gezogene Ende bewegt sich, das andere bleibt stehen
          const angle = shelf.rotation * Math.PI / 180;
          const along = dx * Math.cos(angle) + dz * Math.sin(angle);
          const width = Math.round(Math.max(SHELF.minWidth, Math.min(SHELF.maxWidth, o.width + drag.side * along)) * 10) / 10;
          const shift = drag.side * (width - o.width) / 2;
          shelf.width = width;
          shelf.x = Math.round((o.x + Math.cos(angle) * shift) * 100) / 100;
          shelf.z = Math.round((o.z + Math.sin(angle) * shift) * 100) / 100;
        }
        drag.moved = drag.moved || shelf.x !== o.x || shelf.z !== o.z || shelf.width !== o.width;
        drag.problem = place();
        showStatus(drag.problem);
      };
      const finish = async () => {
        if (!drag) return;
        const { moved, problem, origin } = drag;
        drag = null;
        showGuides([]);
        if (!moved) { if (!chosen) drawPlan(); return; }
        if (problem) {
          // Ungültige Position: zurück an den alten Platz, nichts speichern
          Object.assign(shelf, origin);
          toast(`${problem}. Die Position wurde nicht gespeichert.`, true);
          return drawPlan();
        }
        await attempt(() => api(`/api/shelves/${shelf.id}`, { method: 'PUT', body: shelfPayload(shelf) }));
        refresh();
      };
      [[group, 0], [ends[0], -1], [ends[1], 1]].forEach(([element, side]) => {
        if (!element) return;
        element.addEventListener('pointerdown', (event) => start(event, side));
        element.addEventListener('pointermove', move);
        element.addEventListener('pointerup', finish);
        element.addEventListener('pointercancel', finish);
      });
      plan.append(group);
    });

    // Wände: ganze Wand verschieben, bei der gewählten Wand zusätzlich die Endpunkte
    roomWalls().forEach((wall) => {
      const chosen = isSelected('wall', wall.id);
      const hit = svg('line', { class: 'wall-hit', 'stroke-width': 0.4 });
      const line = svg('line', { class: 'wall' + (wall.transparent ? ' transparent' : ''), 'stroke-width': WALL.thickness });
      const ends = chosen ? [svg('circle', { class: 'handle', r: 0.16 }), svg('circle', { class: 'handle', r: 0.16 })] : [];
      const group = svg('g', { class: 'wall-group' + (chosen ? ' selected' : '') }, line, hit, ends);
      const place = () => {
        for (const element of [hit, line]) { element.setAttribute('x1', wall.x1); element.setAttribute('y1', wall.z1); element.setAttribute('x2', wall.x2); element.setAttribute('y2', wall.z2); }
        ends[0]?.setAttribute('cx', wall.x1); ends[0]?.setAttribute('cy', wall.z1);
        ends[1]?.setAttribute('cx', wall.x2); ends[1]?.setAttribute('cy', wall.z2);
      };
      place();
      let drag = null;
      const start = (event, part) => {
        event.stopPropagation();
        drag = { part, start: point(event), origin: { ...wall }, moved: false, element: event.currentTarget };
        event.currentTarget.setPointerCapture(event.pointerId);
        if (!chosen) { selected = { type: 'wall', id: wall.id }; markSelected(group); drawPanel(); }
      };
      const move = (event) => {
        if (!drag) return;
        const now = point(event);
        const dx = now.x - drag.start.x;
        const dz = now.y - drag.start.y;
        const o = drag.origin;
        if (drag.part !== 'b') { wall.x1 = snap(o.x1 + dx, room.width); wall.z1 = snap(o.z1 + dz, room.depth); }
        if (drag.part !== 'a') { wall.x2 = snap(o.x2 + dx, room.width); wall.z2 = snap(o.z2 + dz, room.depth); }
        drag.moved = drag.moved || wall.x1 !== o.x1 || wall.z1 !== o.z1 || wall.x2 !== o.x2 || wall.z2 !== o.z2;
        place();
      };
      const finish = async () => {
        if (!drag) return;
        const moved = drag.moved;
        drag = null;
        if (!moved) { if (!chosen) drawPlan(); return; }
        await attempt(() => api(`/api/walls/${wall.id}`, { method: 'PUT', body: wallPayload(wall) }));
        refresh();
      };
      [[hit, 'all'], [ends[0], 'a'], [ends[1], 'b']].forEach(([element, part]) => {
        if (!element) return;
        element.addEventListener('pointerdown', (event) => start(event, part));
        element.addEventListener('pointermove', move);
        element.addEventListener('pointerup', finish);
        element.addEventListener('pointercancel', finish);
      });
      plan.append(group);
    });
    plan.append(guides);
    showStatus(null);
    fill(planHost, plan, planStatus, h('p', { class: 'muted small', style: 'margin-top:0.5rem' }, 'Regale und Wände mit der Maus oder dem Finger verschieben. Regale rasten an Kanten und Fluchten der Nachbarn ein (mit gedrückter Alt-Taste nicht); sie dürfen sich nicht überlappen und nicht über den Raum hinausragen. Beim gewählten Regal oder der gewählten Wand lassen sich die Enden ziehen. Die dicke Kante eines Regals ist die Vorderseite, gestrichelte Wände sind transparent. Ein Kästchen entspricht einem Meter.'));
  }

  function drawPanel() {
    if (selected?.type === 'wall') return drawWallPanel(byId(S.walls, selected.id));
    const shelf = selected?.type === 'shelf' ? byId(S.shelves, selected.id) : null;
    if (!shelf) return fill(panel, h('p', { class: 'muted', style: 'margin:0' }, 'Wähle im Grundriss ein Regal oder eine Wand aus oder lege etwas Neues an.'));
    const name = h('input', { type: 'text', value: shelf.name, maxLength: 20 });
    const x = h('input', { type: 'number', step: 0.1, value: shelf.x });
    const z = h('input', { type: 'number', step: 0.1, value: shelf.z });
    const rotation = h('input', { type: 'number', step: 15, value: shelf.rotation });
    const width = h('input', { type: 'number', min: SHELF.minWidth, max: SHELF.maxWidth, step: 0.1, value: shelf.width });
    // Reihen: Anzahl einstellbar, je Reihe die Zahl der Kisten. Eingaben bleiben beim Ändern der Reihenzahl erhalten.
    const counts = levelsOf(shelf);
    const rowCount = h('input', { type: 'number', min: 1, max: 8, step: 1, value: counts.length });
    const rowsHost = h('div', { class: 'cols' });
    let levels = [];
    const drawRows = () => {
      const rows = Math.max(1, Math.min(8, Math.round(number(rowCount, counts.length))));
      levels.forEach((input, index) => { counts[index] = number(input, 1); });
      levels = Array.from({ length: rows }, (_, index) => h('input', { type: 'number', min: 1, max: 20, step: 1, value: counts[index] ?? counts[counts.length - 1] ?? 3 }));
      fill(rowsHost, levels.map((input, index) => field(`Reihe ${index + 1}` + (rows > 1 && index === 0 ? ' (unten)' : rows > 1 && index === rows - 1 ? ' (oben)' : ''), input)));
    };
    rowCount.oninput = drawRows;
    drawRows();
    const save = async () => {
      const payload = { name: name.value, x: number(x, shelf.x), z: number(z, shelf.z), rotation: number(rotation), width: number(width, shelf.width), levels: levels.map((input) => number(input, 1)) };
      if (await attempt(() => api(`/api/shelves/${shelf.id}`, { method: 'PUT', body: payload }))) toast('Regal gespeichert');
      refresh();
    };
    // Dreht um die Mitte; passt das Regal gedreht nicht, bleibt es wie es ist
    const turn = async () => {
      const turned = { ...shelf, rotation: (shelf.rotation + 90) % 360 };
      const problem = placeProblem(turned, activeRoom(), neighbours(shelf));
      if (problem) return toast(`Gedreht passt es hier nicht: ${problem}.`, true);
      await attempt(() => api(`/api/shelves/${shelf.id}`, { method: 'PUT', body: shelfPayload(turned) }));
      refresh();
    };
    // Kopie mit gleichen Maßen und Kisten, ohne Inhalt: bevorzugt in einer Reihe neben dem Original
    const duplicate = async () => {
      const room = activeRoom();
      const angle = shelf.rotation * Math.PI / 180;
      const along = (distance) => ({ x: shelf.x + Math.cos(angle) * distance, z: shelf.z + Math.sin(angle) * distance });
      const across = (distance) => ({ x: shelf.x - Math.sin(angle) * distance, z: shelf.z + Math.cos(angle) * distance });
      const spot = freeSpot({ width: shelf.width, rotation: shelf.rotation }, room, shelvesIn(room.id),
        [along(shelf.width), along(-shelf.width), across(SHELF.depth), across(-SHELF.depth)]);
      if (!spot) return toast('Im Raum ist kein Platz für ein weiteres Regal dieser Größe.', true);
      const name = nextShelfName();
      let created = null;
      const payload = { ...shelfPayload(shelf), ...spot, name, room_id: room.id };
      if (await attempt(async () => { created = await api('/api/shelves', { method: 'POST', body: payload }); })) { selected = { type: 'shelf', id: created.id }; toast(`Regal ${name} als Kopie von ${shelf.name} angelegt`); }
      refresh();
    };
    const remove = async () => {
      if (!confirm(`Regal ${shelf.name} mit allen Kisten entfernen?`)) return;
      if (await attempt(() => api(`/api/shelves/${shelf.id}`, { method: 'DELETE' }))) { selected = null; toast('Regal entfernt'); }
      refresh();
    };
    fill(panel,
      h('h2', {}, `Regal ${shelf.name}`),
      field('Name', name),
      h('div', { class: 'cols three' }, field('X (m)', x), field('Z (m)', z), field('Drehung (°)', rotation)),
      h('div', { class: 'cols' }, field('Länge (m)', width), field('Reihen (1 bis 8)', rowCount)),
      h('p', { class: 'muted small', style: 'margin-bottom:0.25rem' }, 'Kisten pro Reihe (1 bis 20). Die Kisten füllen die Reihe und teilen sich die Länge gleichmäßig.'),
      rowsHost,
      h('div', { class: 'bar' }, h('button', { class: 'btn compact', type: 'button', onclick: save }, 'Regal speichern'),
        h('button', { class: 'btn ghost compact', type: 'button', onclick: turn }, '90° drehen'),
        h('button', { class: 'btn ghost compact', type: 'button', onclick: duplicate }, 'Regal duplizieren'),
        h('button', { class: 'btn danger compact', type: 'button', onclick: remove }, 'Entfernen')),
      h('p', { class: 'muted small' }, 'Kiste antippen, um den Inhalt zuzuordnen.'),
      shelfFront(shelf, { onBoxClick: (boxId) => openBoxContent(boxId, refresh) }));
  }

  function drawWallPanel(wall) {
    if (!wall) { selected = null; return drawPanel(); }
    const coords = ['x1', 'z1', 'x2', 'z2'].map((key) => h('input', { type: 'number', step: 0.1, value: wall[key], 'aria-label': key }));
    const transparent = h('input', { type: 'checkbox', checked: Boolean(wall.transparent) });
    const save = async (values = {}) => {
      const [x1, z1, x2, z2] = coords.map((input, index) => number(input, wall[['x1', 'z1', 'x2', 'z2'][index]]));
      if (await attempt(() => api(`/api/walls/${wall.id}`, { method: 'PUT', body: { ...wallPayload(wall), x1, z1, x2, z2, transparent: transparent.checked, ...values } }))) toast('Wand gespeichert');
      refresh();
    };
    transparent.onchange = () => save();
    const remove = async () => {
      if (!confirm('Diese Wand entfernen?')) return;
      if (await attempt(() => api(`/api/walls/${wall.id}`, { method: 'DELETE' }))) { selected = null; toast('Wand entfernt'); }
      refresh();
    };
    const length = Math.hypot(wall.x2 - wall.x1, wall.z2 - wall.z1);
    fill(panel,
      h('h2', {}, 'Wand'),
      h('p', { class: 'muted small', style: 'margin-bottom:0.25rem' }, 'Anfang'),
      h('div', { class: 'cols' }, field('X (m)', coords[0]), field('Z (m)', coords[1])),
      h('p', { class: 'muted small', style: 'margin-bottom:0.25rem' }, 'Ende'),
      h('div', { class: 'cols' }, field('X (m)', coords[2]), field('Z (m)', coords[3])),
      h('p', { class: 'muted small' }, `Länge ${length.toLocaleString('de-DE', { maximumFractionDigits: 2 })} m`),
      h('label', { class: 'check-line' }, transparent, h('span', {}, 'Transparent')),
      h('div', { class: 'bar' }, h('button', { class: 'btn compact', type: 'button', onclick: () => save() }, 'Wand speichern'), h('button', { class: 'btn danger compact', type: 'button', onclick: remove }, 'Entfernen')));
  }

  async function addShelf() {
    const room = activeRoom();
    if (!room) return;
    const name = nextShelfName();
    let created = null;
    // Möglichst in der Raummitte, sonst am nächsten freien Platz
    const spot = freeSpot({ width: 2, rotation: 0 }, room, shelvesIn(room.id), [{ x: Math.round(room.width * 5) / 10, z: Math.round(room.depth * 5) / 10 }]);
    if (!spot) return toast('Im Raum ist kein Platz für ein weiteres Regal.', true);
    const payload = { name, ...spot, rotation: 0, width: 2, levels: [4, 4, 4], room_id: room.id };
    if (await attempt(async () => { created = await api('/api/shelves', { method: 'POST', body: payload }); })) { selected = { type: 'shelf', id: created.id }; toast(`Regal ${name} angelegt. Zieh es an seinen Platz.`); }
    refresh();
  }

  async function addWall() {
    const room = activeRoom();
    if (!room) return;
    const half = Math.min(1.5, room.width / 4);
    const x = Math.round(room.width * 5) / 10;
    const z = Math.round(room.depth * 5) / 10;
    let created = null;
    const payload = { room_id: room.id, x1: x - half, z1: z, x2: x + half, z2: z, transparent: false };
    if (await attempt(async () => { created = await api('/api/walls', { method: 'POST', body: payload }); })) { selected = { type: 'wall', id: created.id }; toast('Wand angelegt. Zieh sie an ihren Platz.'); }
    refresh();
  }

  function openRoomForm(room) {
    const name = h('input', { type: 'text', value: room?.name ?? '', maxLength: 60 });
    const width = h('input', { type: 'number', min: 2, max: 100, step: 0.5, value: room?.width ?? 8 });
    const depth = h('input', { type: 'number', min: 2, max: 100, step: 0.5, value: room?.depth ?? 6 });
    const save = async () => {
      if (!name.value.trim()) return toast('Der Raum braucht einen Namen.', true);
      const payload = { name: name.value, width: number(width, room?.width ?? 8), depth: number(depth, room?.depth ?? 6) };
      let result = null;
      if (!(await attempt(async () => { result = await api(room ? `/api/rooms/${room.id}` : '/api/rooms', { method: room ? 'PUT' : 'POST', body: payload }); }))) return;
      dialog.close();
      toast(room ? 'Raum gespeichert' : `Raum „${payload.name.trim()}“ angelegt`);
      await reload();
      switchRoom(result.id);
    };
    const remove = async () => {
      if (!confirm(`Raum „${room.name}“ mit allen Regalen und Wänden löschen?`)) return;
      if (!(await attempt(() => api(`/api/rooms/${room.id}`, { method: 'DELETE' })))) return;
      dialog.close();
      toast('Raum gelöscht');
      await reload();
      switchRoom(S.rooms[0]?.id ?? null);
    };
    const dialog = openDialog({
      title: room ? 'Raum bearbeiten' : 'Raum anlegen',
      body: [
        field('Name', name),
        h('div', { class: 'cols' }, field('Breite (m)', width), field('Tiefe (m)', depth)),
        room ? h('p', { class: 'muted small' }, 'Löschen geht nur, wenn dem Raum keine Artikel mehr zugeordnet sind.') : null,
      ],
      actions: [
        room && S.rooms.length > 1 ? h('button', { class: 'btn danger', type: 'button', onclick: remove }, 'Löschen') : null,
        h('button', { class: 'btn', type: 'button', onclick: save }, room ? 'Speichern' : 'Anlegen'),
      ],
    });
    name.focus();
  }

  async function openPreview() {
    try {
      const { createRoom3D } = await import('./room3d.js');
      if (!alive || preview) return;
      previewHost.hidden = false;
      preview = createRoom3D(previewHost, { roomId: activeRoom()?.id });
      previewButton.textContent = '3D-Vorschau ausblenden';
    } catch (error) {
      console.error(error);
      previewHost.hidden = true;
      toast('Die 3D-Vorschau läuft auf diesem Gerät nicht.', true);
    }
  }
  function closePreview() {
    preview?.dispose(); preview = null; previewHost.hidden = true; previewButton.textContent = '3D-Vorschau zeigen';
  }

  body.append(bar, h('div', { class: 'layout' }, h('div', {}, planHost, previewHost), panel));
  draw();
  return () => { alive = false; closePreview(); };
}

const wallPayload = (wall) => ({ room_id: wall.room_id, x1: wall.x1, z1: wall.z1, x2: wall.x2, z2: wall.z2, transparent: Boolean(wall.transparent) });

function openBoxContent(boxId, after) {
  const content = h('div', {});
  const move = async (item, target) => {
    await attempt(() => api(`/api/items/${item.id}/box`, { method: 'PUT', body: { box_id: target } }));
    await reload();
    draw();
  };
  const draw = () => {
    const inside = S.items.filter((item) => item.box_id === boxId);
    const others = S.items.filter((item) => item.box_id !== boxId && item.room_id === boxRoomId(boxId));
    const select = picker({ title: 'Artikel wählen', placeholder: 'Artikel wählen',
      options: others.map((item) => ({ value: item.id, label: item.name, meta: item.box_id ? `liegt in ${boxLabel(item.box_id)}` : 'ohne Kiste' })) });
    fill(content,
      inside.length
        ? h('div', { class: 'list' }, inside.map((item) => h('div', { class: 'row' },
          h('div', { class: 'row-main' }, h('div', { class: 'title' }, item.name), h('div', { class: 'row-meta' }, h('span', {}, `${item.quantity} ${item.unit}`))),
          h('div', { class: 'row-side' }, h('button', { class: 'link', type: 'button', onclick: () => move(item, null) }, 'Herausnehmen')))))
        : h('p', { class: 'muted' }, 'Diese Kiste ist leer.'),
      h('div', { style: 'margin-top:1.5rem' }, field('Artikel in diese Kiste legen', select)),
      h('button', { class: 'btn ghost compact', type: 'button', onclick: () => { const item = byId(S.items, Number(select.value)); item ? move(item, boxId) : toast('Wähle zuerst einen Artikel.', true); } }, 'In diese Kiste legen'));
  };
  draw();
  openDialog({ title: boxTitle(boxId), body: content, onClose: after });
}

// ---------- Nutzer und Teams ----------
const namesOf = (list, ids) => ids.map((id) => byId(list, id)?.name).filter(Boolean).join(', ');

// Liste von Häkchen, z. B. Teams eines Nutzers oder Räume eines Teams
function checkList(options, selected) {
  const boxes = options.map((option) => ({ id: option.id, input: h('input', { type: 'checkbox', checked: selected.includes(option.id) }), label: option.label }));
  const element = h('div', { class: 'check-grid' }, boxes.map(({ input, label }) => h('label', { class: 'check-line' }, input, h('span', {}, label))));
  element.get = () => boxes.filter(({ input }) => input.checked).map(({ id }) => id);
  element.disable = (state) => boxes.forEach(({ input }) => { input.disabled = state; });
  return element;
}

function tabNutzer(body) {
  const users = h('tbody', {});
  const teams = h('tbody', {});
  const draw = () => {
    fill(users, S.users.map((user) => {
      const held = S.holdings.filter((entry) => entry.user_id === user.id).reduce((sum, entry) => sum + entry.quantity, 0);
      return h('tr', {},
        h('td', {}, h('strong', {}, user.name)), h('td', {}, user.username),
        h('td', { class: 'wrap' }, namesOf(S.teams, user.team_ids) || h('span', { class: 'alert' }, 'Kein Team')),
        h('td', { class: 'num' }, held ? h('a', { href: '#verwaltung/entnommen' }, String(held)) : '–'),
        h('td', { class: 'actions' }, h('button', { class: 'link', type: 'button', onclick: () => openUserForm(user, draw) }, 'Bearbeiten'),
          can('entnommen') ? h('button', { class: 'link', type: 'button', onclick: () => openAssign({ after: draw, userId: user.id }) }, 'Zuweisen') : null));
    }));
    fill(teams, S.teams.length ? S.teams.map((team) => h('tr', {},
      h('td', {}, h('strong', {}, team.name)),
      h('td', { class: 'wrap' }, team.areas.length ? Object.keys(AREA_LABELS).filter((area) => team.areas.includes(area)).map((area) => AREA_LABELS[area]).join(', ') : '–'),
      h('td', { class: 'wrap' }, team.all_rooms ? 'Alle' : namesOf(S.rooms, team.room_ids) || h('span', { class: 'alert' }, 'Keine')),
      h('td', { class: 'wrap' }, team.all_categories ? 'Alle' : namesOf(S.categories, team.category_ids) || 'Nur ohne Kategorie'),
      h('td', { class: 'num' }, String(team.member_ids.length)),
      h('td', {}, h('button', { class: 'link', type: 'button', onclick: () => openTeamForm(team, draw) }, 'Bearbeiten'))))
      : h('tr', {}, h('td', { colSpan: 6, class: 'muted' }, 'Noch keine Teams angelegt.')));
  };
  body.append(
    h('div', { class: 'bar' }, h('h2', { class: 'grow' }, 'Personen'), h('button', { class: 'btn compact', type: 'button', onclick: () => openUserForm(null, draw) }, 'Person anlegen')),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'Benutzername'), h('th', {}, 'Teams'), h('th', { class: 'num' }, 'Entnommen'), h('th', {}, ''))),
      users)),
    h('div', { class: 'bar', style: 'margin-top:2.5rem' }, h('h2', { class: 'grow' }, 'Teams'), h('button', { class: 'btn compact', type: 'button', onclick: () => openTeamForm(null, draw) }, 'Team anlegen')),
    h('p', { class: 'muted small' }, 'Wer in mehreren Teams ist, bekommt alle Rechte zusammen. Ohne Team sieht eine Person keinen Bestand und keine Verwaltung.'),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Team'), h('th', {}, 'Verwaltung'), h('th', {}, 'Räume'), h('th', {}, 'Kategorien'), h('th', { class: 'num' }, 'Mitglieder'), h('th', {}, ''))),
      teams)));
  draw();
}

function openUserForm(user, after) {
  const name = h('input', { type: 'text', value: user?.name ?? '', maxLength: 80 });
  const username = h('input', { type: 'text', value: user?.username ?? '', maxLength: 40, autocapitalize: 'none', autocomplete: 'off' });
  const password = h('input', { type: 'password', autocomplete: 'new-password' });
  const teams = checkList(S.teams.map((team) => ({ id: team.id, label: team.name })), user?.team_ids ?? []);
  const save = async () => {
    const payload = { name: name.value, username: username.value, password: password.value, team_ids: teams.get() };
    if (!(await attempt(() => api(user ? `/api/users/${user.id}` : '/api/users', { method: user ? 'PUT' : 'POST', body: payload })))) return;
    dialog.close();
    toast(user ? 'Person gespeichert' : 'Person angelegt');
    await reload();
    after();
  };
  const remove = async () => {
    if (!confirm(`${user.name} löschen?`)) return;
    if (!(await attempt(() => api(`/api/users/${user.id}`, { method: 'DELETE' })))) return;
    dialog.close();
    toast('Person gelöscht');
    await reload();
    after();
  };
  const dialog = openDialog({
    title: user ? 'Person bearbeiten' : 'Person anlegen',
    body: [field('Name', name), field('Benutzername', username),
      field(user ? 'Neues Passwort (leer lassen, um es zu behalten)' : 'Passwort (mindestens 4 Zeichen)', password),
      h('p', { class: 'field-label' }, 'Teams'),
      S.teams.length ? teams : h('p', { class: 'muted' }, 'Es gibt noch keine Teams.')],
    actions: [
      user && user.id !== S.me.id ? h('button', { class: 'btn danger', type: 'button', onclick: remove }, 'Löschen') : null,
      h('button', { class: 'btn', type: 'button', onclick: save }, 'Speichern'),
    ],
  });
}

// Team: Verwaltungsbereiche, Räume, Kategorien und Mitglieder
function openTeamForm(team, after) {
  const name = h('input', { type: 'text', value: team?.name ?? '', maxLength: 60 });
  const areas = checkList(Object.entries(AREA_LABELS).map(([id, label]) => ({ id, label })), team?.areas ?? []);
  const allRooms = h('input', { type: 'checkbox', checked: Boolean(team?.all_rooms ?? true) });
  const rooms = checkList(S.rooms.map((room) => ({ id: room.id, label: room.name })), team?.room_ids ?? []);
  const allCategories = h('input', { type: 'checkbox', checked: Boolean(team?.all_categories ?? true) });
  const categories = checkList(S.categories.map((category) => ({ id: category.id, label: category.name })), team?.category_ids ?? []);
  const members = checkList(S.users.map((user) => ({ id: user.id, label: user.name })), team?.member_ids ?? []);
  const sync = () => { rooms.disable(allRooms.checked); categories.disable(allCategories.checked); };
  allRooms.onchange = sync;
  allCategories.onchange = sync;
  sync();

  const save = async () => {
    if (!name.value.trim()) return toast('Das Team braucht einen Namen.', true);
    const payload = { name: name.value, areas: areas.get(), all_rooms: allRooms.checked, room_ids: rooms.get(),
      all_categories: allCategories.checked, category_ids: categories.get(), member_ids: members.get() };
    if (!(await attempt(() => api(team ? `/api/teams/${team.id}` : '/api/teams', { method: team ? 'PUT' : 'POST', body: payload })))) return;
    dialog.close();
    toast(team ? 'Team gespeichert' : 'Team angelegt');
    await reload();
    after();
  };
  const remove = async () => {
    if (!confirm(`Team „${team.name}“ löschen? Die Mitglieder verlieren die Rechte dieses Teams.`)) return;
    if (!(await attempt(() => api(`/api/teams/${team.id}`, { method: 'DELETE' })))) return;
    dialog.close();
    toast('Team gelöscht');
    await reload();
    after();
  };
  const section = (title, ...content) => h('fieldset', { class: 'group' }, h('legend', {}, title), content);
  const dialog = openDialog({
    title: team ? 'Team bearbeiten' : 'Team anlegen',
    wide: true,
    body: [
      field('Name', name),
      section('Verwaltung', h('p', { class: 'muted small' }, 'Welche Reiter der Verwaltung das Team öffnen und bearbeiten darf.'), areas),
      section('Räume', h('p', { class: 'muted small' }, 'Aus welchen Räumen das Team Artikel sieht und ausleihen darf.'),
        h('label', { class: 'check-line' }, allRooms, h('span', {}, h('strong', {}, 'Alle Räume'), ' (auch neu angelegte)')), rooms),
      section('Kategorien', h('p', { class: 'muted small' }, 'Welche Kategorien das Team ausleihen darf. Artikel ohne Kategorie sind für alle mit Raumzugriff sichtbar.'),
        h('label', { class: 'check-line' }, allCategories, h('span', {}, h('strong', {}, 'Alle Kategorien'), ' (auch neu angelegte)')), categories),
      section('Mitglieder', members),
    ],
    actions: [
      team ? h('button', { class: 'btn danger', type: 'button', onclick: remove }, 'Löschen') : null,
      h('button', { class: 'btn', type: 'button', onclick: save }, 'Speichern'),
    ],
  });
}

// ---------- Meldungen ----------
function tabMeldungen(body) {
  const host = h('div', {});
  const day = (stamp) => new Date(stamp.replace(' ', 'T') + 'Z').toLocaleDateString('de-DE');
  const resolve = async (report, action) => {
    const item = byId(S.items, report.item_id);
    if (action === 'remove' && !confirm(`${report.quantity} × „${item.name}“ endgültig aus dem Bestand entfernen?`)) return;
    if (await attempt(() => api(`/api/reports/${report.id}/resolve`, { method: 'POST', body: { action } }))) toast(action === 'remove' ? 'Aus dem Bestand entfernt' : 'Meldung verworfen');
    await reload();
    draw();
  };
  const draw = () => {
    const low = lowStock();
    fill(host,
      h('h2', { class: 'section' }, 'Schadensmeldungen'),
      S.reports.length ? h('div', { class: 'list' }, S.reports.map((report) => {
        const item = byId(S.items, report.item_id);
        // Liegt der gemeldete Gegenstand noch beim Melder oder schon wieder im Lager?
        const held = S.holdings.find((entry) => entry.item_id === report.item_id && entry.user_id === report.user_id);
        const where = !item ? null : held
          ? h('span', { class: 'alert' }, `Nicht zurückgegeben: ${held.quantity} ${item.unit} noch bei ${report.user_name}`)
          : h('span', {}, 'Liegt im Lager');
        return h('div', { class: 'row', style: 'flex-wrap:wrap' },
          h('div', { class: 'row-main' },
            h('div', { class: 'title' }, `${report.quantity} × ${item?.name ?? 'Gelöschter Artikel'}`),
            h('div', { class: 'row-meta' }, item ? locTag(item) : null, h('span', {}, `gemeldet von ${report.user_name} am ${day(report.created_at)}`)),
            where ? h('div', { class: 'row-meta' }, where) : null,
            report.note ? h('p', { style: 'margin:0.5rem 0 0' }, report.note) : null),
          h('div', { class: 'row-side' },
            h('button', { class: 'btn ghost compact', type: 'button', onclick: () => resolve(report, 'dismiss') }, 'Verwerfen'),
            h('button', { class: 'btn compact', type: 'button', onclick: () => resolve(report, 'remove') }, 'Aus Bestand entfernen')));
      })) : h('p', { class: 'muted' }, 'Keine offenen Schadensmeldungen.'),
      h('h2', { class: 'section' }, 'Mindestbestand unterschritten'),
      low.length ? h('div', { class: 'list' }, low.map((item) => h('div', { class: 'row' },
        h('div', { class: 'row-main' },
          h('div', { class: 'title' }, item.name),
          h('div', { class: 'row-meta' }, locTag(item), h('span', { class: 'alert' }, `${item.quantity} von mindestens ${item.min_stock} ${item.unit}`))),
        h('div', { class: 'row-side' }, h('button', { class: 'btn ghost compact', type: 'button', onclick: () => openItemForm(item, draw) }, 'Bestand anpassen'))))) : h('p', { class: 'muted' }, 'Der Vorrat an Verbrauchsmaterial reicht überall.'));
  };
  body.append(host);
  draw();
}
