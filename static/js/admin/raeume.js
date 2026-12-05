// Verwaltung → Räume: der Raum-Editor. Diese Datei hält ihn zusammen (Leiste, Auswahl, 3D-Vorschau);
// der Grundriss liegt in raum-plan.js, das Panel in raum-panel.js, die Dialoge in raum-dialoge.js.
import { api, reload, attempt, h, fill, icon, toast, shelvesIn, picker } from '../core.js';
import { freeSpot } from '../layout.js';
import { activeRoom, roomOptions, setActiveRoom } from './shared.js';
import { nextShelfName } from './raum-modell.js';
import { drawPlan } from './raum-plan.js';
import { drawPanel } from './raum-panel.js';
import { openRoomForm } from './raum-dialoge.js';

// Schaltfläche nur mit Icon; der Name steht als Tooltip und für Vorleseprogramme am Knopf
const tool = (name, label, onclick, primary = false) => h('button', { class: 'btn compact icon-only' + (primary ? '' : ' ghost'), type: 'button', title: label, 'aria-label': label, onclick }, icon(name, 20));

export function tabLager(body) {
  let preview = null; // 3D-Vorschau, solange sie gezeigt wird
  let alive = true;
  const bar = h('div', { class: 'bar' });
  const planHost = h('div', {});
  const panel = h('div', { class: 'panel' });
  const previewHost = h('div', { class: 'stage', hidden: true, style: 'margin-top:1.5rem' });
  const previewButton = h('button', { class: 'btn ghost compact', type: 'button', onclick: () => (preview ? closePreview() : openPreview()) }, '3D-Vorschau zeigen');

  // Was Grundriss und Panel vom Editor brauchen: die Auswahl und das Neuzeichnen.
  // selected ist null oder { type: 'shelf' | 'wall', id }
  const editor = {
    selected: null,
    isSelected: (type, id) => editor.selected?.type === type && editor.selected.id === id,
    drawPlan: () => drawPlan(planHost, editor),
    drawPanel: () => drawPanel(panel, editor),
    draw: () => { drawBar(); editor.drawPlan(); editor.drawPanel(); preview?.rebuild(); },
    // Nach dem Speichern: Daten neu holen und alles neu zeichnen
    refresh: async () => { await reload(); editor.draw(); },
  };

  function drawBar() {
    const room = activeRoom();
    const select = picker({ compact: true, label: 'Raum', title: 'Raum wählen', value: room?.id ?? '', onchange: () => switchRoom(Number(select.value)), options: roomOptions() });
    fill(bar,
      select,
      room ? h('span', { class: 'muted small' }, `${room.width} × ${room.depth} m`) : null,
      room ? tool('edit', 'Raum bearbeiten', () => openRoomForm(room, switchRoom)) : null,
      tool('plus', 'Raum anlegen', () => openRoomForm(null, switchRoom)),
      h('span', { class: 'grow' }),
      previewButton,
      tool('wall', 'Wand hinzufügen', addWall),
      tool('shelf', 'Regal hinzufügen', addShelf, true));
  }

  function switchRoom(roomId) {
    setActiveRoom(roomId);
    editor.selected = null;
    if (preview) { closePreview(); openPreview(); }
    editor.draw();
  }

  // Neues Regal möglichst in der Raummitte, sonst am nächsten freien Platz
  async function addShelf() {
    const room = activeRoom();
    if (!room) return;
    const name = nextShelfName();
    const spot = freeSpot({ width: 2, rotation: 0 }, room, shelvesIn(room.id), [{ x: Math.round(room.width * 5) / 10, z: Math.round(room.depth * 5) / 10 }]);
    if (!spot) return toast('Im Raum ist kein Platz für ein weiteres Regal.', true);
    const payload = { name, ...spot, rotation: 0, width: 2, levels: [4, 4, 4], room_id: room.id };
    let created = null;
    if (await attempt(async () => { created = await api('/api/shelves', { method: 'POST', body: payload }); })) {
      editor.selected = { type: 'shelf', id: created.id };
      toast(`Regal ${name} angelegt. Zieh es an seinen Platz.`);
    }
    editor.refresh();
  }

  // Neue Wand quer durch die Raummitte
  async function addWall() {
    const room = activeRoom();
    if (!room) return;
    const half = Math.min(1.5, room.width / 4);
    const x = Math.round(room.width * 5) / 10;
    const z = Math.round(room.depth * 5) / 10;
    const payload = { room_id: room.id, x1: x - half, z1: z, x2: x + half, z2: z, transparent: false };
    let created = null;
    if (await attempt(async () => { created = await api('/api/walls', { method: 'POST', body: payload }); })) {
      editor.selected = { type: 'wall', id: created.id };
      toast('Wand angelegt. Zieh sie an ihren Platz.');
    }
    editor.refresh();
  }

  async function openPreview() {
    try {
      const { createRoom3D } = await import('../room3d.js');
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
  editor.draw();
  return () => { alive = false; closePreview(); };
}
