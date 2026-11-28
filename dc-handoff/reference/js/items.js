/* Подвижные объекты: стойки с устройствами и дверями, ящики, ячейки стелажа, размеры, замеры, заметки, подсветка. */
(function () {
'use strict';
const SR = window.SR; if (!SR.three) return;
const K = SR.K, U = SR.U, M = SR.model, T = SR.three, LB = SR.labels, GF = SR.gfx;
const {G, V3, C3, std, basic, line, shade, box, at, ctex, canvas, C} = T, {L, W, H, UH, S, ac, D, SF} = K;
const st = SR.state, rt = {};
const RIN = 9, YB = 10, OPEN_ANG = 1.85;

/* ================= кэш текстур ================= */
const texCache = new Map();
function cachedTex(key, make) { let t = texCache.get(key); if (!t) { t = GF.share(ctex(make())); texCache.set(key, t); } return t; }
function sweepTextures() {
  const used = new Set(); Object.keys(rt).forEach(id => rt[id].texKeys.forEach(k => used.add(k))); shelfKeys.forEach(k => used.add(k));
  texCache.forEach((t, k) => { if (!used.has(k)) { t.dispose(); texCache.delete(k); } });
}

/* ================= лицевые панели устройств ================= */
function fitText(g, t, maxW) { if (g.measureText(t).width <= maxW) return t; while (t.length > 1 && g.measureText(t + '…').width > maxW) t = t.slice(0, -1); return t + '…'; }
function devCanvas(d) {
  const cw = 512, ch = Math.max(24, Math.round(d.n * 47)), c = canvas(cw, ch), g = c.getContext('2d'), type = d.type || 'server', info = SR.DEV[type];
  const rnd = U.mulberry32(U.hash((d.name || '') + '|' + d.u + '|' + type));
  g.fillStyle = '#16181c'; g.fillRect(0, 0, cw, ch);
  g.fillStyle = '#2b2f35'; g.fillRect(0, 0, 22, ch); g.fillRect(cw - 22, 0, 22, ch);
  g.fillStyle = '#0c0d0f'; [[11, 9], [11, ch - 9], [cw - 11, 9], [cw - 11, ch - 9]].forEach(p => { g.beginPath(); g.arc(p[0], p[1], 3.2, 0, 7); g.fill(); });
  const x0 = 34, x1 = cw - 28, iw = x1 - x0, y0 = 4, ih = ch - 8;
  g.fillStyle = type === 'blank' ? '#1d2025' : '#1f2228'; g.fillRect(24, 2, cw - 48, ch - 4);
  const bays = (bx, bw, cols, rows) => { const gw = bw / cols, gh = ih / rows; for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) { g.fillStyle = '#0d0e11'; g.fillRect(bx + q * gw + 2, y0 + r * gh + 2, gw - 4, gh - 4); g.fillStyle = '#343941'; g.fillRect(bx + q * gw + 4, y0 + r * gh + 4, gw - 8, Math.max(2, gh - 8)); g.fillStyle = '#16181c'; g.fillRect(bx + q * gw + gw - 12, y0 + r * gh + 5, 5, Math.max(2, gh - 10)); } };
  const vents = (vx, vw) => { g.fillStyle = '#0b0c0e'; for (let y = y0 + 4; y < y0 + ih - 3; y += 6) for (let x = vx + ((y / 6 | 0) % 2 ? 3 : 0); x < vx + vw - 3; x += 7) g.fillRect(x, y, 4, 3); };
  const ports = (px, pw, cols, rows, light) => { const gw = pw / cols, ph = Math.min(15, (ih - 6) / rows - 3); for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) { const xx = px + q * gw + (q % 6 === 0 ? 2 : 0), yy = y0 + ih / 2 - rows * (ph + 3) / 2 + r * (ph + 3) + 1.5; g.fillStyle = light ? '#b9bec5' : '#0a0b0d'; g.fillRect(xx + 1, yy, gw - 3, ph); g.fillStyle = light ? '#22252a' : '#3a4048'; g.fillRect(xx + 3, yy + 2, gw - 7, Math.max(2, ph - 5)); } };
  if (type === 'server') { const cols = d.n === 1 ? 4 : (rnd() < .5 ? 4 : 8); bays(x0 + 8, iw * .62, cols, Math.max(1, d.n === 1 ? 1 : Math.min(d.n, 3))); vents(x0 + 8 + iw * .64, iw * .36 - 12); }
  else if (type === 'storage') { bays(x0 + 8, iw - 12, d.n === 1 ? 4 : 4, Math.max(1, Math.round(d.n * 1.5))); }
  else if (type === 'switch' || type === 'router') { const rows = ch >= 40 ? 2 : 1; ports(x0 + 10, iw * .74, type === 'router' ? 12 : 24, rows, false); ports(x0 + 10 + iw * .78, iw * .2, 4, rows, false); }
  else if (type === 'patch') { ports(x0 + 10, iw - 20, 24, d.n > 1 ? 2 : 1, true); }
  else if (type === 'ups') { vents(x0 + 8, iw * .34); vents(x0 + iw * .66, iw * .34 - 8); g.fillStyle = '#0a1b24'; g.fillRect(x0 + iw * .4, y0 + ih * .2, iw * .2, ih * .6); g.fillStyle = '#5fd0ff'; g.font = '600 ' + Math.min(18, ih * .32) + 'px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('230V', x0 + iw * .5, y0 + ih * .5); }
  else if (type === 'pdu') { const n = 10, gw = (iw - 70) / n; for (let q = 0; q < n; q++) { g.fillStyle = '#0a0b0d'; g.beginPath(); g.arc(x0 + 60 + q * gw + gw / 2, y0 + ih / 2, Math.min(gw * .36, ih * .36), 0, 7); g.fill(); } g.fillStyle = '#a33'; g.fillRect(x0 + 14, y0 + ih * .25, 26, ih * .5); }
  else if (type === 'kvm') { g.fillStyle = '#0d0e11'; g.fillRect(x0 + 10, y0 + ih * .3, iw - 20, ih * .4); g.fillStyle = '#4a515a'; g.fillRect(x0 + iw * .35, y0 + ih * .42, iw * .3, Math.max(3, ih * .16)); }
  else if (type === 'other') { vents(x0 + 8, iw - 12); }
  g.fillStyle = info.c; g.fillRect(24, 2, 7, ch - 4);
  if (!d.decor && d.name) {
    const fs = Math.max(20, Math.min(30, ch * .62)); g.font = '600 ' + fs + 'px "IBM Plex Sans",system-ui,sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
    const t = fitText(g, d.name, iw * .7), tw = g.measureText(t).width;
    g.fillStyle = 'rgba(8,9,11,.82)'; g.fillRect(x0 + 2, ch / 2 - fs * .68, tw + 16, fs * 1.36);
    g.fillStyle = '#f4f6f8'; g.fillText(t, x0 + 10, ch / 2 + 1);
  }
  return c;
}
/* светодиоды: группы 0 зелёный, 1 и 2 мигающий зелёный, 3 жёлтый, 4 синий. Координаты в см от центра лицевой панели. */
function devLeds(d, fw) {
  const type = d.type || 'server', out = [], hh = d.n * UH / 2, rnd = U.mulberry32(U.hash('led' + (d.name || '') + d.u + type)), xr = -(fw / 2 - 3.6);
  if (type === 'server' || type === 'storage' || type === 'kvm') { out.push({x: xr, y: hh - 1.6, g: 0}); if (type !== 'kvm') out.push({x: xr - 1.3, y: hh - 1.6, g: rnd() < .5 ? 1 : 2}); if (rnd() < .12) out.push({x: xr - 2.6, y: hh - 1.6, g: 3}); if (type === 'storage') for (let i = 0; i < 4; i++) out.push({x: fw / 2 - 6 - i * 10, y: -hh + 1.2, g: 1 + (i % 2)}); }
  else if (type === 'switch' || type === 'router') { const n = type === 'router' ? 6 : 12; for (let i = 0; i < n; i++) if (rnd() < .7) out.push({x: fw / 2 - 5.2 - i * (fw * .68 / n), y: hh - .9, g: rnd() < .5 ? 1 : 2}); out.push({x: xr, y: 0, g: 4}); }
  else if (type === 'ups') { out.push({x: 0, y: -hh + 1.4, g: 0}); }
  else if (type === 'pdu') { out.push({x: fw / 2 - 5, y: hh - 1.2, g: 3}); }
  return out;
}
const LED_BASE = ['#3dff78', '#3dff78', '#3dff78', '#ffb53d', '#4db8ff'].map(c => C3(c));
const LEDM = LED_BASE.map(c => GF.share(new THREE.MeshBasicMaterial({color: c.clone(), toneMapped: false})));
const ledGeo = GF.share(new THREE.PlaneGeometry(.8, .44).rotateY(Math.PI));
const unitEdges = GF.share(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)));

function perfCanvas() { const c = canvas(64, 64), g = c.getContext('2d'); g.fillStyle = '#1b1d22'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#050607'; for (let r = 0; r < 8; r++) for (let q = 0; q < 8; q++) { g.beginPath(); g.arc(q * 8 + (r % 2 ? 4 : 0) + 2, r * 8 + 2, 2.1, 0, 7); g.fill(); } return c; }
const perfBase = GF.share(ctex(perfCanvas()));
function uStripCanvas(Un) { const c = canvas(28, Un * 24), g = c.getContext('2d'); g.fillStyle = '#30343a'; g.fillRect(0, 0, 28, Un * 24); g.font = '600 13px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let u = 1; u <= Un; u++) { const y = (Un - u) * 24; g.fillStyle = '#16181b'; g.fillRect(0, y, 28, 1); g.fillStyle = '#c9cfd6'; g.fillText(String(u), 14, y + 13); } return c; }

function makeDecor(seed, Un) {
  const rnd = U.mulberry32(seed), tr = U.mulberry32(seed ^ 0x51ed), out = []; let u = 1;
  while (u <= Un) { if (rnd() < .18) { u += 1; continue; } const n = rnd() < .6 ? 1 : (rnd() < .7 ? 2 : 4); if (u + n - 1 > Un) break;
    const q = tr(); out.push({u, n, decor: true, name: '', type: n === 4 ? (q < .5 ? 'storage' : 'ups') : (q < .6 ? 'server' : q < .78 ? 'switch' : q < .9 ? 'patch' : 'storage')}); u += n; }
  return out;
}

/* ================= постройка объекта ================= */
function dropItem(id) {
  const r = rt[id]; if (!r) return null;
  G.racks.remove(r.group); GF.disposeObj(r.group); delete rt[id]; return r;
}
function tagText(it) {
  if (it.kind !== 'rack') return it.name;
  const s = M.rackStats(it); if (!s.known) return it.name;
  return it.name + '\n' + s.used + '/' + s.U + 'U' + (s.pw ? ' · ' + U.fmtW(s.pw) : '');
}
function place(it) { const r = rt[it.id]; if (!r) return; r.group.position.set(it.cx, 0, it.cz); r.group.rotation.y = -it.rot * Math.PI / 180; }
function buildItem(it) {
  const old = dropItem(it.id);
  const r = rt[it.id] = {group: new THREE.Group(), frame: [], meshes: [], doorMeshes: [], devMeshes: [], devMap: new Map(), doors: [], leds: [], ang: old ? old.ang : 0, open: old ? old.open : false, texKeys: [], doorMat: null, doorBase: 1};
  const g = r.group; G.racks.add(g);
  const add = (m, pick) => { g.add(m); m.userData.itemId = it.id; if (pick !== false) r.meshes.push(m); return m; };
  if (it.kind === 'rack') buildRack(it, r, add);
  else { const m = std(it.color || '#3a4452', {roughness: .6, metalness: .25}); r.frame.push(m); add(at(shade(new THREE.Mesh(new THREE.BoxGeometry(it.w, it.h, it.d), m)), 0, it.h / 2, 0)); }
  r.tag = LB.tag(g, V3(0, it.h + (it.kind === 'rack' ? 21 : 13), 0), () => tagText(it), C.name);
  place(it); applyDoorMode(it);
}
function buildRack(it, r, add) {
  const w = it.w, d = it.d, h = it.h, t = 1.5, g = r.group;
  const fm = std('#1b1d21', {roughness: .5, metalness: .6}), cap = std('#26292e', {roughness: .45, metalness: .6});
  r.frame.push(fm, cap);
  const part = (bw, bh, bd, m, x, y, z) => add(at(shade(new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), m)), x, y, z));
  part(t, h, d, fm, -w / 2 + t / 2, h / 2, 0); part(t, h, d, fm, w / 2 - t / 2, h / 2, 0); part(w, h, t, fm, 0, h / 2, d / 2 - t / 2);
  part(w + .6, 1.5, d + .6, cap, 0, h + .75, 0); part(w, 5, d, cap, 0, 2.5, 0);
  const Un = M.unitsOf(it), fw = Math.min(48.26, w - 9), zf = -d / 2 + RIN, railM = std('#3a3e45', {metalness: .7, roughness: .4});
  [-1, 1].forEach(sx => part(3.4, Un * UH, 1.2, railM, sx * (fw / 2 + 2.1), YB + Un * UH / 2, zf + 1));
  const uk = 'ustrip|' + Un; r.texKeys.push(uk);
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(2.6, Un * UH), basic({map: cachedTex(uk, () => uStripCanvas(Un))})); strip.rotation.y = Math.PI; strip.position.set(-(fw / 2 + 2.1), YB + Un * UH / 2, zf + .34); g.add(strip);

  const list = it.devices !== null ? it.devices : makeDecor(U.hash(it.id), Un), sideM = std('#22252a', {roughness: .55, metalness: .5});
  const ledPos = [[], [], [], [], []];
  list.forEach(dv => {
    const info = SR.DEV[dv.type] || SR.DEV.server, dd = Math.max(1.5, Math.min(info.d, d - RIN - 8)), bh = dv.n * UH - .3, yc = YB + (dv.u - 1) * UH + dv.n * UH / 2;
    const key = 'dev|' + dv.type + '|' + dv.n + '|' + (dv.decor ? '~' + dv.u : dv.name); r.texKeys.push(key);
    const front = new THREE.MeshStandardMaterial({map: cachedTex(key, () => devCanvas(dv)), roughness: .55, metalness: .3});
    const m = shade(new THREE.Mesh(new THREE.BoxGeometry(fw, bh, dd), [sideM, sideM, sideM, sideM, sideM, front]), false, true);
    m.position.set(0, yc, zf + dd / 2); m.userData.itemId = it.id; g.add(m);
    if (!dv.decor) { m.userData.dev = dv; r.devMap.set(dv, m); }
    r.devMeshes.push(m);
    devLeds(dv, fw).forEach(p => ledPos[p.g].push(V3(p.x, yc + p.y, zf - .06)));
  });
  const mtx = new THREE.Matrix4();
  ledPos.forEach((arr, gi) => { if (!arr.length) return; const im = new THREE.InstancedMesh(ledGeo, LEDM[gi], arr.length); arr.forEach((p, i) => { mtx.makeTranslation(p.x, p.y, p.z); im.setMatrixAt(i, mtx); }); im.frustumCulled = false; im.visible = SR.ui.leds; im.userData.noPick = true; g.add(im); r.leds.push(im); });

  /* двери: стеклянная одна створка, перфорированная — две */
  const fwd = w - 3, fh = h - 8, zd = -d / 2 - .5, bar = std('#101113', {roughness: .5, metalness: .6});
  let dm;
  if (it.glass) { dm = std('#14171b', {transparent: true, opacity: .32, roughness: .15, metalness: .4, depthWrite: false}); r.doorBase = .32; }
  else { const tx = perfBase.clone(); tx.needsUpdate = true; tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(fwd / 12, fh / 6); dm = new THREE.MeshStandardMaterial({map: tx, roughness: .6, metalness: .4, transparent: true, opacity: 1}); r.doorBase = 1; }
  r.doorMat = dm;
  const leaf = (hx, dir, lw, handleX) => {
    const hg = new THREE.Group(); hg.position.set(hx, 0, zd); g.add(hg); r.doors.push({grp: hg, dir});
    const put = (m, x, y, z) => { m.position.set(x, y, z); m.userData.itemId = it.id; m.userData.door = true; hg.add(m); r.doorMeshes.push(m); return m; };
    const cxl = dir * lw / 2;
    put(new THREE.Mesh(new THREE.BoxGeometry(lw - (it.glass ? 5 : .6), fh - (it.glass ? 5 : 0), .5), dm), cxl, fh / 2 + 4, 0).castShadow = !it.glass;
    if (it.glass) [[lw, 2.6, cxl, fh + 2.7], [lw, 2.6, cxl, 5.3], [2.6, fh, dir * 1.3, fh / 2 + 4], [2.6, fh, dir * (lw - 1.3), fh / 2 + 4]].forEach(f => put(shade(new THREE.Mesh(new THREE.BoxGeometry(f[0], f[1], .9), bar)), f[2], f[3], 0));
    put(shade(new THREE.Mesh(new THREE.BoxGeometry(2, 15, 2.2), std('#b9bdc3', {metalness: .8, roughness: .3})), true, false), dir * handleX, 100, -1.3);
  };
  if (it.glass) leaf(-fwd / 2, 1, fwd, fwd - 5);
  else { leaf(-fwd / 2, 1, fwd / 2, fwd / 2 - 3.5); leaf(fwd / 2, -1, fwd / 2, fwd / 2 - 3.5); }
  r.doors.forEach(o => { o.grp.rotation.y = o.dir * r.ang; });
}
function applyDoorMode(it) {
  const r = rt[it.id]; if (!r || !r.doorMat) return;
  const ghost = SR.ui.doorMode === 'ghost';
  r.doorMat.opacity = ghost ? (it.glass ? .1 : .16) : r.doorBase; r.doorMat.depthWrite = !ghost && !it.glass;
}
function doorsPickable(it, r) { return SR.ui.doorMode === 'closed' && !r.open && !it.glass && r.ang < .05; }
function buildAll() {
  Object.keys(rt).forEach(dropItem);
  st.items.forEach(buildItem); rebuildShelf(); rebuildMeasure(null); rebuildNotes(); sweepTextures(); SR.dirty = true;
}
function removeItem(it) { dropItem(it.id); }
function toggleDoor(it) { const r = rt[it.id]; if (r && r.doors.length) { r.open = !r.open; return r.open; } return false; }
function doorOpen(it) { const r = rt[it.id]; return !!(r && r.open); }

/* ================= анимация: двери и светодиоды ================= */
let ledPhase = -1;
function tick(dt, now) {
  let moving = false;
  for (const id in rt) { const r = rt[id]; if (!r.doors.length) continue;
    const target = (SR.ui.doorMode === 'open' || r.open) ? OPEN_ANG : 0, dlt = target - r.ang;
    if (Math.abs(dlt) > .002) { r.ang += dlt * Math.min(1, dt * 6); moving = true; } else if (r.ang !== target) r.ang = target; else continue;
    r.doors.forEach(o => { o.grp.rotation.y = o.dir * r.ang; }); }
  if (SR.ui.leds) { const ph = Math.floor(now / 140); if (ph !== ledPhase) { ledPhase = ph;
    const b1 = (U.hash('a' + ph) & 3) ? 1 : .12, b2 = (U.hash('b' + (ph >> 1)) & 1) ? 1 : .12, b3 = (ph >> 3) & 1 ? 1 : .25;
    LEDM[1].color.copy(LED_BASE[1]).multiplyScalar(b1); LEDM[2].color.copy(LED_BASE[2]).multiplyScalar(b2); LEDM[3].color.copy(LED_BASE[3]).multiplyScalar(b3); } }
  return moving;
}
function setLeds(on) { for (const id in rt) rt[id].leds.forEach(m => { m.visible = on; }); }

/* ================= окраска: конфликты и режим заполненности ================= */
const heat = f => new THREE.Color().setHSL((1 - U.clamp(f, 0, 1)) * .33, .9, .32).convertSRGBToLinear();
function updateTints() {
  const mode = SR.ui.colorMode; let maxPw = 1;
  if (mode === 'power') st.items.forEach(it => { if (it.kind === 'rack') maxPw = Math.max(maxPw, M.rackStats(it).pw); });
  st.items.forEach(it => { const r = rt[it.id]; if (!r) return;
    let c = null;
    if (M.conflicts(it).length) c = C3('#7a1616');
    else if (mode !== 'none' && it.kind === 'rack') { const s = M.rackStats(it); if (s.known) c = heat(mode === 'fill' ? s.used / s.U : s.pw / maxPw); }
    r.frame.forEach(m => { if (c) m.emissive.copy(c); else m.emissive.setRGB(0, 0, 0); }); });
}

/* ================= стелаж: оборудование в ячейках ================= */
const slotPick = [], shelfKeys = [];
const slotH = row => row === 0 ? 58 : S.boards[3 - row] - 4 - S.boards[2 - row];
(function () { for (let n = 1; n <= M.SLOTS; n++) { const s = M.slotInfo(n), hh = slotH(s.row);
  const m = new THREE.Mesh(new THREE.BoxGeometry(S.cellW - .5, hh, S.d - 1), basic({color: '#ffffff'})); m.position.set(s.xc, s.y + hh / 2, S.z0 + S.d / 2); m.visible = false; m.userData.slot = n; G.shelf.add(m); slotPick.push(m); } })();
function towerCanvas(name) {
  const c = canvas(96, 212), g = c.getContext('2d'); g.fillStyle = '#1c1f24'; g.fillRect(0, 0, 96, 212); g.strokeStyle = '#33383f'; g.lineWidth = 2; g.strokeRect(3, 3, 90, 206);
  g.fillStyle = '#0d0e11'; [44, 62, 80].forEach(y => g.fillRect(12, y, 72, 12)); for (let y = 120; y < 196; y += 7) g.fillRect(14, y, 68, 3);
  g.fillStyle = '#3dff78'; g.beginPath(); g.arc(78, 104, 3.5, 0, 7); g.fill();
  g.fillStyle = '#e9edf1'; g.fillRect(8, 8, 80, 26); g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let fs = 15; g.font = '600 ' + fs + 'px "IBM Plex Sans",system-ui,sans-serif'; while (fs > 9 && g.measureText(name).width > 74) { fs--; g.font = '600 ' + fs + 'px "IBM Plex Sans",system-ui,sans-serif'; }
  g.fillText(fitText(g, name, 74), 48, 22); return c;
}
function rebuildShelf() {
  GF.clearGroup(G.equip); shelfKeys.length = 0;
  if (st.shelf === null) {
    /* условное наполнение: та же случайная раскладка, что была в первой версии модели */
    const rnd = U.mulberry32(42), pal = ['#1b1d22', '#23262c', '#2b2e35', '#c9cdd2', '#dfe2e5'], acc = ['#2dff6a', '#37b4ff', '#d34bff', '#ffb84d'];
    S.boards.forEach((yb, bi) => { for (let i = 0; i < S.cells; i++) {
      if (rnd() < .2) continue;
      const w = 19 + rnd() * 4, d = 42 + rnd() * 5, h = 42 + rnd() * 10, xc = S.x0 + S.cellW * (i + .5) + (rnd() - .5) * 4;
      if (bi === 2 && ac.some(u => xc + w / 2 > u.x0 - 3 && xc - w / 2 < u.x1 + 3)) continue;
      G.equip.add(at(box(w, h, d, pal[Math.floor(rnd() * pal.length)], {roughness: .5, metalness: .3}), xc, yb + h / 2, S.zF - 4 - d / 2));
      if (rnd() < .45) { const p = new THREE.Mesh(new THREE.PlaneGeometry(w * .7, h * .6), basic({color: acc[Math.floor(rnd() * acc.length)]})); p.position.set(xc, yb + h / 2, S.zF - 4 + .2); G.equip.add(p); }
    } });
    return;
  }
  for (let n = 1; n <= M.SLOTS; n++) { const cell = st.shelf[n]; if (!cell) continue; const s = M.slotInfo(n), w = 20, d = 46, h = 44;
    const key = 'tower|' + cell.name; shelfKeys.push(key);
    const body = std('#22252b', {roughness: .5, metalness: .35}), front = new THREE.MeshStandardMaterial({map: cachedTex(key, () => towerCanvas(cell.name)), roughness: .5, metalness: .3});
    const m = shade(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [body, body, body, body, front, body])); m.position.set(s.xc, s.y + h / 2, S.zF - 4 - d / 2); G.equip.add(m); }
}

/* ================= размеры на полу (общие для 3D и плана) ================= */
function floorDims() {
  const out = [];
  out.push({g: 'dimRoom', a: [0, W + 28], b: [L, W + 28], vals: [554, 555]});
  out.push({g: 'dimRoom', a: [-28, 0], b: [-28, W], vals: [384, 385]});
  const R = st.items.filter(i => i.orig && i.rot === 0).sort((p, q) => p.cx - q.cx);
  if (R.length) {
    const zl = Math.min.apply(null, R.map(r => M.fp(r).z0)) - 16, rr = R.map(M.fp);
    out.push({g: 'dimRacks', a: [0, zl], b: [rr[0].x0, zl], vals: [rr[0].x0]});
    for (let k = 1; k < R.length; k++) out.push({g: 'dimRacks', a: [rr[k - 1].x1, zl], b: [rr[k].x0, zl], vals: [rr[k].x0 - rr[k - 1].x1]});
    const last = rr[rr.length - 1]; out.push({g: 'dimRacks', a: [last.x1, zl], b: [L, zl], vals: [L - last.x1]});
    R.forEach(r => { const f = M.fp(r);
      if (f.z0 > S.zF + .5) out.push({g: 'dimRacks', a: [r.cx, S.zF], b: [r.cx, f.z0], vals: [f.z0 - S.zF]});
      if (f.z1 < W - .5) out.push({g: 'dimRacks', a: [r.cx, f.z1], b: [r.cx, W], vals: [W - f.z1]}); });
  }
  out.push({g: 'dimShelf', a: [S.x0, 105], b: [S.x1, 105], vals: [S.len]});
  out.push({g: 'dimShelf', a: [0, 105], b: [S.x0, 105], vals: [20, 30], lift: [0, 8, 16]});
  out.push({g: 'dimShelf', a: [S.x1, 105], b: [L, 105], vals: [80, 100]});
  out.push({g: 'dimShelf', a: [12, S.z0], b: [12, S.zF], vals: [S.d], lift: [-16, 8, 0]});
  /* размеры двери снаружи правой стены, чтобы не спорить с размерами сейфа */
  const dx = L + 28;
  out.push({g: 'dimDoor', a: [dx, 0], b: [dx, D.z0], vals: [D.z0], lift: [14, 8, 0]});
  out.push({g: 'dimDoor', a: [dx, D.z0], b: [dx, D.hz], vals: [D.w], lift: [14, 8, 0]});
  out.push({g: 'dimDoor', a: [SF.x0, 48], b: [SF.x1, 48], vals: [SF.w], lift: [0, 8, 10]});
  out.push({g: 'dimDoor', a: [SF.x0 - 4, .5], b: [SF.x0 - 4, .5 + SF.d], vals: [SF.d], lift: [-14, 8, 0]});
  return out;
}
const DIMCOL = {dimRoom: C.room, dimRacks: C.racks, dimShelf: C.shelf, dimDoor: C.door};
function rebuildDims() {
  ['dimRoom', 'dimRacks', 'dimShelf', 'dimDoor'].forEach(n => GF.clearGroup(G[n].userData.dyn));
  floorDims().forEach(d => { LB.dim(G[d.g].userData.dyn, V3(d.a[0], 1, d.a[1]), V3(d.b[0], 1, d.b[1]), d.vals, DIMCOL[d.g], {prefix: d.prefix, lift: d.lift ? V3(d.lift[0], d.lift[1], d.lift[2]) : undefined}); });
  const g = G.dimRacks.userData.dyn;
  st.items.forEach(it => {
    const f = M.fp(it), topY = it.h + 3;
    LB.dim(g, V3(f.x0, topY, f.z0 - 6), V3(f.x1, topY, f.z0 - 6), [f.fw], C.racks, {lift: V3(0, 9, -14), prio: 2});
    LB.dim(g, V3(it.cx, topY, f.z0), V3(it.cx, topY, f.z1), [f.fd], C.racks, {lift: V3(0, 9, 14), prio: 2});
    LB.dim(g, V3(f.x0 - 3, 0, f.z0 - 3), V3(f.x0 - 3, it.h, f.z0 - 3), [it.h], C.racks, {lift: V3(-20, 0, 0), prio: 2});
  });
}
/* живые зазоры выбранного объекта и линии привязки */
function drawLive(guide) {
  GF.clearGroup(G.dimLive); GF.clearGroup(G.guides);
  const it = SR.sel.it; if (!it || SR.mode !== 'edit') return;
  ['l', 'r', 'u', 'd'].forEach(k => { const r = M.rayDist(it, k); if (r.v > .05) LB.dim(G.dimLive, V3(r.a[0], 1.5, r.a[1]), V3(r.b[0], 1.5, r.b[1]), [r.v], C.live, {lift: V3(0, 8, 0), prio: 9}); });
  if (guide) { const pts = [];
    if (guide.gx !== null && guide.gx !== undefined) pts.push(V3(guide.gx, 1.2, 0), V3(guide.gx, 1.2, W));
    if (guide.gz !== null && guide.gz !== undefined) pts.push(V3(0, 1.2, guide.gz), V3(L, 1.2, guide.gz));
    if (pts.length) { const ln = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({color: C3('#ff5fa2'), dashSize: 6, gapSize: 4, depthTest: false, transparent: true, toneMapped: false})); ln.computeLineDistances(); ln.renderOrder = 997; G.guides.add(ln); } }
}

/* ================= замеры и заметки ================= */
const dot = GF.share(new THREE.SphereGeometry(1, 14, 10));
function marker(p, color, r) { const m = new THREE.Mesh(dot, basic({color, depthTest: false, transparent: true})); m.scale.setScalar(r || 2.2); m.position.copy(p); m.renderOrder = 1000; return m; }
function seg(a, b, color) { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), line(color, {depthTest: false, transparent: true})); l.renderOrder = 999; return l; }
function measText(a, b) { const d = a.distanceTo(b); return U.fmt([d]) + '\nΔx ' + U.numU(Math.abs(a.x - b.x)) + ' · Δy ' + U.numU(Math.abs(a.y - b.y)) + ' · Δz ' + U.numU(Math.abs(a.z - b.z)); }
const mid = (a, b) => a.clone().add(b).multiplyScalar(.5).add(V3(0, 10, 0));
function rebuildMeasure(p) {
  GF.clearGroup(G.measure);
  st.measures.forEach((m, i) => { const a = V3(m.a[0], m.a[1], m.a[2]), b = V3(m.b[0], m.b[1], m.b[2]);
    G.measure.add(marker(a, C.live), marker(b, C.live), seg(a, b, C.live));
    const s = LB.make(() => (i + 1) + ' · ' + measText(a, b), C.live, {prio: 8}); s.position.copy(mid(a, b)); G.measure.add(s); });
  if (!p) return;
  if (p.a) { G.measure.add(marker(p.a, C.live));
    if (p.hover) { G.measure.add(seg(p.a, p.hover, C.meas), marker(p.hover, C.meas, 1.6)); const s = LB.make(() => measText(p.a, p.hover), C.meas, {prio: 10}); s.position.copy(mid(p.a, p.hover)); G.measure.add(s); } }
  else if (p.hover) G.measure.add(marker(p.hover, C.meas, 1.6));
}
function rebuildNotes() {
  GF.clearGroup(G.notes);
  st.notes.forEach(n => { const p = V3(n.p[0], n.p[1], n.p[2]); G.notes.add(marker(p, C.note, 2));
    const s = LB.make(() => n.t, '#7a5200', {prio: 7, fill: 'rgba(255,210,122,.96)', ink: '#231700', pin: true}); s.position.copy(p).add(V3(0, 4, 0)); G.notes.add(s); });
}

/* ================= подсветка выбранного и наведённого ================= */
function outline(color, opacity) { const l = new THREE.LineSegments(unitEdges, line(color, {depthTest: false, transparent: true, opacity})); l.renderOrder = 996; l.visible = false; G.hi.add(l); return l; }
const hiSel = outline(C.sel, 1), hiSub = outline('#ffffff', 1), hiHover = outline('#8fd3ff', .9);
let hover = null;
const wpos = new THREE.Vector3();
function fit(l, t) {
  if (!t) { l.visible = false; return; }
  if (t.slot) { const s = M.slotInfo(t.slot), hh = slotH(s.row); l.position.set(s.xc, s.y + hh / 2, S.z0 + S.d / 2); l.scale.set(S.cellW - .5, hh, S.d - 1); l.rotation.y = 0; l.visible = G.shelf.visible; return; }
  const it = t.it, r = it && rt[it.id]; if (!r) { l.visible = false; return; }
  if (t.dev) { const m = r.devMap.get(t.dev); if (!m) { l.visible = false; return; } const p = m.geometry.parameters; m.getWorldPosition(wpos); l.position.copy(wpos); l.scale.set(p.width + .6, p.height + .3, p.depth + .6); }
  else { l.position.set(it.cx, it.h / 2, it.cz); l.scale.set(it.w + .8, it.h + .8, it.d + .8); }
  l.rotation.y = -it.rot * Math.PI / 180; l.visible = G.racks.visible;
}
function updateHi() {
  const s = SR.sel;
  fit(hiSel, s.it ? {it: s.it} : null);
  fit(hiSub, s.it && s.dev ? {it: s.it, dev: s.dev} : (s.slot ? {slot: s.slot} : null));
  const same = hover && ((hover.slot && hover.slot === s.slot) || (hover.it && hover.it === s.it && (hover.dev || null) === (s.dev || null)));
  fit(hiHover, same ? null : hover);
}

/* ================= списки для выбора лучом ================= */
const STATIC_GROUPS = ['room', 'ceiling', 'shelf', 'ac', 'tray', 'doorSafe', 'chairs', 'details'];
let staticCache = null;
function staticMeshes() {
  if (!staticCache) { staticCache = {}; STATIC_GROUPS.forEach(n => { const arr = staticCache[n] = []; G[n].traverse(o => { if (o.isMesh && !o.userData.noPick && o.userData.slot === undefined) arr.push(o); }); }); }
  const out = []; STATIC_GROUPS.forEach(n => { if (G[n].visible) staticCache[n].forEach(m => out.push(m)); }); return out;
}
function itemMeshes(withDevices) {
  const out = []; if (!G.racks.visible) return out;
  st.items.forEach(it => { const r = rt[it.id]; if (!r) return; r.meshes.forEach(m => out.push(m)); if (withDevices) r.devMeshes.forEach(m => out.push(m)); if (doorsPickable(it, r)) r.doorMeshes.forEach(m => out.push(m)); });
  return out;
}
/* всё, по чему можно щёлкнуть: объекты, устройства, ячейки стелажа и неподвижные предметы, которые их заслоняют */
function pickables() { const out = itemMeshes(true); if (G.shelf.visible) slotPick.forEach(m => out.push(m)); return out.concat(staticMeshes()); }
/* твёрдая геометрия для линейки и точки опоры камеры */
function solids() { const out = itemMeshes(true).concat(staticMeshes()); if (G.equip.visible) G.equip.children.forEach(m => { if (m.isMesh) out.push(m); }); return out; }

/* ================= выбор ================= */
function select(it, dev) { SR.sel.it = it || null; SR.sel.dev = it && dev ? dev : null; if (it) SR.sel.slot = null; SR.dirty = true; SR.emit('sel'); }
function selectSlot(n) { SR.sel.slot = n || null; if (n) { SR.sel.it = null; SR.sel.dev = null; } SR.dirty = true; SR.emit('sel'); }
SR.select = select; SR.selectSlot = selectSlot;

SR.items = {rt, buildAll, buildItem, removeItem, place, applyDoorMode, toggleDoor, doorOpen, tick, setLeds, updateTints, rebuildShelf, floorDims, rebuildDims, drawLive,
  rebuildMeasure, rebuildNotes, updateHi, setHover: t => { hover = t; }, pickables, solids, sweepTextures, slotH,
  redrawTag: it => { const r = rt[it.id]; if (r && r.tag) LB.draw(r.tag); }};
})();
