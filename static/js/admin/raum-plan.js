// Raum-Editor: Grundriss von oben. Regale und Wände lassen sich verschieben, beim gewählten Stück auch an den Enden ziehen.
import { api, attempt, h, fill, svg, toast, shelvesIn } from '../core.js';
import { bounds, placeProblem, snapMove } from '../layout.js';
import { activeRoom } from './shared.js';
import { SHELF, WALL, shelfPayload, wallPayload, roomWalls, neighbours } from './raum-modell.js';

const round2 = (value) => Math.round(value * 100) / 100;
// Auf 10 cm gerundet und zwischen 0 und max gehalten
const snap = (value, max) => Math.round(Math.max(0, Math.min(max, value)) * 10) / 10;
const handles = (chosen) => (chosen ? [svg('circle', { class: 'handle', r: 0.16 }), svg('circle', { class: 'handle', r: 0.16 })] : []);

// Hängt Ziehen an mehrere Griffe: parts ist eine Liste aus [Element, Kennung des Griffs]
function onDrag(parts, { start, move, finish }) {
  parts.forEach(([element, part]) => {
    if (!element) return;
    element.addEventListener('pointerdown', (event) => start(event, part));
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', finish);
    element.addEventListener('pointercancel', finish);
  });
}

// Zeichnet den Grundriss des gewählten Raums neu. editor: Auswahl und Neuzeichnen, siehe tabLager() in raeume.js
export function drawPlan(host, editor) {
  const room = activeRoom();
  if (!room) return fill(host);
  const plan = svg('svg', { class: 'plan', viewBox: `0 0 ${room.width} ${room.depth}`, role: 'img', 'aria-label': `Grundriss von ${room.name} von oben` });
  for (let x = 1; x < room.width; x++) plan.append(svg('line', { class: 'grid-line', x1: x, y1: 0, x2: x, y2: room.depth }));
  for (let z = 1; z < room.depth; z++) plan.append(svg('line', { class: 'grid-line', x1: 0, y1: z, x2: room.width, y2: z }));
  const guides = svg('g', { class: 'guides' });
  const status = h('p', { class: 'plan-status', role: 'status' });
  // Regale, die schon ungültig stehen (ältere Daten, verkleinerter Raum), nennt die Zeile unter dem Grundriss
  const standing = () => shelvesIn(room.id).map((shelf) => placeProblem(shelf, room, neighbours(shelf))).filter(Boolean);
  // Was Regale und Wände vom Grundriss brauchen
  const view = {
    room,
    editor,
    // Mausposition in Metern im Raum
    point: (event) => new DOMPoint(event.clientX, event.clientY).matrixTransform(plan.getScreenCTM().inverse()),
    markSelected: (node) => plan.querySelectorAll('.shelf, .wall-group').forEach((other) => other.classList.toggle('selected', other === node)),
    showGuides: (lines) => fill(guides, lines.map((line) => svg('line', { x1: line.x1, y1: line.z1, x2: line.x2, y2: line.z2 }))),
    showStatus: (problem) => { status.textContent = problem ? `${problem}. So wird es nicht gespeichert.` : standing().length ? `${standing()[0]}. Bitte verschieben.` : ''; },
  };
  shelvesIn(room.id).forEach((shelf) => plan.append(shelfShape(shelf, view)));
  roomWalls().forEach((wall) => plan.append(wallShape(wall, view)));
  plan.append(guides);
  view.showStatus(null);
  fill(host, plan, status);
}

// Regal im Grundriss: ganzes Regal verschieben, beim gewählten Regal an den Enden länger oder kürzer ziehen
function shelfShape(shelf, { room, editor, point, markSelected, showGuides, showStatus }) {
  const chosen = editor.isSelected('shelf', shelf.id);
  const others = neighbours(shelf);
  const rect = svg('rect', { y: -SHELF.depth / 2, height: SHELF.depth, rx: 0.03 });
  const front = svg('line', { class: 'front', y1: SHELF.depth / 2, y2: SHELF.depth / 2 });
  const ends = handles(chosen);
  const group = svg('g', { class: 'shelf' + (chosen ? ' selected' : '') }, rect, front,
    svg('text', { transform: `rotate(${-shelf.rotation})` }, shelf.name), ends);
  // Überträgt Lage und Länge auf die Zeichnung und meldet, was an der Position nicht geht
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
  place();

  // Ganzes Regal: im Raster von 10 cm, bleibt ganz im Raum und rastet an den Nachbarn ein (mit Alt-Taste nicht)
  const moveWhole = (origin, dx, dz, free) => {
    const box = bounds({ ...shelf, x: 0, z: 0 });
    const within = (value, low, high) => (low > high ? value : Math.max(low, Math.min(high, value)));
    shelf.x = round2(within(snap(origin.x + dx, room.width), -box.minX, room.width - box.maxX));
    shelf.z = round2(within(snap(origin.z + dz, room.depth), -box.minZ, room.depth - box.maxZ));
    const snapped = free ? { dx: 0, dz: 0, guides: [] } : snapMove(shelf, others, room);
    shelf.x = round2(shelf.x + snapped.dx);
    shelf.z = round2(shelf.z + snapped.dz);
    showGuides(snapped.guides);
  };
  // Ein Ende: nur das gezogene Ende bewegt sich, das andere bleibt stehen (side ist -1 oder 1)
  const moveEnd = (origin, dx, dz, side) => {
    const angle = shelf.rotation * Math.PI / 180;
    const along = dx * Math.cos(angle) + dz * Math.sin(angle);
    const width = Math.round(Math.max(SHELF.minWidth, Math.min(SHELF.maxWidth, origin.width + side * along)) * 10) / 10;
    const shift = side * (width - origin.width) / 2;
    shelf.width = width;
    shelf.x = round2(origin.x + Math.cos(angle) * shift);
    shelf.z = round2(origin.z + Math.sin(angle) * shift);
  };

  let drag = null;
  onDrag([[group, 0], [ends[0], -1], [ends[1], 1]], {
    start(event, side) {
      event.stopPropagation();
      drag = { side, start: point(event), origin: { x: shelf.x, z: shelf.z, width: shelf.width }, moved: false, problem: null };
      event.currentTarget.setPointerCapture(event.pointerId);
      if (!chosen) { editor.selected = { type: 'shelf', id: shelf.id }; markSelected(group); editor.drawPanel(); }
    },
    move(event) {
      if (!drag) return;
      const now = point(event);
      const dx = now.x - drag.start.x;
      const dz = now.y - drag.start.y;
      const origin = drag.origin;
      if (drag.side) moveEnd(origin, dx, dz, drag.side);
      else moveWhole(origin, dx, dz, event.altKey);
      drag.moved = drag.moved || shelf.x !== origin.x || shelf.z !== origin.z || shelf.width !== origin.width;
      drag.problem = place();
      showStatus(drag.problem);
    },
    async finish() {
      if (!drag) return;
      const { moved, problem, origin } = drag;
      drag = null;
      showGuides([]);
      if (!moved) { if (!chosen) editor.drawPlan(); return; }
      if (problem) {
        // Ungültige Position: zurück an den alten Platz, nichts speichern
        Object.assign(shelf, origin);
        toast(`${problem}. Die Position wurde nicht gespeichert.`, true);
        return editor.drawPlan();
      }
      await attempt(() => api(`/api/shelves/${shelf.id}`, { method: 'PUT', body: shelfPayload(shelf) }));
      editor.refresh();
    },
  });
  return group;
}

// Wand im Grundriss: ganze Wand verschieben, bei der gewählten Wand zusätzlich die Endpunkte
function wallShape(wall, { room, editor, point, markSelected }) {
  const chosen = editor.isSelected('wall', wall.id);
  const hit = svg('line', { class: 'wall-hit', 'stroke-width': 0.4 });
  const line = svg('line', { class: 'wall' + (wall.transparent ? ' transparent' : ''), 'stroke-width': WALL.thickness });
  const ends = handles(chosen);
  const group = svg('g', { class: 'wall-group' + (chosen ? ' selected' : '') }, line, hit, ends);
  const place = () => {
    for (const element of [hit, line]) { element.setAttribute('x1', wall.x1); element.setAttribute('y1', wall.z1); element.setAttribute('x2', wall.x2); element.setAttribute('y2', wall.z2); }
    ends[0]?.setAttribute('cx', wall.x1); ends[0]?.setAttribute('cy', wall.z1);
    ends[1]?.setAttribute('cx', wall.x2); ends[1]?.setAttribute('cy', wall.z2);
  };
  place();

  let drag = null;
  // part: 'all' = ganze Wand, 'a' = Anfang, 'b' = Ende
  onDrag([[hit, 'all'], [ends[0], 'a'], [ends[1], 'b']], {
    start(event, part) {
      event.stopPropagation();
      drag = { part, start: point(event), origin: { ...wall }, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
      if (!chosen) { editor.selected = { type: 'wall', id: wall.id }; markSelected(group); editor.drawPanel(); }
    },
    move(event) {
      if (!drag) return;
      const now = point(event);
      const dx = now.x - drag.start.x;
      const dz = now.y - drag.start.y;
      const origin = drag.origin;
      if (drag.part !== 'b') { wall.x1 = snap(origin.x1 + dx, room.width); wall.z1 = snap(origin.z1 + dz, room.depth); }
      if (drag.part !== 'a') { wall.x2 = snap(origin.x2 + dx, room.width); wall.z2 = snap(origin.z2 + dz, room.depth); }
      drag.moved = drag.moved || wall.x1 !== origin.x1 || wall.z1 !== origin.z1 || wall.x2 !== origin.x2 || wall.z2 !== origin.z2;
      place();
    },
    async finish() {
      if (!drag) return;
      const moved = drag.moved;
      drag = null;
      if (!moved) { if (!chosen) editor.drawPlan(); return; }
      await attempt(() => api(`/api/walls/${wall.id}`, { method: 'PUT', body: wallPayload(wall) }));
      editor.refresh();
    },
  });
  return group;
}
