/* Сцена: рендерер, свет, подписи и размерные линии, неподвижная часть комнаты. */
(function () {
'use strict';
const SR = window.SR, K = SR.K, U = SR.U, {L, W, H, S, ac, acZ0, acDz, acH, D, SF, TRAY} = K;
const host = U.$('view');
let renderer;
try { renderer = new THREE.WebGLRenderer({antialias: true, powerPreference: 'high-performance'}); }
catch (e) { host.appendChild(U.el('p', {class: 'nogl', text: 'Браузер не дал доступ к WebGL, поэтому 3D-сцена не построена. Включите аппаратное ускорение или откройте страницу в другом браузере.'})); return; }

const scene = new THREE.Scene();
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = .86;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
host.appendChild(renderer.domElement);
const cv = renderer.domElement;
const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

/* ---------- материалы и примитивы ---------- */
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const C3 = c => new THREE.Color(c).convertSRGBToLinear();
function std(color, o) { o = Object.assign({roughness: .7, metalness: .1}, o || {}); o.color = C3(color); if (o.emissive !== undefined) o.emissive = C3(o.emissive); return new THREE.MeshStandardMaterial(o); }
function basic(o) { o = Object.assign({toneMapped: false}, o || {}); if (o.color !== undefined) o.color = C3(o.color); return new THREE.MeshBasicMaterial(o); }
function line(color, o) { return new THREE.LineBasicMaterial(Object.assign({color: C3(color), toneMapped: false}, o || {})); }
function shade(m, cast, recv) { m.castShadow = cast !== false; m.receiveShadow = recv !== false; return m; }
function box(w, h, d, color, o) { return shade(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), std(color, o))); }
function at(m, x, y, z) { m.position.set(x, y, z); return m; }
function ctex(c, rx, ry) { const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = maxAniso; if (rx) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); } return t; }
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

const G = {};
['room','ceiling','grid','racks','shelf','equip','ac','tray','doorSafe','chairs','details','dimRoom','dimRacks','dimShelf','dimAC','dimTray','dimDoor','dimLive','guides','measure','notes','hi']
  .forEach(n => { const g = new THREE.Group(); G[n] = g; scene.add(g); });
G.ceiling.visible = false; G.grid.visible = false;
['dimRoom','dimRacks','dimShelf','dimDoor'].forEach(n => { const d = new THREE.Group(); G[n].userData.dyn = d; G[n].add(d); });

/* ---------- свет ---------- */
scene.add(new THREE.HemisphereLight(0xffffff, 0x9a917f, .5));
scene.add(new THREE.AmbientLight(0xffffff, .22));
const key = new THREE.DirectionalLight(0xfff6e8, .95);
key.position.set(L * .32, H + 420, W * .28); key.target.position.set(L * .52, 0, W * .55);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, {left: -430, right: 430, top: 430, bottom: -430, near: 50, far: 1300});
key.shadow.bias = -.0006; key.shadow.normalBias = 1.2; key.shadow.radius = 3;
scene.add(key, key.target);
[[120, 112], [360, 112]].forEach(p => { const pl = new THREE.PointLight(0xeef4ff, .32, 700, 1.6); pl.position.set(p[0], H - 14, p[1]); scene.add(pl); });

/* окружение для отражений на металле: простая светлая коробка с яркими панелями ламп */
(function () {
  const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene();
  es.add(new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10), new THREE.MeshBasicMaterial({color: new THREE.Color(.34, .35, .37), side: THREE.BackSide})));
  [[-2, 2.9, 0], [2, 2.9, 0]].forEach(p => { const m = new THREE.Mesh(new THREE.BoxGeometry(2.4, .1, 1), new THREE.MeshBasicMaterial({color: new THREE.Color(6, 6, 6.4)})); m.position.set(p[0], p[1], p[2]); es.add(m); });
  const fl = new THREE.Mesh(new THREE.BoxGeometry(10, .1, 10), new THREE.MeshBasicMaterial({color: new THREE.Color(.5, .4, .28)})); fl.position.y = -2.9; es.add(fl);
  scene.environment = pm.fromScene(es, .04).texture; pm.dispose();
})();

function setShadows(on) {
  renderer.shadowMap.enabled = on; key.castShadow = on;
  scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
}
function applyTheme() { const c = getComputedStyle(document.documentElement).getPropertyValue('--scene').trim(); scene.background = new THREE.Color(c || '#0e1114'); }

/* ================= подписи ================= */
const labels = [];
const FONT = sz => '600 ' + sz + 'px "IBM Plex Mono",ui-monospace,Menlo,Consolas,monospace';
function drawLabel(s) {
  const d = s.userData, lines = String(d.textFn()).split('\n'), c = d.canvas, P = 2;
  const sizes = lines.map((_, i) => (i ? 10.5 : 12.5) * P);
  let ctx = c.getContext('2d'), w = 0;
  lines.forEach((t, i) => { ctx.font = FONT(sizes[i]); w = Math.max(w, ctx.measureText(t).width); });
  w = Math.ceil(w + 13 * P); const h = Math.ceil(sizes.reduce((a, b) => a + b * 1.28, 0) + 6 * P);
  c.width = w; c.height = h; ctx = c.getContext('2d');
  const r = 5 * P, o = P;
  ctx.beginPath(); ctx.moveTo(o + r, o); ctx.arcTo(w - o, o, w - o, h - o, r); ctx.arcTo(w - o, h - o, o, h - o, r); ctx.arcTo(o, h - o, o, o, r); ctx.arcTo(o, o, w - o, o, r); ctx.closePath();
  ctx.fillStyle = d.fill || 'rgba(12,15,19,.9)'; ctx.fill();
  ctx.lineWidth = 1.25 * P; ctx.strokeStyle = d.color; ctx.stroke();
  let y = 3 * P; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  lines.forEach((t, i) => { ctx.font = FONT(sizes[i]); ctx.fillStyle = d.ink || (i ? '#c3c9d1' : '#ffffff'); ctx.fillText(t, w / 2, y + sizes[i] * .16); y += sizes[i] * 1.28; });
  d.tex.needsUpdate = true; d.pw = w / P; d.ph = h / P;
}
/* opt: prio (больше — важнее при разрежении), fill, ink, pin (якорь снизу по центру) */
function label(textFn, color, opt) {
  opt = opt || {};
  const c = document.createElement('canvas'), tex = new THREE.CanvasTexture(c); tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.encoding = THREE.sRGBEncoding;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({map: tex, depthTest: false, transparent: true, toneMapped: false}));
  s.renderOrder = 999; if (opt.pin) s.center.set(.5, 0);
  s.userData = {textFn, color, canvas: c, tex, pw: 30, ph: 12, prio: opt.prio === undefined ? 3 : opt.prio, fill: opt.fill, ink: opt.ink, isLabel: true};
  labels.push(s); drawLabel(s); return s;
}
function parentsVisible(o) { o = o.parent; while (o) { if (!o.visible) return false; o = o.parent; } return true; }
const wp = new THREE.Vector3(), vp = new THREE.Vector3(), placed = [], cand = [];
/* держит подписи одного экранного размера и прячет те, что наезжают на более важные */
function updateLabels(cam, vw, vh) {
  const ortho = cam.isOrthographicCamera, k = ortho ? (cam.top - cam.bottom) / cam.zoom / vh : 2 * Math.tan(cam.fov * Math.PI / 360) / vh, sc = SR.ui.labelScale;
  cand.length = 0;
  for (let i = 0; i < labels.length; i++) {
    const s = labels[i], d = s.userData;
    if (!parentsVisible(s)) continue;
    s.getWorldPosition(wp); vp.copy(wp).applyMatrix4(cam.matrixWorldInverse);
    const depth = -vp.z;
    if (!ortho && depth < cam.near) { s.visible = false; continue; }
    const wpp = ortho ? k : k * depth, pw = d.pw * sc, ph = d.ph * sc;
    s.scale.set(pw * wpp, ph * wpp, 1);
    wp.project(cam);
    const x = (wp.x * .5 + .5) * vw, y = (1 - (wp.y * .5 + .5)) * vh - (s.center.y === 0 ? ph / 2 : 0);
    if (x < -pw || x > vw + pw || y < -ph || y > vh + ph) { s.visible = true; continue; }
    cand.push({s, x, y, hw: pw / 2 + 1.5, hh: ph / 2 + 1.5, prio: d.prio, depth});
  }
  if (!SR.ui.declutter) { for (let i = 0; i < cand.length; i++) cand[i].s.visible = true; return; }
  cand.sort((a, b) => b.prio - a.prio || a.depth - b.depth);
  placed.length = 0;
  for (let i = 0; i < cand.length; i++) {
    const c = cand[i]; let ok = true;
    for (let j = 0; j < placed.length; j++) { const p = placed[j]; if (Math.abs(c.x - p.x) < c.hw + p.hw && Math.abs(c.y - p.y) < c.hh + p.hh) { ok = false; break; } }
    c.s.visible = ok; if (ok) placed.push(c);
  }
}
/* общие ресурсы (кэш текстур, материалы светодиодов) при очистке объектов не трогаем */
const shared = new WeakSet();
const share = o => { shared.add(o); return o; };
function disposeObj(o) {
  o.traverse(n => {
    if (n.isSprite) { const i = labels.indexOf(n); if (i >= 0) labels.splice(i, 1); if (n.material.map) n.material.map.dispose(); n.material.dispose(); return; }
    if (n.isInstancedMesh) n.dispose();
    if (n.geometry && !shared.has(n.geometry)) n.geometry.dispose();
    if (n.material) (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => { if (shared.has(m)) return; if (m.map && !shared.has(m.map)) m.map.dispose(); m.dispose(); });
  });
}
function clearGroup(g) { while (g.children.length) { const c = g.children[0]; g.remove(c); disposeObj(c); } }

/* размерная линия с засечками и подписью */
function dim(g, a, b, vals, color, opt) {
  opt = opt || {}; const d = b.clone().sub(a);
  const vert = Math.abs(d.y) > Math.abs(d.x) && Math.abs(d.y) > Math.abs(d.z);
  const p = vert ? V3(1, 0, 0) : new THREE.Vector3().crossVectors(d, V3(0, 1, 0)).normalize(), t = opt.tick || 3;
  const geo = new THREE.BufferGeometry().setFromPoints([a, b, a.clone().addScaledVector(p, t), a.clone().addScaledVector(p, -t), b.clone().addScaledVector(p, t), b.clone().addScaledVector(p, -t)]);
  const ln = new THREE.LineSegments(geo, line(color, {depthTest: false, transparent: true, opacity: .95}));
  ln.renderOrder = 998; g.add(ln);
  const s = label(() => U.fmt(vals, opt.prefix), color, {prio: opt.prio});
  s.position.copy(a.clone().add(b).multiplyScalar(.5)).add(opt.lift || (vert ? V3(14, 0, 0) : V3(0, 8, 0))); g.add(s);
  return s;
}
function tag(g, pos, text, color, opt) { const s = label(typeof text === 'function' ? text : () => text, color, Object.assign({prio: 5}, opt || {})); s.position.copy(pos); g.add(s); return s; }
const C = {room:'#ffb84d', racks:'#5fd0ff', shelf:'#8be28b', ac:'#ff8fd0', tray:'#b9a2ff', door:'#ff9a6a', name:'#93a0ae', live:'#ffe066', meas:'#ffffff', sel:'#ffb84d', note:'#ffd27a'};

/* ================= комната ================= */
function floorTex() {
  const n = 256, c = canvas(n, n), g = c.getContext('2d'), k = n / 128, rnd = U.mulberry32(11);
  g.fillStyle = '#d49a56'; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 900; i++) { g.fillStyle = rnd() < .5 ? 'rgba(255,225,170,.05)' : 'rgba(90,55,20,.05)'; g.fillRect(rnd() * n, rnd() * n, 1 + rnd() * 5, 1 + rnd() * 2); }
  g.strokeStyle = '#b27a3e'; g.lineWidth = 3 * k; g.strokeRect(1.5 * k, 1.5 * k, 125 * k, 125 * k);
  g.strokeStyle = '#e8bd80'; g.lineWidth = 2 * k; g.beginPath(); g.arc(0, 0, 64 * k, 0, Math.PI / 2); g.stroke(); g.beginPath(); g.arc(n, n, 64 * k, Math.PI, Math.PI * 1.5); g.stroke();
  g.strokeStyle = '#c08848'; g.beginPath(); g.arc(n, 0, 64 * k, Math.PI / 2, Math.PI); g.stroke(); g.beginPath(); g.arc(0, n, 64 * k, Math.PI * 1.5, Math.PI * 2); g.stroke();
  return ctex(c, L / 33, W / 33);
}
function wall(w, h, color) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), std(color, {roughness: .95, metalness: 0})); m.receiveShadow = true; return m; }
(function () {
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(L, W), new THREE.MeshStandardMaterial({map: floorTex(), roughness: .42, metalness: .04, envMapIntensity: .5}));
  fl.rotation.x = -Math.PI / 2; fl.position.set(L / 2, 0, W / 2); fl.receiveShadow = true; fl.userData.floor = true; G.room.add(fl);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(L + 14, 7, W + 14), std('#2b3138', {roughness: .9})); slab.position.set(L / 2, -3.6, W / 2); slab.userData.noPick = true; G.room.add(slab);
  const ce = wall(L, W, '#e9e9e4'); ce.rotation.x = Math.PI / 2; ce.position.set(L / 2, H, W / 2); ce.receiveShadow = false; G.ceiling.add(ce);
  const wt = wall(L, H, '#bdbb8b'); wt.position.set(L / 2, H / 2, 0); G.room.add(wt);
  const wb = wall(L, H, '#8f9a8e'); wb.rotation.y = Math.PI; wb.position.set(L / 2, H / 2, W); G.room.add(wb);
  const wl = wall(W, H, '#dcddd4'); wl.rotation.y = Math.PI / 2; wl.position.set(0, H / 2, W / 2); G.room.add(wl);
  const wr = wall(W, H, '#c9c78f'); wr.rotation.y = -Math.PI / 2; wr.position.set(L, H / 2, W / 2); G.room.add(wr);
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(L, H, W)), line('#6b7785'));
  e.position.set(L / 2, H / 2, W / 2); G.room.add(e);
  /* сетка пола: тонкая каждые 50 см, жирная каждый метр */
  const minor = [], major = [];
  for (let x = 0; x <= L; x += 50) (x % 100 ? minor : major).push(V3(x, .4, 0), V3(x, .4, W));
  for (let z = 0; z <= W; z += 50) (z % 100 ? minor : major).push(V3(0, .4, z), V3(L, .4, z));
  G.grid.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(minor), line('#1d2733', {transparent: true, opacity: .28})));
  G.grid.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(major), line('#1d2733', {transparent: true, opacity: .6})));
})();

/* ================= стелаж (каркас; содержимое ячеек строит items.js) ================= */
function numTex(n) { const c = canvas(64, 38), g = c.getContext('2d'); g.fillStyle = '#ece6c8'; g.fillRect(0, 0, 64, 38); g.fillStyle = '#111'; g.font = 'bold 28px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 32, 21); return ctex(c); }
(function () {
  const secs = [[S.x0, S.x0 + S.cellW * S.split], [S.x0 + S.cellW * S.split, S.x1]];
  secs.forEach(s => {
    [s[0] + 2, s[1] - 2].forEach(x => [S.z0 + 2, S.zF - 2].forEach(z => G.shelf.add(at(box(4, S.h, 4, '#15171b', {metalness: .5, roughness: .5}), x, S.h / 2, z))));
    S.boards.forEach(y => G.shelf.add(at(box(s[1] - s[0], 4, S.d, '#202327', {roughness: .6, metalness: .3}), (s[0] + s[1]) / 2, y - 2, S.z0 + S.d / 2)));
  });
  [S.boards[2], S.boards[1]].forEach((yb, row) => { for (let i = 0; i < S.cells; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 3.2), basic({map: numTex(row * 14 + i + 1)}));
    p.position.set(S.x0 + S.cellW * (i + .5), yb - 2, S.zF + .15); G.shelf.add(p); } });
  tag(G.shelf, V3(S.x0 + S.len * .5, S.boards[2] + 8, S.z0 + S.d / 2), 'Стелаж colocation (Tower)', C.name);
})();

/* ================= кондиционеры ================= */
(function () {
  const c = canvas(64, 64), g = c.getContext('2d'); g.fillStyle = '#c3c8cd'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#8f969d'; for (let y = 4; y < 64; y += 8) g.fillRect(0, y, 64, 3);
  const grille = ctex(c, 1, 1);
  ac.forEach(u => {
    const cx = (u.x0 + u.x1) / 2, cy = (u.y0 + u.y1) / 2;
    G.ac.add(at(box(u.len, acH, acDz, '#c9cdd1', {metalness: .5, roughness: .45}), cx, cy, acZ0 + acDz / 2));
    const t = grille.clone(); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(u.len / 30, 3);
    const gr = new THREE.Mesh(new THREE.PlaneGeometry(u.len - 10, acH - 14), new THREE.MeshStandardMaterial({map: t, roughness: .6, metalness: .3})); gr.position.set(cx, cy + 3, acZ0 + acDz + .2); G.ac.add(gr);
    [.27, .73].forEach(f => { const x = u.x0 + u.len * f, z = acZ0 + acDz + 11;
      G.ac.add(at(box(20, 20, 22, '#9aa1a8', {metalness: .5}), x, cy - 2, z));
      const fl = at(box(20, .8, 16, '#0c0d0f'), x, cy - 12, z + 6); fl.rotation.x = .45; G.ac.add(fl); });
    [[u.x0 + 6, acZ0 + 6], [u.x1 - 6, acZ0 + 6], [u.x0 + 6, acZ0 + acDz - 6], [u.x1 - 6, acZ0 + acDz - 6]].forEach(p => {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(.7, .7, u.gap, 8), std('#8a8f95', {metalness: .6})); r.position.set(p[0], u.y1 + u.gap / 2, p[1]); G.ac.add(r); });
  });
})();

/* ================= лоток ================= */
(function () {
  const c = canvas(32, 32), g = c.getContext('2d'); g.strokeStyle = '#cfd5dc'; g.lineWidth = 2.5; g.strokeRect(1, 1, 30, 30);
  function strip(len, wid, rotX, pos, rotY) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, wid), basic({map: ctex(c, len / 5, wid / 5), transparent: true, alphaTest: .3, side: THREE.DoubleSide}));
    m.rotation.set(rotX, rotY || 0, 0, 'YXZ'); m.position.copy(pos); G.tray.add(m);
  }
  const top = H - TRAY.drop, yb = top - TRAY.t, ll = W - TRAY.w;
  strip(L, TRAY.w, -Math.PI / 2, V3(L / 2, yb, W - TRAY.w / 2)); strip(L, TRAY.t, 0, V3(L / 2, yb + TRAY.t / 2, W - TRAY.w)); strip(L, TRAY.t, 0, V3(L / 2, yb + TRAY.t / 2, W));
  strip(ll, TRAY.w, -Math.PI / 2, V3(TRAY.w / 2, yb, ll / 2), Math.PI / 2); strip(ll, TRAY.t, 0, V3(TRAY.w, yb + TRAY.t / 2, ll / 2), Math.PI / 2); strip(ll, TRAY.t, 0, V3(0, yb + TRAY.t / 2, ll / 2), Math.PI / 2);
  tag(G.tray, V3(L - 90, H - TRAY.drop + 14, W - 10), 'Кабельный лоток', C.name);
})();

/* ================= дверь комнаты и сейф ================= */
const roomDoor = {pivot: new THREE.Group(), ang: 0, hole: null};
(function () {
  G.doorSafe.add(at(box(2, D.h + 3, D.w + 6, '#8c8e86'), L - .9, (D.h + 3) / 2, D.z0 + D.w / 2));
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(D.w, D.h), basic({color: '#1b1e22'})); hole.rotation.y = -Math.PI / 2; hole.position.set(L - 2.1, D.h / 2, D.z0 + D.w / 2); hole.visible = false; hole.userData.noPick = true; G.doorSafe.add(hole); roomDoor.hole = hole;
  /* петли со стороны D.hz; полотно при закрытой двери лежит вдоль стены, открывается внутрь комнаты */
  const pv = roomDoor.pivot; pv.position.set(L - 2.2, 0, D.hz); G.doorSafe.add(pv);
  pv.add(at(box(4, D.h, D.w, '#f1f1ee', {roughness: .5}), 0, D.h / 2, -D.w / 2));
  pv.add(at(box(2.5, 3, 14, '#b9bdc3', {metalness: .7, roughness: .3}), -3.4, 100, -D.w + 14));
  const pts = []; for (let a = 0; a <= 90; a += 3) { const r = a * Math.PI / 180; pts.push(V3(L - D.w * Math.sin(r), 1.5, D.hz - D.w * Math.cos(r))); }
  pts.push(V3(L, 1.5, D.hz));
  const arc = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({color: C3('#ff9a6a'), dashSize: 5, gapSize: 4, toneMapped: false})); arc.computeLineDistances(); G.doorSafe.add(arc);
  const c = canvas(128, 256), g = c.getContext('2d');
  g.fillStyle = '#a9aeb4'; g.fillRect(0, 0, 128, 256); g.strokeStyle = '#6d737a'; g.lineWidth = 3; g.strokeRect(4, 4, 120, 248);
  g.beginPath(); g.moveTo(4, 130); g.lineTo(124, 130); g.stroke(); g.fillStyle = '#6d737a'; g.beginPath(); g.arc(100, 70, 5, 0, 7); g.fill(); g.beginPath(); g.arc(100, 190, 5, 0, 7); g.fill();
  G.doorSafe.add(at(box(SF.w, SF.h, SF.d, '#9ea3a9', {metalness: .45, roughness: .5}), (SF.x0 + SF.x1) / 2, SF.h / 2, .5 + SF.d / 2));
  const fr = new THREE.Mesh(new THREE.PlaneGeometry(SF.w - 2, SF.h - 2), new THREE.MeshStandardMaterial({map: ctex(c), roughness: .5, metalness: .4}));
  fr.position.set((SF.x0 + SF.x1) / 2, SF.h / 2, .5 + SF.d + .15); G.doorSafe.add(fr);
  tag(G.doorSafe, V3(L - 40, D.h + 14, D.z0 + D.w / 2), 'Дверь (открывается внутрь)', C.name);
  tag(G.doorSafe, V3((SF.x0 + SF.x1) / 2, SF.h + 14, 22), 'Сейф', C.name);
})();

/* ================= стулья и детали по фото ================= */
[125, 178].forEach(zc => { const col = '#1b1c20', x = 28;
  G.chairs.add(at(box(42, 3, 42, col), x, 44, zc)); G.chairs.add(at(box(3, 34, 40, col), x - 20, 63, zc));
  [[-18, -18], [-18, 18], [18, -18], [18, 18]].forEach(o => G.chairs.add(at(box(3, 43, 3, col), x + o[0], 21.5, zc + o[1]))); });
(function () {
  const g = G.details;
  [[60, 112], [300, 112]].forEach(p => { const m = at(box(120, 3, 8, '#f4fbff', {emissive: '#dfeeff', emissiveIntensity: 1.1}), p[0] + 60, H - 2, p[1]); m.castShadow = false; g.add(m); });
  [[150, 150], [400, 150], [276, 300]].forEach(p => { const m = shade(new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 3.5, 16), std('#f0f0f0')), false); m.position.set(p[0], H - 1.8, p[1]); g.add(m); });
  const cam = new THREE.Mesh(new THREE.SphereGeometry(6, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), std('#222222', {roughness: .3})); cam.rotation.z = -Math.PI / 2; cam.position.set(2, 205, 150); g.add(cam);
  g.add(at(box(8, 40, 30, '#f3f3ef'), L - 4, 160, 32));
  g.add(at(box(3, 12, 9, '#f5f5f2'), L - 1.5, 118, 62)); g.add(at(box(3, 12, 9, '#f5f5f2'), L - 1.5, 96, 62));
})();

/* ---------- статические размеры (не на полу) ---------- */
(function () {
  const {acGapV, acOff} = K;
  dim(G.dimRoom, V3(3, 0, W - 3), V3(3, H, W - 3), [240, 242], C.room, {lift: V3(18, 0, 0)});
  dim(G.dimShelf, V3(S.x0 - 6, 0, S.zF), V3(S.x0 - 6, S.h, S.zF), [179.5, 180], C.shelf, {lift: V3(-22, 0, 0)});
  dim(G.dimShelf, V3(S.x0 + 11, S.boards[0], S.zF + 1), V3(S.x0 + 11, S.boards[1], S.zF + 1), [S.boards[1] - S.boards[0]], C.shelf, {prefix: '≈', lift: V3(16, 0, 0)});
  dim(G.dimShelf, V3(S.x0 + 11, S.boards[1], S.zF + 1), V3(S.x0 + 11, S.boards[2], S.zF + 1), [S.boards[2] - S.boards[1]], C.shelf, {prefix: '≈', lift: V3(16, 0, 0)});
  const ya = 238.5, za = 35;
  dim(G.dimAC, V3(ac[0].x1, ya, za), V3(L, ya, za), [acOff], C.ac, {lift: V3(0, -12, 18)});
  ac.forEach((u, k) => {
    dim(G.dimAC, V3(u.x0, ya, za), V3(u.x1, ya, za), u.lv, C.ac, {lift: V3(0, 10, -18)});
    dim(G.dimAC, V3(u.x0 + 5, u.y1, 67), V3(u.x0 + 5, H, 67), [u.gap], C.ac, {lift: V3(-16, 0, 0)});
    dim(G.dimAC, V3(u.x0 + 5, u.y0, 67), V3(u.x0 + 5, u.y1, 67), [acH], C.ac, {lift: V3(-16, 0, 0)});
    if (k > 0) dim(G.dimAC, V3(u.x1, ya, za), V3(ac[k - 1].x0, ya, za), acGapV[k - 1], C.ac, {lift: V3(0, -12, 18)});
  });
  dim(G.dimAC, V3(ac[1].x0 + 25, ya, acZ0), V3(ac[1].x0 + 25, ya, acZ0 + acDz), [63, 67], C.ac, {lift: V3(26, -4, 0)});
  dim(G.dimAC, V3(ac[2].x0 + 25, ya, acZ0), V3(ac[2].x0 + 25, ya, acZ0 + acDz), [67], C.ac, {lift: V3(26, -4, 0)});
  dim(G.dimTray, V3(12, H, W - 12), V3(12, H - TRAY.drop, W - 12), [TRAY.drop], C.tray, {lift: V3(18, 0, 0)});
  dim(G.dimTray, V3(90, H - TRAY.drop - TRAY.t, W - TRAY.w), V3(90, H - TRAY.drop - TRAY.t, W), [TRAY.w], C.tray, {prefix: '≈', lift: V3(0, 10, 0)});
  const dx = L - 6;
  dim(G.dimDoor, V3(dx, 0, D.hz + 4), V3(dx, D.h, D.hz + 4), [D.h], C.door, {lift: V3(-22, 0, 0)});
  dim(G.dimDoor, V3(SF.x0 - 4, 0, .5 + SF.d), V3(SF.x0 - 4, SF.h, .5 + SF.d), [SF.h], C.door, {lift: V3(-22, 0, 0)});
})();

/* плавное открывание двери комнаты; возвращает true, пока идёт движение */
function tickRoomDoor(dt) {
  const target = SR.ui.roomDoor ? Math.PI / 2 : 0, d = target - roomDoor.ang;
  if (Math.abs(d) < .001) { if (roomDoor.ang !== target) { roomDoor.ang = target; roomDoor.pivot.rotation.y = target; roomDoor.hole.visible = target > 0; } return false; }
  roomDoor.ang += d * Math.min(1, dt * 7); roomDoor.pivot.rotation.y = roomDoor.ang; roomDoor.hole.visible = roomDoor.ang > .02; return true;
}

SR.three = {scene, renderer, cv, host, G, V3, C3, std, basic, line, shade, box, at, ctex, canvas, key, setShadows, applyTheme, tickRoomDoor, C};
SR.labels = {list: labels, make: label, tag, dim, draw: drawLabel, redrawAll: () => labels.forEach(drawLabel), update: updateLabels};
SR.gfx = {disposeObj, clearGroup, share};
applyTheme();
})();
