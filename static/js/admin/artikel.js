// Verwaltung → Artikel: Liste je Raum, Artikelformular, Kategorien, CSV-Import.
import { S, api, reload, attempt, h, fill, toast, can, boxLabel, categoryName, lentOf, availableOf, picker, openDialog, field } from '../core.js';
import { roomStage } from '../stage.js';
import { openAssign } from './entnommen.js';
import { activeRoom, boxSelect, categorySelect, fold, number, roomOptions, rowTool } from './shared.js';

// Ein eigenes Inventar pro Raum, jeweils eingeklappt. Bei einer Suche klappen die Räume mit Treffern auf.
export function tabArtikel(body) {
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
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Name'), h('th', {}, 'Kategorie'), h('th', { class: 'num' }, 'Bestand'), h('th', {}, 'Kiste'))),
        h('tbody', {}, items.length ? items.map((item) => {
          const lent = lentOf(item);
          const low = item.kind === 'consumable' && item.quantity < item.min_stock;
          return h('tr', {},
            h('td', { class: 'tools' }, rowTool('edit', `${item.name} bearbeiten`, () => openItemForm(item, draw)),
              can('entnommen') && availableOf(item) > 0 ? rowTool('assign', `${item.name} zuweisen`, () => openAssign({ after: draw, itemId: item.id })) : null),
            // Artikelnummer und Art stehen klein unter dem Namen, damit die Tabelle ohne Blättern zur Seite passt
            h('td', {}, h('strong', {}, item.name),
              item.kind === 'consumable' ? h('span', { class: 'tag' }, 'Verbrauch') : null,
              item.assign_only ? h('span', { class: 'tag' }, 'Nur Zuweisung') : null,
              item.sku ? h('span', { class: 'sub' }, item.sku) : null),
            h('td', {}, categoryName(item) || '–'),
            h('td', { class: 'num' }, h('span', { class: low ? 'alert' : '' }, `${item.quantity} ${item.unit}`),
              lent ? h('span', { class: 'sub' }, `${lent} entnommen`) : null,
              item.kind === 'consumable' && item.min_stock ? h('span', { class: 'sub' }, `mindestens ${item.min_stock}`) : null),
            h('td', {}, item.box_id ? h('span', { class: 'loc' }, boxLabel(item.box_id)) : h('span', { class: 'alert' }, 'Keine Kiste')));
        }) : h('tr', {}, h('td', { colSpan: 5, class: 'muted' }, 'In diesem Raum gibt es noch keine Artikel.'))),
        h('tfoot', {}, h('tr', {}, h('td', { colSpan: 5 }, h('button', { class: 'link', type: 'button', onclick: () => openItemForm(null, draw, room.id) }, `Artikel in „${room.name}“ anlegen`))))))))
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

export function openItemForm(item, after, roomId = item?.room_id ?? activeRoom()?.id) {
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
