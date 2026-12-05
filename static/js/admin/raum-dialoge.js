// Raum-Editor: Dialoge für den Raum selbst (anlegen, bearbeiten, löschen) und für den Inhalt einer Kiste.
import { S, api, reload, attempt, h, fill, toast, byId, boxLabel, boxTitle, boxRoomId, picker, openDialog, field } from '../core.js';
import { number } from './shared.js';

// room = null legt einen neuen Raum an. showRoom(id) zeigt danach den Raum im Editor.
export function openRoomForm(room, showRoom) {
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
    showRoom(result.id);
  };
  const remove = async () => {
    if (!confirm(`Raum „${room.name}“ mit allen Regalen und Wänden löschen?`)) return;
    if (!(await attempt(() => api(`/api/rooms/${room.id}`, { method: 'DELETE' })))) return;
    dialog.close();
    toast('Raum gelöscht');
    await reload();
    showRoom(S.rooms[0]?.id ?? null);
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

// Inhalt einer Kiste: Artikel herausnehmen oder aus demselben Raum hineinlegen. after läuft beim Schließen.
export function openBoxContent(boxId, after) {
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
