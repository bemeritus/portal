/* Камера: орбита, зум к курсору, перспектива и ортогональ, готовые виды, прогулка от первого лица, куб видов. */
(function () {
'use strict';
const SR = window.SR; if (!SR.three) return;
const K = SR.K, U = SR.U, M = SR.model, T = SR.three, {L, W, H, D, S, SF} = K, {V3, cv, host, G} = T;
const persp = new THREE.PerspectiveCamera(45, 1, 4, 9000), ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -6000, 12000);
let cam = persp, vw = 1, vh = 1, tw = null;
const controls = new THREE.OrbitControls(persp, cv);
controls.enableDamping = true; controls.dampingFactor = .12;
controls.minDistance = 40; controls.maxDistance = 2600; controls.maxPolarAngle = Math.PI / 2 - .02; controls.minZoom = .12; controls.maxZoom = 14;
const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const tanHalf = () => Math.tan(persp.fov * Math.PI / 360);

function setOrthoFrustum(hh) { const a = vw / vh; ortho.top = hh; ortho.bottom = -hh; ortho.left = -hh * a; ortho.right = hh * a; ortho.zoom = 1; ortho.updateProjectionMatrix(); }
function resize(w, h) { vw = w; vh = h; persp.aspect = w / h; persp.updateProjectionMatrix(); const hh = ortho.top / ortho.zoom; const z = ortho.zoom; setOrthoFrustum(hh * z); ortho.zoom = z; ortho.updateProjectionMatrix(); }
function setOrtho(on) {
  if (on === (cam === ortho)) return;
  const tg = controls.target;
  if (on) { const d = persp.position.distanceTo(tg); ortho.position.copy(persp.position); ortho.quaternion.copy(persp.quaternion); setOrthoFrustum(d * tanHalf()); cam = ortho; }
  else { const hh = ortho.top / ortho.zoom, d = hh / tanHalf(), dir = ortho.position.clone().sub(tg).normalize(); persp.position.copy(tg).addScaledVector(dir, d); cam = persp; }
  controls.object = cam; controls.update(); SR.emit('proj');
}
function getView() {
  const o = cam === ortho;
  return {p: cam.position.toArray(), t: controls.target.toArray(), f: persp.fov, o, hh: o ? ortho.top / ortho.zoom : persp.position.distanceTo(controls.target) * tanHalf()};
}
/* плавный перелёт к виду {p,t,f,[o],[hh]} */
function go(v, dur) {
  if (walk.on) setWalk(false, true);
  if (v.o !== undefined && v.o !== (cam === ortho)) setOrtho(v.o);
  const from = getView(), p1 = V3(v.p[0], v.p[1], v.p[2]), g1 = V3(v.t[0], v.t[1], v.t[2]), f1 = v.f || from.f;
  const h1 = v.hh || p1.distanceTo(g1) * Math.tan(f1 * Math.PI / 360);
  tw = {t0: performance.now(), dur: still ? 0 : (dur === undefined ? 750 : dur), p0: V3(from.p[0], from.p[1], from.p[2]), g0: V3(from.t[0], from.t[1], from.t[2]), p1, g1, f0: from.f, f1, h0: from.hh, h1};
}
const VIEWS = {
  iso:   {p: [L / 2 + 200, 520, W + 540], t: [L / 2, 90, W / 2], f: 45, n: 'Общий'},
  top:   {p: [L / 2, 860, W / 2 + 1.5], t: [L / 2, 0, W / 2], f: 45, n: 'Сверху'},
  aisle: {p: [40, 165, 155], t: [420, 105, 155], f: 60, n: 'Вдоль прохода'},
  door:  {p: [L + 330, 210, W / 2 - 20], t: [200, 100, W / 2], f: 45, n: 'Со стороны двери'},
  racks: {p: [L / 2, 160, 60], t: [L / 2, 105, 330], f: 82, n: 'На стойки'},
  shelf: {p: [L / 2, 150, W - 60], t: [L / 2, 100, 50], f: 82, n: 'На стелаж'}
};
function faceView(n) {
  const tg = V3(L / 2, n[1] ? 0 : H * .42, W / 2), dist = n[1] ? 880 : 900, p = tg.clone().add(V3(n[0] * dist, n[1] * dist, n[2] * dist + (n[1] ? 1.5 : 0)));
  go({p: p.toArray(), t: tg.toArray(), f: 45});
}
/* приблизиться к точке, сохранив направление взгляда */
function focusPoint(c, radius, dir) {
  const d = dir ? dir.clone().normalize() : cam.position.clone().sub(controls.target).normalize();
  if (d.y < .12) { d.y = .12; d.normalize(); }
  const dist = U.clamp(radius / Math.sin(persp.fov * Math.PI / 360) * 1.15, 60, 2000);
  go({p: c.clone().addScaledVector(d, dist).toArray(), t: c.toArray(), f: persp.fov, hh: radius * 1.25}, 600);
}
const frontDir = it => V3(0, .28, -1).applyAxisAngle(V3(0, 1, 0), -it.rot * Math.PI / 180);
function focusItem(it) { focusPoint(V3(it.cx, it.h / 2, it.cz), .5 * Math.hypot(it.w, it.h, it.d)); }
function focusDev(it, dev) { const r = SR.items.rt[it.id], m = r && r.devMap.get(dev); if (!m) return focusItem(it); const c = new THREE.Vector3(); m.getWorldPosition(c); focusPoint(c, 42, frontDir(it)); }
function focusSlot(n) { const s = M.slotInfo(n); focusPoint(V3(s.xc, s.y + 25, S.z0 + S.d / 2), 62, V3(0, .25, 1)); }

/* ---------- зум колесом к точке под курсором ---------- */
function clampTarget() { const t = controls.target; t.x = U.clamp(t.x, -200, L + 200); t.y = U.clamp(t.y, 0, H + 60); t.z = U.clamp(t.z, -200, W + 200); }
const ndcA = new THREE.Vector3(), ndcB = new THREE.Vector3();
function zoomAt(x, y, s) {
  const tg = controls.target;
  if (cam === ortho) {
    const z0 = ortho.zoom, z1 = U.clamp(z0 / s, controls.minZoom, controls.maxZoom); if (z1 === z0) return;
    const r = cv.getBoundingClientRect();
    ndcA.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1, 0).unproject(ortho); ndcB.set(0, 0, 0).unproject(ortho);
    const sh = ndcA.sub(ndcB).multiplyScalar(1 - z0 / z1);
    ortho.zoom = z1; ortho.updateProjectionMatrix(); ortho.position.add(sh); tg.add(sh);
  } else {
    const d = persp.position.distanceTo(tg), nd = U.clamp(d * s, controls.minDistance, controls.maxDistance), k = nd / d; if (k === 1) return;
    const pv = SR.pick.surface(x, y) || tg.clone();
    persp.position.sub(pv).multiplyScalar(k).add(pv); tg.sub(pv).multiplyScalar(k).add(pv);
    if (persp.position.y < 6) persp.position.y = 6;
  }
  clampTarget();
}
host.addEventListener('wheel', ev => {
  if (ev.target !== cv) return;
  ev.preventDefault(); ev.stopPropagation(); tw = null;
  let dy = ev.deltaY * (ev.deltaMode === 1 ? 32 : ev.deltaMode === 2 ? 400 : 1); if (ev.ctrlKey) dy *= 6;
  const s = Math.exp(U.clamp(dy, -260, 260) * .0011);
  if (walk.on) { persp.fov = U.clamp(persp.fov * s, 25, 95); persp.updateProjectionMatrix(); return; }
  zoomAt(ev.clientX, ev.clientY, s);
}, {capture: true, passive: false});
cv.addEventListener('pointerdown', () => { tw = null; });

/* ---------- клавиши ---------- */
const held = new Set();
const typing = ev => { const t = ev.target, n = t && t.tagName; return n === 'INPUT' || n === 'TEXTAREA' || n === 'SELECT' || (t && t.isContentEditable); };
window.addEventListener('keydown', ev => { if (typing(ev) || ev.ctrlKey || ev.metaKey || ev.altKey) return; held.add(ev.code); });
window.addEventListener('keyup', ev => { held.delete(ev.code); });
window.addEventListener('blur', () => held.clear());

/* ---------- прогулка ---------- */
const walk = {on: false, yaw: Math.PI / 2, pitch: -.06, pos: V3(L - 70, 165, D.z0 + D.w / 2), saved: null, fov0: 45, ceil: false, goto: null, look: null, R: 17};
function blocked(x, z) {
  const r = walk.R; if (x < r || x > L - r || z < r || z > W - r) return true;
  const hit = b => x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r;
  if (M.obstacles().some(hit)) return true;
  return SR.state.items.some(it => hit(M.fp(it)));
}
function nearestFree(x, z) {
  if (!blocked(x, z)) return {x, z};
  for (let rad = 10; rad < 500; rad += 10) for (let a = 0; a < 16; a++) { const nx = x + Math.cos(a * Math.PI / 8) * rad, nz = z + Math.sin(a * Math.PI / 8) * rad; if (!blocked(nx, nz)) return {x: nx, z: nz}; }
  return {x, z};
}
function setWalk(on, silent) {
  if (on === walk.on) return; tw = null;
  if (on) {
    if (cam === ortho) setOrtho(false);
    walk.saved = getView(); walk.on = true; controls.enabled = false; walk.fov0 = persp.fov; persp.fov = 68; persp.updateProjectionMatrix();
    const f = nearestFree(walk.pos.x, walk.pos.z); walk.pos.x = f.x; walk.pos.z = f.z; walk.goto = null;
    walk.ceil = G.ceiling.visible; G.ceiling.visible = true;
  } else {
    walk.on = false; controls.enabled = true; persp.fov = walk.fov0; persp.updateProjectionMatrix(); G.ceiling.visible = walk.ceil; walk.look = null;
    const fw = V3(-Math.sin(walk.yaw), 0, -Math.cos(walk.yaw)); controls.target.copy(walk.pos).addScaledVector(fw, 150); controls.target.y = 100; persp.position.copy(walk.pos);
    if (!silent && walk.saved) { const v = walk.saved; v.o = false; go(v, 600); }
  }
  SR.emit('walk');
}
const fray = new THREE.Raycaster(), fndc = new THREE.Vector2(), fplane = new THREE.Plane(V3(0, 1, 0), 0), fhit = new THREE.Vector3();
cv.addEventListener('pointerdown', ev => { if (!walk.on || ev.button !== 0) return; walk.look = {x: ev.clientX, y: ev.clientY, sx: ev.clientX, sy: ev.clientY, id: ev.pointerId}; try { cv.setPointerCapture(ev.pointerId); } catch (e) { /* указатель уже отпущен */ } });
cv.addEventListener('pointermove', ev => { const k = walk.look; if (!walk.on || !k || k.id !== ev.pointerId) return;
  walk.yaw -= (ev.clientX - k.x) * .0042; walk.pitch = U.clamp(walk.pitch - (ev.clientY - k.y) * .0042, -1.35, 1.35); k.x = ev.clientX; k.y = ev.clientY; });
const endLook = ev => { const k = walk.look; if (!k || k.id !== ev.pointerId) return; walk.look = null;
  if (!walk.on || ev.type === 'pointercancel' || Math.hypot(ev.clientX - k.sx, ev.clientY - k.sy) > 5) return;
  const r = cv.getBoundingClientRect(); fndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); fray.setFromCamera(fndc, persp);
  if (fray.ray.direction.y < -.02 && fray.ray.intersectPlane(fplane, fhit) && fhit.x > 0 && fhit.x < L && fhit.z > 0 && fhit.z < W) { walk.goto = nearestFree(fhit.x, fhit.z); } };
cv.addEventListener('pointerup', endLook); cv.addEventListener('pointercancel', endLook);

function tickWalk(dt) {
  const sp = (held.has('ShiftLeft') || held.has('ShiftRight') ? 330 : 150) * dt, turn = 1.7 * dt;
  if (held.has('KeyQ') || held.has('ArrowLeft')) walk.yaw += turn; if (held.has('KeyE') || held.has('ArrowRight')) walk.yaw -= turn;
  let fx = 0, fz = 0; const sn = Math.sin(walk.yaw), cs = Math.cos(walk.yaw);
  const f = (held.has('KeyW') || held.has('ArrowUp') ? 1 : 0) - (held.has('KeyS') || held.has('ArrowDown') ? 1 : 0), sd = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0);
  if (f || sd) { walk.goto = null; fx = (-sn * f + cs * sd) * sp; fz = (-cs * f - sn * sd) * sp; }
  else if (walk.goto) { const dx = walk.goto.x - walk.pos.x, dz = walk.goto.z - walk.pos.z, d = Math.hypot(dx, dz); if (d < 4) walk.goto = null; else { const st = Math.min(d, 260 * dt); fx = dx / d * st; fz = dz / d * st; } }
  if (fx || fz) { const p = walk.pos; let moved = false;
    if (!blocked(p.x + fx, p.z)) { p.x += fx; moved = true; } if (!blocked(p.x, p.z + fz)) { p.z += fz; moved = true; }
    if (!moved) walk.goto = null; }
  persp.position.copy(walk.pos); persp.rotation.set(walk.pitch, walk.yaw, 0, 'YXZ');
}
/* стрелки в режиме орбиты сдвигают вид вдоль пола */
const vr = new THREE.Vector3(), vf = new THREE.Vector3();
function tickPan(dt) {
  if (SR.mode === 'edit' && SR.sel.it) return;
  const dx = (held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0), dz = (held.has('ArrowUp') ? 1 : 0) - (held.has('ArrowDown') ? 1 : 0); if (!dx && !dz) return;
  tw = null; const e = cam.matrixWorld.elements;
  vr.set(e[0], 0, e[2]).normalize(); vf.set(-e[8], 0, -e[10]); if (vf.lengthSq() < .01) vf.set(e[4], 0, e[6]); vf.normalize();
  const sp = (cam === ortho ? ortho.top / ortho.zoom * 1.4 : persp.position.distanceTo(controls.target) * .9) * dt;
  vr.multiplyScalar(dx * sp).addScaledVector(vf, dz * sp); cam.position.add(vr); controls.target.add(vr); clampTarget();
}

/* ---------- куб видов ---------- */
const cube = U.$('cube'), HALF = 30;
const FACES = [
  {n: [0, 1, 0], u: [0, 0, -1], t: 'Сверху'}, {n: [0, -1, 0], u: [0, 0, 1], t: 'Снизу', off: true},
  {n: [1, 0, 0], u: [0, 1, 0], t: 'Дверь'}, {n: [-1, 0, 0], u: [0, 1, 0], t: 'Стулья'},
  {n: [0, 0, 1], u: [0, 1, 0], t: 'Стойки'}, {n: [0, 0, -1], u: [0, 1, 0], t: 'Стелаж'}
];
if (cube) FACES.forEach(f => {
  const n = f.n, u = f.u, r = [u[1] * n[2] - u[2] * n[1], u[2] * n[0] - u[0] * n[2], u[0] * n[1] - u[1] * n[0]];
  const m = [r[0], -r[1], r[2], 0, -u[0], u[1], -u[2], 0, n[0], -n[1], n[2], 0, n[0] * HALF, -n[1] * HALF, n[2] * HALF, 1];
  const b = U.el('button', {class: 'face', type: 'button', text: f.t, style: 'transform:matrix3d(' + m.join(',') + ')', title: f.off ? 'Вид снизу закрыт полом' : 'Вид: ' + f.t.toLowerCase()});
  if (f.off) b.disabled = true; else b.addEventListener('click', () => faceView(n));
  cube.appendChild(b);
});
function tickCube() {
  if (!cube) return; const e = cam.matrixWorldInverse.elements;
  cube.style.transform = 'matrix3d(' + [e[0], -e[1], e[2], 0, -e[4], e[5], -e[6], 0, e[8], -e[9], e[10], 0, 0, 0, 0, 1].map(v => v.toFixed(5)).join(',') + ')';
}

function update(now, dt) {
  if (tw) { const k = tw.dur ? Math.min(1, (now - tw.t0) / tw.dur) : 1, e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    cam.position.lerpVectors(tw.p0, tw.p1, e); controls.target.lerpVectors(tw.g0, tw.g1, e);
    if (cam === persp) { persp.fov = tw.f0 + (tw.f1 - tw.f0) * e; persp.updateProjectionMatrix(); } else setOrthoFrustum(tw.h0 + (tw.h1 - tw.h0) * e);
    if (k >= 1) tw = null; }
  if (walk.on) tickWalk(dt); else { tickPan(dt); controls.update(); }
  cam.updateMatrixWorld(); tickCube();
}

persp.position.fromArray(VIEWS.iso.p); controls.target.fromArray(VIEWS.iso.t); controls.update(); setOrthoFrustum(400);

SR.cam = {persp, ortho, controls, get active() { return cam; }, get w() { return vw; }, get h() { return vh; }, resize, update, go, getView, VIEWS,
  preset: n => go(VIEWS[n]), setOrtho, isOrtho: () => cam === ortho, setWalk, walking: () => walk.on, focusItem, focusDev, focusSlot, focusPoint, faceView,
  cancel: () => { tw = null; }, held};
})();
