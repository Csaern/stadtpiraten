// Raum-Editor: Panel neben dem Grundriss für das gewählte Regal oder die gewählte Wand.
import { S, api, attempt, h, fill, toast, byId, shelvesIn, levelsOf, field } from '../core.js';
import { freeSpot, placeProblem } from '../layout.js';
import { shelfFront } from '../room2d.js';
import { activeRoom, number } from './shared.js';
import { SHELF, shelfPayload, wallPayload, neighbours, nextShelfName } from './raum-modell.js';
import { openBoxContent } from './raum-dialoge.js';

// Zeigt das Panel zur Auswahl im Grundriss. editor: Auswahl und Neuzeichnen, siehe tabLager() in raeume.js
export function drawPanel(panel, editor) {
  const { selected } = editor;
  const wall = selected?.type === 'wall' ? byId(S.walls, selected.id) : null;
  const shelf = selected?.type === 'shelf' ? byId(S.shelves, selected.id) : null;
  if (wall) return wallPanel(panel, wall, editor);
  if (shelf) return shelfPanel(panel, shelf, editor);
  // Nichts gewählt oder das gewählte Stück gibt es nicht mehr
  editor.selected = null;
  fill(panel, h('p', { class: 'muted', style: 'margin:0' }, 'Wähle im Grundriss ein Regal oder eine Wand aus oder lege etwas Neues an.'));
}

// Reihen eines Regals: Anzahl einstellbar, je Reihe die Zahl der Kisten.
// Eingaben bleiben beim Ändern der Reihenzahl erhalten. values() liefert die Kisten je Reihe von unten.
function rowInputs(shelf) {
  const counts = levelsOf(shelf);
  const rowCount = h('input', { type: 'number', min: 1, max: 8, step: 1, value: counts.length });
  const host = h('div', { class: 'cols' });
  let levels = [];
  const draw = () => {
    const rows = Math.max(1, Math.min(8, Math.round(number(rowCount, counts.length))));
    levels.forEach((input, index) => { counts[index] = number(input, 1); });
    levels = Array.from({ length: rows }, (_, index) => h('input', { type: 'number', min: 1, max: 20, step: 1, value: counts[index] ?? counts[counts.length - 1] ?? 3 }));
    fill(host, levels.map((input, index) => field(`Reihe ${index + 1}` + (rows > 1 && index === 0 ? ' (unten)' : rows > 1 && index === rows - 1 ? ' (oben)' : ''), input)));
  };
  rowCount.oninput = draw;
  draw();
  return { rowCount, host, values: () => levels.map((input) => number(input, 1)) };
}

// Dreht um die Mitte; passt das Regal gedreht nicht, bleibt es wie es ist
async function turnShelf(shelf, editor) {
  const turned = { ...shelf, rotation: (shelf.rotation + 90) % 360 };
  const problem = placeProblem(turned, activeRoom(), neighbours(shelf));
  if (problem) return toast(`Gedreht passt es hier nicht: ${problem}.`, true);
  await attempt(() => api(`/api/shelves/${shelf.id}`, { method: 'PUT', body: shelfPayload(turned) }));
  editor.refresh();
}

// Kopie mit gleichen Maßen und Kisten, ohne Inhalt: bevorzugt in einer Reihe neben dem Original
async function duplicateShelf(shelf, editor) {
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
  if (await attempt(async () => { created = await api('/api/shelves', { method: 'POST', body: payload }); })) {
    editor.selected = { type: 'shelf', id: created.id };
    toast(`Regal ${name} als Kopie von ${shelf.name} angelegt`);
  }
  editor.refresh();
}

async function removeShelf(shelf, editor) {
  if (!confirm(`Regal ${shelf.name} mit allen Kisten entfernen?`)) return;
  if (await attempt(() => api(`/api/shelves/${shelf.id}`, { method: 'DELETE' }))) { editor.selected = null; toast('Regal entfernt'); }
  editor.refresh();
}

function shelfPanel(panel, shelf, editor) {
  const name = h('input', { type: 'text', value: shelf.name, maxLength: 20 });
  const rotation = h('input', { type: 'number', step: 15, value: shelf.rotation });
  const width = h('input', { type: 'number', min: SHELF.minWidth, max: SHELF.maxWidth, step: 0.1, value: shelf.width });
  const rows = rowInputs(shelf);
  const save = async () => {
    const payload = { name: name.value, x: shelf.x, z: shelf.z, rotation: number(rotation), width: number(width, shelf.width), levels: rows.values() };
    if (await attempt(() => api(`/api/shelves/${shelf.id}`, { method: 'PUT', body: payload }))) toast('Regal gespeichert');
    editor.refresh();
  };
  const button = (label, onclick, kind = ' ghost') => h('button', { class: `btn${kind} compact`, type: 'button', onclick }, label);
  fill(panel,
    h('h2', {}, `Regal ${shelf.name}`),
    field('Name', name),
    // Die Lage bestimmt man im Grundriss durch Ziehen, deshalb hier keine Felder für X und Z
    h('div', { class: 'cols three' }, field('Drehung (°)', rotation), field('Länge (m)', width), field('Reihen (1–8)', rows.rowCount)),
    h('p', { class: 'muted small', style: 'margin-bottom:0.25rem' }, 'Kisten pro Reihe (1 bis 20)'),
    rows.host,
    h('div', { class: 'bar' },
      button('Regal speichern', save, ''),
      button('90° drehen', () => turnShelf(shelf, editor)),
      button('Regal duplizieren', () => duplicateShelf(shelf, editor)),
      button('Entfernen', () => removeShelf(shelf, editor), ' danger')),
    h('p', { class: 'muted small' }, 'Kiste antippen, um den Inhalt zuzuordnen.'),
    shelfFront(shelf, { onBoxClick: (boxId) => openBoxContent(boxId, editor.refresh) }));
}

// Lage und Länge einer Wand bestimmt man im Grundriss durch Ziehen; hier bleibt nur „Transparent“, das sofort gespeichert wird
function wallPanel(panel, wall, editor) {
  const transparent = h('input', { type: 'checkbox', checked: Boolean(wall.transparent) });
  transparent.onchange = async () => {
    if (await attempt(() => api(`/api/walls/${wall.id}`, { method: 'PUT', body: { ...wallPayload(wall), transparent: transparent.checked } }))) toast('Wand gespeichert');
    editor.refresh();
  };
  const remove = async () => {
    if (!confirm('Diese Wand entfernen?')) return;
    if (await attempt(() => api(`/api/walls/${wall.id}`, { method: 'DELETE' }))) { editor.selected = null; toast('Wand entfernt'); }
    editor.refresh();
  };
  const length = Math.hypot(wall.x2 - wall.x1, wall.z2 - wall.z1);
  fill(panel,
    h('h2', {}, 'Wand'),
    h('p', { class: 'muted small' }, `Länge ${length.toLocaleString('de-DE', { maximumFractionDigits: 2 })} m`),
    h('label', { class: 'check-line' }, transparent, h('span', {}, 'Transparent')),
    h('div', { class: 'bar' }, h('button', { class: 'btn danger compact', type: 'button', onclick: remove }, 'Entfernen')));
}
