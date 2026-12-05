// Raum-Editor: Maße und kleine Helfer rund um Regale und Wände, ohne Oberfläche.
import { S, levelsOf } from '../core.js';
import { activeRoom } from './shared.js';

export const SHELF = { depth: 0.6, minWidth: 0.5, maxWidth: 8 }; // Tiefe wie in room3d.js, Länge je Regal
export const WALL = { thickness: 0.12 }; // wie in room3d.js

// Was der Server beim Speichern erwartet
export const shelfPayload = (shelf, levels = levelsOf(shelf)) => ({ name: shelf.name, x: shelf.x, z: shelf.z, rotation: shelf.rotation, width: shelf.width, levels });
export const wallPayload = (wall) => ({ room_id: wall.room_id, x1: wall.x1, z1: wall.z1, x2: wall.x2, z2: wall.z2, transparent: Boolean(wall.transparent) });

export const roomWalls = () => S.walls.filter((wall) => wall.room_id === activeRoom()?.id);
// Die anderen Regale im selben Raum
export const neighbours = (shelf) => S.shelves.filter((other) => other.room_id === shelf.room_id && other.id !== shelf.id);
// Nächster freier Buchstabe; Regalnamen sind raumübergreifend eindeutig
export const nextShelfName = () => {
  const used = new Set(S.shelves.map((shelf) => shelf.name));
  return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((letter) => !used.has(letter)) || `R${S.shelves.length + 1}`;
};
