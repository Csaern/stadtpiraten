// Bewegung, die sich wie etwas Greifbares anfühlt: eine Feder, die vom aktuellen Wert aus startet,
// die Geschwindigkeit der Geste übernimmt und sich jederzeit anhalten und umlenken lässt.
// Dazu das Blatt (Dialog am Smartphone), das dem Finger 1:1 folgt und sich nach unten wegziehen lässt.
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// damping 1 = ohne Überschwingen, kleiner = federnd. response = wie schnell das Ziel erreicht ist (Sekunden, keine feste Dauer).
export function spring({ from, to, velocity = 0, damping = 1, response = 0.35, onUpdate, onDone }) {
  let value = from;
  let speed = velocity;
  let frame = 0;
  let last = performance.now();
  const finish = () => { value = to; speed = 0; onUpdate(to); onDone?.(); };
  if (calm()) { finish(); return { stop() {}, get value() { return value; }, get velocity() { return 0; } }; }
  const omega = 2 * Math.PI / response;
  const step = (now) => {
    let rest = Math.min(0.064, (now - last) / 1000);
    last = now;
    while (rest > 0) { // kleine Teilschritte, damit die Feder auch bei Rucklern stabil bleibt
      const dt = Math.min(0.004, rest);
      speed += (-omega * omega * (value - to) - 2 * damping * omega * speed) * dt;
      value += speed * dt;
      rest -= dt;
    }
    if (Math.abs(value - to) < 0.5 && Math.abs(speed) < 8) return finish();
    onUpdate(value);
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return { stop() { cancelAnimationFrame(frame); }, get value() { return value; }, get velocity() { return speed; } };
}

// Wo eine Bewegung mit dieser Geschwindigkeit (px/s) auslaufen würde, wie beim Ausrollen einer Liste
export const project = (velocity, rate = 0.998) => (velocity / 1000) * rate / (1 - rate);
// Weicher Anschlag: je weiter über die Grenze, desto weniger folgt das Element
export const rubberband = (over, size, constant = 0.55) => (over * size * constant) / (size + constant * Math.abs(over));

// Blatt von unten: fährt mit einer Feder herein, folgt am Kopf dem Finger und schließt, wenn man es
// weit oder schnell genug nach unten zieht. Jede Bewegung lässt sich mitten im Lauf wieder greifen.
export function attachSheet(dialog, handle) {
  const narrow = matchMedia('(max-width: 760px)');
  const nativeClose = dialog.close.bind(dialog);
  let y = 0;
  let motion = null;
  let drag = null;
  const height = () => dialog.getBoundingClientRect().height || 1;
  const place = (next) => {
    y = next;
    dialog.style.transform = y ? `translateY(${y}px)` : '';
    dialog.style.setProperty('--scrim', String(Math.max(0, Math.min(1, 1 - y / height()))));
  };
  const settle = (to, velocity, done) => {
    motion?.stop();
    // Federn nur, wenn die Geste selbst Schwung hatte
    motion = spring({ from: y, to, velocity, damping: Math.abs(velocity) > 300 && to === 0 ? 0.8 : 1, response: 0.35, onUpdate: place, onDone: () => { motion = null; done?.(); } });
  };
  const dismiss = (velocity = 0) => {
    if (!dialog.open) return;
    if (!narrow.matches || calm()) return nativeClose();
    settle(height(), velocity, nativeClose); // derselbe Weg hinaus wie herein
  };
  dialog.close = () => dismiss();
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); dismiss(); }); // Escape
  if (narrow.matches && !calm()) { place(height()); settle(0, 0); }

  handle.addEventListener('pointerdown', (event) => {
    if (!narrow.matches || event.target.closest('button')) return;
    const velocity = motion?.velocity ?? 0;
    motion?.stop(); motion = null; // laufende Bewegung anhalten und von dort weitermachen
    handle.setPointerCapture(event.pointerId);
    drag = { offset: event.clientY - y, trail: [{ y: event.clientY, t: event.timeStamp }], velocity };
  });
  handle.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const raw = event.clientY - drag.offset;
    place(raw >= 0 ? raw : -rubberband(-raw, height()));
    drag.trail.push({ y: event.clientY, t: event.timeStamp });
    while (drag.trail.length > 2 && event.timeStamp - drag.trail[0].t > 100) drag.trail.shift();
  });
  const release = (event) => {
    if (!drag) return;
    const first = drag.trail[0];
    const span = (event.timeStamp - first.t) / 1000;
    const velocity = span > 0.01 ? (event.clientY - first.y) / span : 0;
    drag = null;
    // Ziel aus der Wurfweite bestimmen, nicht aus der Stelle, an der losgelassen wurde
    if (y + project(velocity) > height() * 0.5) dismiss(velocity); else settle(0, velocity);
  };
  handle.addEventListener('pointerup', release);
  handle.addEventListener('pointercancel', release);
}
