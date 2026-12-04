// 3D-Ansicht des Lagerraums mit Three.js: frei drehbar, Zoom, Klick auf eine Kiste.
// Ein Tipp auf ein Regal fährt die Kamera heran (Regal von vorn, Kisten mit Nummer), Regale vor
// markierten Kisten oder vor dem gewählten Regal werden halbtransparent.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { S, byId, shelvesIn, levelsOf } from './core.js';

// Tiefe und Höhe gelten für alle Regale, die Länge (shelf.width) und die Zahl der Reihen sind je Regal einstellbar
export const SHELF = { depth: 0.6, height: 1.8 };
const BOTTOM = 0.06; // Höhe des untersten Bodens
export const WALL = { thickness: 0.12, height: 2.4 };

export function createRoom3D(container, { onBoxClick, onFocusChange, roomId } = {}) {
  const currentRoom = () => byId(S.rooms, roomId) ?? { width: 10, depth: 8 };
  const css = getComputedStyle(document.documentElement);
  const color = (name) => new THREE.Color(css.getPropertyValue(name).trim());

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.minDistance = 0.8;
  controls.maxDistance = 80;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9099, 2.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(6, 14, 9);
  scene.add(sun);

  const materials = {
    floor: new THREE.MeshLambertMaterial({ color: color('--room-floor') }),
    frame: new THREE.MeshLambertMaterial({ color: color('--room-frame') }),
    box: new THREE.MeshLambertMaterial({ color: color('--room-box') }),
    mark: new THREE.MeshLambertMaterial({ color: color('--mark'), emissive: color('--mark'), emissiveIntensity: 0.35 }),
    edge: new THREE.LineBasicMaterial({ color: color('--room-frame') }),
    wall: new THREE.MeshLambertMaterial({ color: color('--room-wall') }),
    // Transparente Wand: nur angedeutet, schreibt keine Tiefe, damit Regale dahinter sichtbar und anklickbar bleiben
    glass: new THREE.MeshLambertMaterial({ color: color('--room-wall'), transparent: true, opacity: 0.18, depthWrite: false }),
    // Regal, das den Blick auf eine markierte Kiste oder das gewählte Regal verdeckt
    ghostFrame: new THREE.MeshLambertMaterial({ color: color('--room-frame'), transparent: true, opacity: 0.12, depthWrite: false }),
    ghostBox: new THREE.MeshLambertMaterial({ color: color('--room-box'), transparent: true, opacity: 0.12, depthWrite: false }),
    ghostEdge: new THREE.LineBasicMaterial({ color: color('--room-frame'), transparent: true, opacity: 0.22 }),
  };
  const labelColor = css.getPropertyValue('--ink').trim();
  const markLabelColor = css.getPropertyValue('--mark-ink').trim();

  let world = new THREE.Group();
  let boxMeshes = [];
  let solidWalls = [];
  let entries = []; // je Regal: Gruppe, Maße, Teile und ob es gerade halbtransparent ist
  let focus = null; // herangezoomtes Regal
  let marks = new Set();
  const draw = () => { if (updateGhosts()) applyLook(); renderer.render(scene, camera); };

  function part(width, height, depth, x, y, z, material) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, z);
    return mesh;
  }

  function label(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 128;
    const context = canvas.getContext('2d');
    context.font = '700 84px Atkinson, system-ui, sans-serif';
    context.textAlign = 'center'; context.textBaseline = 'middle';
    context.fillStyle = labelColor;
    context.fillText(text, 128, 68, 240);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false }));
    sprite.scale.set(0.9, 0.45, 1);
    sprite.renderOrder = 10;
    return sprite;
  }

  function buildShelf(shelf) {
    const group = new THREE.Group();
    const entry = { shelf, group, frames: [], boxes: [], ghost: false };
    const frame = (mesh) => { entry.frames.push(mesh); group.add(mesh); };
    const levels = levelsOf(shelf);
    // Bis 3 Reihen wächst das Regal mit: 1 Reihe = ein Drittel der Höhe, 2 Reihen = zwei Drittel, ab 3 die volle Höhe
    const height = SHELF.height * Math.min(levels.length, 3) / 3;
    const { depth } = SHELF;
    const width = shelf.width;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      frame(part(0.05, height, 0.05, sx * (width / 2 - 0.025), height / 2, sz * (depth / 2 - 0.025), materials.frame));
    }
    // Reihen teilen sich die Höhe gleichmäßig, Reihe 1 ist unten
    const rowHeight = (height - BOTTOM) / levels.length;
    const boxHeight = Math.min(rowHeight * 0.72, 0.45);
    levels.forEach((count, index) => {
      const boardY = BOTTOM + index * rowHeight;
      frame(part(width, 0.03, depth, 0, boardY, 0, materials.frame));
      const boxes = S.boxes.filter((box) => box.shelf_id === shelf.id && box.level === index + 1);
      // Die Kisten füllen die Reihe komplett und teilen sich die Breite gleichmäßig
      const cell = (width - 0.1) / Math.max(1, count);
      const boxWidth = cell - 0.03;
      boxes.forEach((box) => {
        const x = -(width - 0.1) / 2 + cell * (box.slot - 0.5);
        const mesh = part(boxWidth, boxHeight, depth - 0.1, x, boardY + 0.015 + boxHeight / 2, 0, materials.box);
        mesh.userData.boxId = box.id;
        mesh.userData.entry = entry;
        mesh.userData.text = `${shelf.name}-${box.level}-${box.slot}`;
        mesh.userData.edge = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), materials.edge);
        mesh.add(mesh.userData.edge);
        group.add(mesh);
        boxMeshes.push(mesh);
        entry.boxes.push(mesh);
      });
    });
    const name = label(shelf.name);
    name.position.set(0, height + 0.32, 0);
    name.userData.entry = entry;
    group.add(name);
    group.position.set(shelf.x, 0, shelf.z);
    group.rotation.y = -THREE.MathUtils.degToRad(shelf.rotation);
    group.updateMatrixWorld(true);
    entry.name = name;
    entry.height = height;
    entry.hull = new THREE.Box3(new THREE.Vector3(-width / 2, 0, -depth / 2), new THREE.Vector3(width / 2, height, depth / 2));
    entry.inverse = group.matrixWorld.clone().invert();
    entries.push(entry);
    return group;
  }

  function buildWall(wall) {
    const length = Math.hypot(wall.x2 - wall.x1, wall.z2 - wall.z1);
    const mesh = part(length, WALL.height, WALL.thickness, (wall.x1 + wall.x2) / 2, WALL.height / 2, (wall.z1 + wall.z2) / 2, wall.transparent ? materials.glass : materials.wall);
    mesh.rotation.y = -Math.atan2(wall.z2 - wall.z1, wall.x2 - wall.x1);
    if (wall.transparent) mesh.renderOrder = 5;
    else solidWalls.push(mesh);
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), materials.edge));
    return mesh;
  }

  function clearWorld() {
    world.traverse((object) => {
      object.geometry?.dispose();
      if (object.isSprite || object.userData.boxLabel) { object.material.map.dispose(); object.material.dispose(); }
    });
    scene.remove(world);
  }

  // Baut den Raum aus dem aktuellen Stand neu auf (auch nach Änderungen im Raum-Editor)
  function rebuild() {
    clearWorld();
    world = new THREE.Group();
    boxMeshes = [];
    solidWalls = [];
    entries = [];
    const focusedShelf = focus?.shelf.id;
    const { width, depth } = currentRoom();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), materials.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(width / 2, 0, depth / 2);
    world.add(floor);
    const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(width, 0.02, depth)), materials.edge);
    outline.position.set(width / 2, 0.01, depth / 2);
    world.add(outline);
    shelvesIn(roomId).forEach((shelf) => world.add(buildShelf(shelf)));
    S.walls.filter((wall) => wall.room_id === roomId).forEach((wall) => world.add(buildWall(wall)));
    scene.add(world);
    // Das herangezoomte Regal bleibt gewählt, solange es noch existiert
    focus = entries.find((entry) => entry.shelf.id === focusedShelf) ?? null;
    if (focusedShelf != null && !focus) { touched = false; onFocusChange?.(false); }
    applyMarks();
  }

  function applyMarks() {
    updateGhosts();
    applyLook();
    labelBoxes();
    draw();
  }

  // Materialien nach Zustand: markierte Kisten bleiben immer deckend grün
  function applyLook() {
    for (const entry of entries) {
      for (const mesh of entry.frames) mesh.material = entry.ghost ? materials.ghostFrame : materials.frame;
      for (const mesh of entry.boxes) {
        const marked = marks.has(mesh.userData.boxId);
        mesh.material = marked ? materials.mark : entry.ghost ? materials.ghostBox : materials.box;
        mesh.userData.edge.material = entry.ghost && !marked ? materials.ghostEdge : materials.edge;
      }
      entry.name.material.opacity = entry.ghost ? 0.3 : 1;
    }
  }

  // Ein Regal wird halbtransparent, wenn es zwischen Kamera und einer markierten Kiste
  // oder dem herangezoomten Regal steht. Gibt zurück, ob sich etwas geändert hat.
  const ray = new THREE.Ray();
  const hitPoint = new THREE.Vector3();
  function hullHit(entry, origin, direction) {
    ray.set(origin, direction).applyMatrix4(entry.inverse);
    return ray.intersectBox(entry.hull, hitPoint) ? hitPoint.distanceTo(ray.origin) : null;
  }
  function updateGhosts() {
    const targets = boxMeshes.filter((mesh) => marks.has(mesh.userData.boxId))
      .map((mesh) => ({ entry: mesh.userData.entry, point: mesh.getWorldPosition(new THREE.Vector3()) }));
    if (focus) {
      for (const x of [-0.45, 0, 0.45]) {
        targets.push({ entry: focus, point: focus.group.localToWorld(new THREE.Vector3(x * focus.shelf.width, focus.height / 2, 0)) });
      }
    }
    const direction = new THREE.Vector3();
    let changed = false;
    for (const entry of entries) {
      const ghost = entry !== focus && targets.some((target) => {
        if (target.entry === entry) return false;
        const distance = direction.subVectors(target.point, camera.position).length();
        const hit = hullHit(entry, camera.position, direction.normalize());
        return hit != null && hit < distance - 0.05;
      });
      if (ghost !== entry.ghost) { entry.ghost = ghost; changed = true; }
    }
    return changed;
  }

  // Kistennummern auf der Vorderseite, nur am herangezoomten Regal (zum Abgleich mit dem Etikett)
  function labelBoxes() {
    for (const mesh of boxMeshes) {
      const old = mesh.userData.label;
      if (!old) continue;
      mesh.remove(old);
      old.geometry.dispose(); old.material.map.dispose(); old.material.dispose();
      mesh.userData.label = null;
    }
    if (!focus) return;
    for (const mesh of focus.boxes) {
      const { width, height, depth } = mesh.geometry.parameters;
      const canvas = document.createElement('canvas');
      canvas.width = 256; canvas.height = 96;
      const context = canvas.getContext('2d');
      context.font = '700 60px Atkinson, system-ui, sans-serif';
      context.textAlign = 'center'; context.textBaseline = 'middle';
      context.fillStyle = marks.has(mesh.userData.boxId) ? markLabelColor : labelColor;
      context.fillText(mesh.userData.text, 128, 52, 244);
      const labelWidth = Math.min(width * 0.92, height * 0.8 * (256 / 96));
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(labelWidth, labelWidth * (96 / 256)),
        new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }));
      plane.position.set(0, 0, depth / 2 + 0.004);
      plane.userData.boxLabel = true;
      plane.renderOrder = 8;
      mesh.add(plane);
      mesh.userData.label = plane;
    }
  }

  // ---------- Kamerafahrten ----------
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let flight = 0;
  function flyTo(position, target) {
    cancelAnimationFrame(flight);
    if (reducedMotion) {
      camera.position.copy(position); controls.target.copy(target); controls.update(); draw();
      return;
    }
    const fromPosition = camera.position.clone();
    const fromTarget = controls.target.clone();
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / 450);
      const eased = 1 - (1 - t) ** 3;
      camera.position.lerpVectors(fromPosition, position, eased);
      controls.target.lerpVectors(fromTarget, target, eased);
      controls.update();
      draw();
      if (t < 1) flight = requestAnimationFrame(step);
    };
    flight = requestAnimationFrame(step);
  }

  // Blick von vorn auf ein Regal. centre und span (in Metern entlang des Regals) wählen den Ausschnitt.
  function frontPose(entry, centre = 0, span = entry.shelf.width) {
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const tanH = tanV * camera.aspect;
    // Bildausschnitt: oben Platz für den Regalnamen, unten für den Bedienhinweis
    const top = entry.height + 0.55;
    const bottom = -0.3;
    const middle = (top + bottom) / 2;
    const distance = Math.max((span / 2 + 0.12) / tanH, ((top - bottom) / 2 + 0.05) / tanV) + SHELF.depth / 2;
    const lift = THREE.MathUtils.degToRad(6);
    return {
      target: entry.group.localToWorld(new THREE.Vector3(centre, middle, 0)),
      position: entry.group.localToWorld(new THREE.Vector3(centre, middle + distance * Math.sin(lift), distance * Math.cos(lift))),
    };
  }
  let focusView = null; // Ausschnitt des herangezoomten Regals, für Größenänderungen
  function focusOn(entry, centre, span, animate = true) {
    const changed = focus !== entry;
    focus = entry;
    focusView = { centre, span };
    touched = true;
    if (changed) { applyMarks(); onFocusChange?.(true); }
    const pose = frontPose(entry, centre, span);
    if (animate) flyTo(pose.position, pose.target);
    else { camera.position.copy(pose.position); controls.target.copy(pose.target); controls.update(); draw(); }
  }
  function focusBox(boxId) {
    const mesh = boxMeshes.find((entry) => entry.userData.boxId === boxId);
    if (!mesh) return false;
    const entry = mesh.userData.entry;
    // Ausschnitt um die Kiste, bei langen Regalen höchstens 1,6 m breit
    const span = Math.min(entry.shelf.width, 1.6);
    const limit = (entry.shelf.width - span) / 2;
    focusOn(entry, Math.max(-limit, Math.min(limit, mesh.position.x)), span);
    return true;
  }
  function showRoom() {
    if (!focus) return;
    focus = null;
    focusView = null;
    touched = false;
    applyMarks();
    onFocusChange?.(false);
    const pose = roomPose();
    controls.maxDistance = pose.distance * 2.5;
    flyTo(pose.position, pose.target);
  }

  // Stellt die Kamera so, dass der ganze Raum das Bild füllt (auch im Hochformat):
  // Die Ecken des Raums werden projiziert, dann Abstand und Bildmitte nachgeführt.
  function roomPose() {
    const { width, depth } = currentRoom();
    const top = SHELF.height;
    const corners = [0, width].flatMap((x) => [0, top].flatMap((y) => [0, depth].map((z) => new THREE.Vector3(x, y, z))));
    const tilt = THREE.MathUtils.degToRad(48);
    const direction = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
    const target = new THREE.Vector3(width / 2, top / 2, depth / 2);
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const up = new THREE.Vector3();
    const point = new THREE.Vector3();
    let distance = Math.max(width, depth) * 1.5;
    for (let step = 0; step < 6; step++) {
      camera.position.copy(target).addScaledVector(direction, distance);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const corner of corners) {
        point.copy(corner).project(camera);
        minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
        minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
      }
      // senkrecht mittig setzen, dann so weit heran, dass der Raum 94 % der Breite oder 84 % der Höhe füllt
      // (oben und unten bleibt Platz für Regalnamen und den Bedienhinweis)
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      target.addScaledVector(up, ((minY + maxY) / 2) * distance * tanV);
      distance *= Math.max(Math.max(-minX, maxX) / 0.94, (maxY - minY) / 2 / 0.84);
    }
    return { target, position: target.clone().addScaledVector(direction, distance), distance };
  }
  function resetCamera() {
    cancelAnimationFrame(flight);
    const pose = roomPose();
    controls.target.copy(pose.target);
    camera.position.copy(pose.position);
    controls.maxDistance = pose.distance * 2.5;
    controls.update();
    draw();
  }
  let touched = false;
  controls.addEventListener('start', () => { touched = true; cancelAnimationFrame(flight); });

  // Tippen von Ziehen unterscheiden, damit Drehen keine Kiste öffnet
  let down = null;
  const pointer = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', (event) => { down = { x: event.clientX, y: event.clientY }; });
  // Ausgewertet wird erst beim „click“, nicht schon beim Loslassen: Nach einem Fingertipp schickt der Browser den Klick
  // hinterher. Öffnet sich die Kiste schon beim Loslassen, trifft dieser Klick die Abdunklung des Blatts und schließt es sofort.
  let tap = null;
  canvas.addEventListener('pointerup', (event) => {
    // Finger wackeln beim Tippen mehr als die Maus
    const slop = event.pointerType === 'mouse' ? 6 : 12;
    tap = down && Math.hypot(event.clientX - down.x, event.clientY - down.y) <= slop ? { x: event.clientX, y: event.clientY } : null;
    down = null;
  });
  canvas.addEventListener('pointercancel', () => { down = null; tap = null; });
  canvas.addEventListener('click', () => {
    if (!tap) return;
    const at = tap;
    tap = null;
    const rect = canvas.getBoundingClientRect();
    pointer.set(((at.x - rect.left) / rect.width) * 2 - 1, -((at.y - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    // Kisten in halbtransparenten Regalen lassen den Tipp durch, außer sie sind markiert
    const pickable = boxMeshes.filter((mesh) => !mesh.userData.entry.ghost || marks.has(mesh.userData.boxId));
    const hit = raycaster.intersectObjects([...pickable, ...solidWalls], false)[0];
    // Regal getroffen (Rahmen, Böden, freier Platz im Regal oder der Regalname), aber keine Kiste davor
    let shelfHit = null;
    for (const entry of entries) {
      if (entry.ghost) continue;
      const distance = hullHit(entry, raycaster.ray.origin, raycaster.ray.direction);
      if (distance != null && (!shelfHit || distance < shelfHit.distance)) shelfHit = { entry, distance };
    }
    const nameHit = raycaster.intersectObjects(entries.filter((entry) => !entry.ghost).map((entry) => entry.name), false)[0];
    if (nameHit && (!hit || nameHit.distance < hit.distance)) return focusOn(nameHit.object.userData.entry, 0, nameHit.object.userData.entry.shelf.width);
    const boxEntry = hit?.object.userData.boxId ? hit.object.userData.entry : null;
    if (boxEntry && (!shelfHit || shelfHit.entry === boxEntry || hit.distance <= shelfHit.distance)) return onBoxClick?.(hit.object.userData.boxId);
    if (shelfHit && (!hit || shelfHit.distance < hit.distance)) focusOn(shelfHit.entry, 0, shelfHit.entry.shelf.width);
  });

  const observer = new ResizeObserver(() => {
    const { clientWidth, clientHeight } = container;
    if (!clientWidth || !clientHeight) return;
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    if (focus) focusOn(focus, focusView.centre, focusView.span, false);
    else if (touched) draw();
    else resetCamera();
  });
  observer.observe(container);
  controls.addEventListener('change', draw);

  rebuild();
  resetCamera();
  let disposed = false;
  document.fonts?.ready.then(() => { if (!disposed) rebuild(); });

  return {
    setMarks(next) { marks = next; applyMarks(); },
    rebuild() { rebuild(); if (!touched) resetCamera(); },
    resetCamera,
    focusBox,
    showRoom,
    dispose() {
      disposed = true;
      cancelAnimationFrame(flight);
      observer.disconnect();
      controls.dispose();
      clearWorld();
      Object.values(materials).forEach((material) => material.dispose());
      renderer.dispose();
      canvas.remove();
    },
  };
}
