// 3D-Ansicht des Lagerraums mit Three.js: frei drehbar, Zoom, Klick auf eine Kiste.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { S, byId, shelvesIn, levelsOf } from './core.js';

// Tiefe und Höhe gelten für alle Regale, die Länge (shelf.width) und die Zahl der Reihen sind je Regal einstellbar
export const SHELF = { depth: 0.6, height: 1.8 };
const BOTTOM = 0.06; // Höhe des untersten Bodens
export const WALL = { thickness: 0.12, height: 2.4 };

export function createRoom3D(container, { onBoxClick, roomId } = {}) {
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
  controls.minDistance = 1.5;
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
  };
  const labelColor = css.getPropertyValue('--ink').trim();

  let world = new THREE.Group();
  let boxMeshes = [];
  let solidWalls = [];
  let marks = new Set();
  const draw = () => renderer.render(scene, camera);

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
    const levels = levelsOf(shelf);
    // Bis 3 Reihen wächst das Regal mit: 1 Reihe = ein Drittel der Höhe, 2 Reihen = zwei Drittel, ab 3 die volle Höhe
    const height = SHELF.height * Math.min(levels.length, 3) / 3;
    const { depth } = SHELF;
    const width = shelf.width;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      group.add(part(0.05, height, 0.05, sx * (width / 2 - 0.025), height / 2, sz * (depth / 2 - 0.025), materials.frame));
    }
    // Reihen teilen sich die Höhe gleichmäßig, Reihe 1 ist unten
    const rowHeight = (height - BOTTOM) / levels.length;
    const boxHeight = Math.min(rowHeight * 0.72, 0.45);
    levels.forEach((count, index) => {
      const boardY = BOTTOM + index * rowHeight;
      group.add(part(width, 0.03, depth, 0, boardY, 0, materials.frame));
      const boxes = S.boxes.filter((box) => box.shelf_id === shelf.id && box.level === index + 1);
      // Die Kisten füllen die Reihe komplett und teilen sich die Breite gleichmäßig
      const cell = (width - 0.1) / Math.max(1, count);
      const boxWidth = cell - 0.03;
      boxes.forEach((box) => {
        const x = -(width - 0.1) / 2 + cell * (box.slot - 0.5);
        const mesh = part(boxWidth, boxHeight, depth - 0.1, x, boardY + 0.015 + boxHeight / 2, 0, materials.box);
        mesh.userData.boxId = box.id;
        mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), materials.edge));
        group.add(mesh);
        boxMeshes.push(mesh);
      });
    });
    const name = label(shelf.name);
    name.position.set(0, height + 0.32, 0);
    group.add(name);
    group.position.set(shelf.x, 0, shelf.z);
    group.rotation.y = -THREE.MathUtils.degToRad(shelf.rotation);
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
      if (object.isSprite) { object.material.map.dispose(); object.material.dispose(); }
    });
    scene.remove(world);
  }

  // Baut den Raum aus dem aktuellen Stand neu auf (auch nach Änderungen im Raum-Editor)
  function rebuild() {
    clearWorld();
    world = new THREE.Group();
    boxMeshes = [];
    solidWalls = [];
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
    applyMarks();
  }

  function applyMarks() {
    for (const mesh of boxMeshes) mesh.material = marks.has(mesh.userData.boxId) ? materials.mark : materials.box;
    draw();
  }

  // Stellt die Kamera so, dass der ganze Raum das Bild füllt (auch im Hochformat):
  // Die Ecken des Raums werden projiziert, dann Abstand und Bildmitte nachgeführt.
  function resetCamera() {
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
    controls.target.copy(target);
    camera.position.copy(target).addScaledVector(direction, distance);
    controls.maxDistance = distance * 2.5;
    controls.update();
    draw();
  }
  let touched = false;
  controls.addEventListener('start', () => { touched = true; });

  // Tippen von Ziehen unterscheiden, damit Drehen keine Kiste öffnet
  let down = null;
  const pointer = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', (event) => { down = { x: event.clientX, y: event.clientY }; });
  canvas.addEventListener('pointerup', (event) => {
    if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) return;
    const rect = canvas.getBoundingClientRect();
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects([...boxMeshes, ...solidWalls], false)[0];
    if (hit?.object.userData.boxId) onBoxClick?.(hit.object.userData.boxId);
  });

  const observer = new ResizeObserver(() => {
    const { clientWidth, clientHeight } = container;
    if (!clientWidth || !clientHeight) return;
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    if (touched) draw(); else resetCamera();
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
    dispose() {
      disposed = true;
      observer.disconnect();
      controls.dispose();
      clearWorld();
      Object.values(materials).forEach((material) => material.dispose());
      renderer.dispose();
      canvas.remove();
    },
  };
}
