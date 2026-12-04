// 2D-Ansicht: jedes Regal von vorn, Reihe 1 unten, Kisten von links nach rechts.
import { S, h, fill, shelvesIn, levelsOf } from './core.js';

export function shelfFront(shelf, { marks = new Set(), selected = null, onBoxClick } = {}) {
  const levels = levelsOf(shelf).map((_, index) => index + 1).reverse().map((level) => h('div', { class: 'rack-level' },
    S.boxes.filter((box) => box.shelf_id === shelf.id && box.level === level).map((box) => h('button', {
      type: 'button',
      'data-box': String(box.id),
      class: 'crate' + (marks.has(box.id) ? ' mark' : '') + (selected === box.id ? ' selected' : ''),
      'aria-label': `Kiste ${shelf.name}-${box.level}-${box.slot}` + (marks.has(box.id) ? ', markiert' : ''),
      onclick: () => onBoxClick?.(box.id),
    }, String(box.slot)))));
  return h('div', {}, h('div', { class: 'rack-name' }, `Regal ${shelf.name}`), h('div', { class: 'rack' }, levels));
}

export function createRoom2D(container, { onBoxClick, roomId } = {}) {
  let marks = new Set();
  let showAll = false;
  let shown = null; // über focusBox gezeigte Kiste, bekommt einen Rahmen
  const grid = h('div', { class: 'racks' });
  const more = h('p', { style: 'margin-top:1.25rem' });
  container.classList.add('flat');
  container.append(grid, more);
  const draw = () => {
    const hasMark = (shelf) => S.boxes.some((box) => box.shelf_id === shelf.id && marks.has(box.id));
    // Solange Kisten markiert sind, zuerst nur die betroffenen Regale zeigen
    const all = shelvesIn(roomId);
    const marked = all.filter(hasMark);
    const focused = marked.length > 0 && !showAll;
    const shelves = focused ? marked : [...all].sort((a, b) => hasMark(b) - hasMark(a));
    fill(grid, shelves.map((shelf) => shelfFront(shelf, { marks, selected: shown, onBoxClick })));
    fill(more, marked.length && marked.length < all.length
      ? h('button', { class: 'link', type: 'button', onclick: () => { showAll = !showAll; draw(); } }, focused ? `Alle ${all.length} Regale zeigen` : 'Nur Regale mit markierten Kisten zeigen')
      : null,
    all.length ? null : h('span', { class: 'muted' }, 'In diesem Raum stehen noch keine Regale.'));
  };
  draw();
  return {
    setMarks(next) { marks = next; draw(); },
    // Blättert zur Kiste und setzt den Fokus darauf; zeigt dafür bei Bedarf alle Regale
    focusBox(boxId) {
      shown = boxId;
      draw();
      let crate = grid.querySelector(`[data-box="${boxId}"]`);
      if (!crate) { showAll = true; draw(); crate = grid.querySelector(`[data-box="${boxId}"]`); }
      if (!crate) return false;
      crate.scrollIntoView({ block: 'center', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      crate.focus({ preventScroll: true });
      return true;
    },
    dispose() { container.classList.remove('flat'); grid.remove(); more.remove(); },
  };
}
