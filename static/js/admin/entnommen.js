// Verwaltung → Entnommen und die Seite „Zuweisen“: wer hat was, zuweisen, zurücknehmen.
import { S, api, reload, attempt, h, fill, toast, byId, boxLabel, categoryName, availableOf, locTag, stepper, picker, openDialog, field } from '../core.js';
import { activeRoom, fold, roomOptions, rowTool } from './shared.js';

// Wer hat was aus welchem Raum: nach Raum gruppiert, eingeklappt, filterbar nach Raum, Objekt und Person
export function tabEntnommen(body) {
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
          h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Artikel'), h('th', {}, 'Person'), h('th', { class: 'num' }, 'Menge'), h('th', {}, 'Kategorie'), h('th', {}, 'Kiste'))),
          h('tbody', {}, rows.map(({ entry, item }) => h('tr', {},
            h('td', { class: 'tools' }, rowTool('in', `${item.name} von ${entry.user_name} zurücknehmen`, () => openTakeBack(entry, item, draw))),
            h('td', {}, h('strong', {}, item.name), item.kind === 'consumable' ? h('span', { class: 'tag' }, 'Verbrauch') : null, item.assign_only ? h('span', { class: 'tag' }, 'Nur Zuweisung') : null),
            h('td', {}, entry.user_name),
            h('td', { class: 'num' }, `${entry.quantity} ${item.unit}`),
            h('td', {}, categoryName(item) || '–'),
            h('td', {}, boxLabel(item.box_id) ? h('span', { class: 'loc' }, boxLabel(item.box_id)) : '–'))))))))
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

export function openAssign({ after, userId = null, itemId = null }) {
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
