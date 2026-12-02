// Geometrie für den Grundriss im Raum-Editor: Regale als gedrehte Rechtecke.
// Prüft, ob ein Regal im Raum liegt und kein anderes überlappt, lässt es beim Verschieben an Kanten
// und Fluchten der Nachbarn einrasten und sucht freie Plätze. Dieselbe Prüfung steht in main.py (check_shelf_place).
export const SHELF_DEPTH = 0.6;
const EPS = 0.005; // Regale dürfen sich berühren
const round2 = (value) => Math.round(value * 100) / 100;

// Ecken eines Regals im Raum (x nach rechts, z nach vorn, Drehung im Uhrzeigersinn von oben)
export function corners(shelf) {
  const angle = shelf.rotation * Math.PI / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const halfWidth = shelf.width / 2;
  const halfDepth = SHELF_DEPTH / 2;
  return [[-halfWidth, -halfDepth], [halfWidth, -halfDepth], [halfWidth, halfDepth], [-halfWidth, halfDepth]]
    .map(([u, v]) => ({ x: shelf.x + u * cos - v * sin, z: shelf.z + u * sin + v * cos }));
}

// Umschließendes, achsenparalleles Rechteck
export function bounds(shelf) {
  const points = corners(shelf);
  const xs = points.map((point) => point.x);
  const zs = points.map((point) => point.z);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

export function insideRoom(shelf, room) {
  const box = bounds(shelf);
  return box.minX >= -EPS && box.minZ >= -EPS && box.maxX <= room.width + EPS && box.maxZ <= room.depth + EPS;
}

// Trennachsen-Test für zwei gedrehte Rechtecke
export function overlaps(a, b) {
  const pointsA = corners(a);
  const pointsB = corners(b);
  for (const shelf of [a, b]) {
    const angle = shelf.rotation * Math.PI / 180;
    for (const [ax, az] of [[Math.cos(angle), Math.sin(angle)], [-Math.sin(angle), Math.cos(angle)]]) {
      const onA = pointsA.map((point) => point.x * ax + point.z * az);
      const onB = pointsB.map((point) => point.x * ax + point.z * az);
      if (Math.max(...onA) <= Math.min(...onB) + EPS || Math.max(...onB) <= Math.min(...onA) + EPS) return false;
    }
  }
  return true;
}

// Warum ein Regal so nicht stehen darf, als Satzanfang; null, wenn alles passt
export function placeProblem(shelf, room, others) {
  if (!insideRoom(shelf, room)) return `Regal ${shelf.name} ragt über den Raum hinaus`;
  const hit = others.find((other) => overlaps(shelf, other));
  return hit ? `Regal ${shelf.name} überlappt mit Regal ${hit.name}` : null;
}

// Einrasten beim Verschieben: Kanten an Kanten (anstoßen oder in einer Flucht) und Mitte an Mitte.
// Gibt die Korrektur und die Hilfslinien zurück.
export function snapMove(shelf, others, room, reach = 0.15) {
  const own = bounds(shelf);
  const targets = others.map((other) => ({ box: bounds(other), x: other.x, z: other.z }));
  const best = (edges, center, edgeTargets, centerTargets) => {
    let found = null;
    const offer = (from, to, target) => { const delta = to - from; if (Math.abs(delta) <= reach && (!found || Math.abs(delta) < Math.abs(found.delta))) found = { delta, at: to, target }; };
    edges.forEach((edge) => edgeTargets.forEach(([value, target]) => offer(edge, value, target)));
    centerTargets.forEach(([value, target]) => offer(center, value, target));
    return found;
  };
  const snapX = best([own.minX, own.maxX], shelf.x,
    [[0, null], [room.width, null], ...targets.flatMap((target) => [[target.box.minX, target], [target.box.maxX, target]])], targets.map((target) => [target.x, target]));
  const snapZ = best([own.minZ, own.maxZ], shelf.z,
    [[0, null], [room.depth, null], ...targets.flatMap((target) => [[target.box.minZ, target], [target.box.maxZ, target]])], targets.map((target) => [target.z, target]));
  const dx = snapX?.delta ?? 0;
  const dz = snapZ?.delta ?? 0;
  const moved = { minX: own.minX + dx, maxX: own.maxX + dx, minZ: own.minZ + dz, maxZ: own.maxZ + dz };
  const guides = [];
  if (snapX?.target) guides.push({ x1: snapX.at, x2: snapX.at, z1: Math.min(moved.minZ, snapX.target.box.minZ) - 0.2, z2: Math.max(moved.maxZ, snapX.target.box.maxZ) + 0.2 });
  if (snapZ?.target) guides.push({ z1: snapZ.at, z2: snapZ.at, x1: Math.min(moved.minX, snapZ.target.box.minX) - 0.2, x2: Math.max(moved.maxX, snapZ.target.box.maxX) + 0.2 });
  return { dx, dz, guides };
}

// Freier Platz für ein Regal: erst die Wunschplätze, dann der freie Rasterpunkt, der dem ersten Wunsch am nächsten liegt
export function freeSpot(shape, room, others, wishes) {
  const fits = (spot) => { const shelf = { ...shape, x: round2(spot.x), z: round2(spot.z) }; return insideRoom(shelf, room) && !others.some((other) => overlaps(shelf, other)) ? { x: shelf.x, z: shelf.z } : null; };
  for (const wish of wishes) { const spot = fits(wish); if (spot) return spot; }
  const spots = [];
  for (let x = 0; x <= room.width + EPS; x += 0.1) for (let z = 0; z <= room.depth + EPS; z += 0.1) spots.push({ x, z });
  const [near] = wishes;
  spots.sort((a, b) => Math.hypot(a.x - near.x, a.z - near.z) - Math.hypot(b.x - near.x, b.z - near.z));
  for (const candidate of spots) { const spot = fits(candidate); if (spot) return spot; }
  return null;
}
