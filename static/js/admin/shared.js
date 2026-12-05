// Gemeinsames der Verwaltung: gewählter Raum, aufklappbare Abschnitte, Auswahl von Kiste und Kategorie.
import { S, h, icon, byId, boxLabel, shelvesIn, picker } from '../core.js';

// Aktion einer Tabellenzeile als Icon; der Name steht als Tooltip und für Vorleseprogramme am Knopf
export const rowTool = (name, label, onclick) => h('button', { class: 'tool', type: 'button', title: label, 'aria-label': label, onclick }, icon(name, 18));

// Raum, der in Lager-Editor und Artikelformular gerade gewählt ist
let adminRoomId = null;
export const setActiveRoom = (roomId) => { adminRoomId = roomId; };
export function activeRoom() {
  if (!byId(S.rooms, adminRoomId)) adminRoomId = S.rooms[0]?.id ?? null;
  return byId(S.rooms, adminRoomId);
}
export const roomOptions = () => S.rooms.map((room) => ({ value: room.id, label: room.name }));

// Aufklappbarer Abschnitt, merkt sich offen/zu über Neuzeichnen hinweg
export function fold(key, openSet, forceOpen, summary, content) {
  const element = h('details', { class: 'fold', open: forceOpen || openSet.has(key) }, h('summary', {}, summary), content);
  element.addEventListener('toggle', () => { if (!forceOpen) element.open ? openSet.add(key) : openSet.delete(key); });
  return element;
}

export const number = (input, fallback = 0) => (input.value === '' || Number.isNaN(Number(input.value)) ? fallback : Number(input.value));

export function boxSelect(value, roomId) {
  return picker({ title: 'Kiste wählen', value: value ?? '', options: [{ value: '', label: 'Keine Kiste' },
    ...shelvesIn(roomId).flatMap((shelf) => S.boxes.filter((box) => box.shelf_id === shelf.id).map((box) => {
      const inside = S.items.filter((item) => item.box_id === box.id).length;
      return { value: box.id, label: boxLabel(box.id), group: `Regal ${shelf.name}`, meta: inside ? `${inside} Artikel` : 'leer' };
    }))] });
}

export function categorySelect(value) {
  return picker({ title: 'Kategorie wählen', value: value ?? '', options: [{ value: '', label: 'Keine Kategorie' },
    ...S.categories.map((category) => ({ value: category.id, label: category.name }))] });
}
