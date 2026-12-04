// Raumansicht mit Raumauswahl und Umschalter 3D/2D, gemeinsam genutzt beim Raussuchen und bei der Rückgabe.
import { S, h, fill, toast, picker, byId, boxRoomId, roomAllowed } from './core.js';
import { createRoom2D } from './room2d.js';

const savedMode = () => { try { return localStorage.getItem('lager.ansicht') || '3d'; } catch { return '3d'; } };

// fixedRoom: Raum wird von außen über setRoom() bestimmt (z. B. im Artikelformular), ohne eigene Raumauswahl
export function roomStage({ onBoxClick, roomId: initialRoom = null, fixedRoom = false }) {
  let mode = savedMode();
  let roomId = initialRoom ?? (S.rooms.find((entry) => roomAllowed(entry.id)) ?? S.rooms[0])?.id ?? null;
  let room = null;
  let alive = true;
  let ready = Promise.resolve();
  let marks = new Set();
  const stage = h('div', { class: 'stage' });
  const hint = h('div', { class: 'stage-hint' });
  // Nur in 3D, solange ein Regal herangezoomt ist
  const back = h('button', { class: 'btn ghost compact stage-back', type: 'button', hidden: true, onclick: () => room?.showRoom?.() }, 'Ganzer Raum');
  const setFocused = (state) => { back.hidden = !state; hint.textContent = state ? 'Kiste antippen, um sie zu öffnen' : 'Regal antippen zoomt heran, Ziehen dreht'; };
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Ansicht' });
  const roomSelect = picker({ compact: true, label: 'Raum', title: 'Raum wählen', onchange: () => setRoom(Number(roomSelect.value)) });
  const switcher = h('div', { class: 'stage-tools' }, roomSelect, seg);
  const modeButton = (value, label) => h('button', { type: 'button', 'aria-pressed': String(mode === value), onclick: () => { ready = setMode(value); } }, label);
  const markedIn = (id) => [...marks].filter((boxId) => boxRoomId(boxId) === id).length;

  // Raumauswahl nur, wenn es mehrere Räume gibt. Die Anzahl markierter Kisten hilft beim Wechseln.
  // Zur Auswahl stehen Räume mit Freigabe und Räume mit markierten Kisten (z. B. zum Zurückgeben)
  const choices = () => S.rooms.filter((entry) => entry.id === roomId || roomAllowed(entry.id) || markedIn(entry.id));
  function drawRooms() {
    roomSelect.hidden = fixedRoom || choices().length < 2;
    roomSelect.setOptions(choices().map((entry) => {
      const count = markedIn(entry.id);
      return { value: entry.id, label: entry.name + (count ? ` (${count} markiert)` : '') };
    }));
    roomSelect.value = String(roomId);
  }

  function setRoom(next) {
    if (next === roomId) return;
    roomId = next;
    drawRooms();
    ready = setMode(mode);
  }

  async function setMode(next) {
    mode = next;
    try { localStorage.setItem('lager.ansicht', mode); } catch { /* privater Modus */ }
    fill(seg, modeButton('3d', '3D'), modeButton('2d', '2D'));
    room?.dispose();
    room = null;
    fill(stage);
    if (roomId == null) return;
    if (mode === '3d') {
      try {
        const { createRoom3D } = await import('./room3d.js');
        if (!alive || mode !== '3d') return;
        room = createRoom3D(stage, { onBoxClick, onFocusChange: setFocused, roomId });
        setFocused(false);
        stage.append(hint, back);
      } catch (error) {
        console.error(error);
        toast('Die 3D-Ansicht läuft auf diesem Gerät nicht. Es wird die 2D-Ansicht gezeigt.', true);
        return setMode('2d');
      }
    } else {
      room = createRoom2D(stage, { onBoxClick, roomId });
    }
    room.setMarks(marks);
  }
  drawRooms();
  ready = setMode(mode);

  return {
    stage,
    switcher,
    // Hat der gezeigte Raum keine markierten Kisten mehr, wechselt die Ansicht in einen Raum mit Markierungen
    setMarks(next) {
      marks = next;
      if (!byId(S.rooms, roomId)) roomId = S.rooms[0]?.id ?? null;
      const target = fixedRoom || markedIn(roomId) ? roomId : S.rooms.find((entry) => markedIn(entry.id))?.id ?? roomId;
      drawRooms();
      if (target !== roomId) setRoom(target);
      else room?.setMarks(marks);
    },
    setRoom(next) { if (byId(S.rooms, next)) setRoom(next); },
    // Zeigt, wo eine Kiste steht: 3D fährt die Kamera vor das Regal, 2D blättert zur Kiste. Geöffnet wird sie nicht.
    async focusBox(boxId) {
      const target = boxRoomId(boxId);
      if (target == null) return;
      if (target !== roomId) setRoom(target);
      await ready;
      if (!alive) return;
      room?.focusBox?.(boxId);
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (mode === '3d') stage.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
    },
    dispose() { alive = false; room?.dispose(); room = null; },
  };
}
