/* Инструменты: выбор, перетаскивание, линейка, заметки, горячие клавиши и операции правки. */
(function () {
'use strict';
const SR = window.SR; if (!SR.three) return;
const K = SR.K, U = SR.U, M = SR.model, T = SR.three, I = SR.items, {V3, cv, host, G} = T, {L, W, H} = K, st = SR.state;
SR.mode = 'view';
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), floorPlane = new THREE.Plane(V3(0, 1, 0), 0);
function setRay(x, y) { const r = cv.getBoundingClientRect(); ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, SR.cam.active); }
function floorPoint() { const p = new THREE.Vector3(); return ray.ray.intersectPlane(floorPlane, p) && Math.abs(p.x) < 5000 && Math.abs(p.z) < 5000 ? p : null; }

/* ---------- что под курсором ---------- */
function pickObject(x, y) {
  setRay(x, y); const hit = ray.intersectObjects(I.pickables(), false)[0]; if (!hit) return null;
  const ud = hit.object.userData;
  if (ud.slot !== undefined) return {slot: ud.slot, point: hit.point};
  if (ud.itemId) { const it = M.itemById(ud.itemId); if (it) return {it, dev: ud.dev || null, point: hit.point}; }
  return {point: hit.point};
}
function pickSurface(x, y) { setRay(x, y); const hit = ray.intersectObjects(I.solids(), false)[0]; return hit ? hit.point.clone() : floorPoint(); }
/* точка для линейки: поверхность под курсором с прилипанием к ближайшему углу предмета */
const bb = new THREE.Box3();
function pickPoint(x, y) {
  setRay(x, y); const hit = ray.intersectObjects(I.solids(), false)[0]; if (!hit) return floorPoint();
  const p = hit.point.clone(); bb.setFromObject(hit.object); let bd = 7, bp = null;
  [bb.min.x, bb.max.x].forEach(cx => [bb.min.y, bb.max.y].forEach(cy => [bb.min.z, bb.max.z].forEach(cz => { const c = V3(cx, cy, cz), d = c.distanceTo(p); if (d < bd) { bd = d; bp = c; } })));
  return bp || p;
}
SR.pick = {object: pickObject, surface: pickSurface, point: pickPoint};

/* ---------- режимы ---------- */
const P = {a: null, hover: null};
function setMode(m) {
  if (SR.cam.walking()) SR.cam.setWalk(false);
  SR.mode = m; P.a = null; P.hover = null; I.rebuildMeasure(null);
  cv.style.cursor = m === 'measure' || m === 'note' ? 'crosshair' : '';
  SR.dirty = true; SR.emit('mode');
}
SR.setMode = setMode;

/* ---------- операции правки ---------- */
function changed() { SR.dirty = true; SR.history.commit(); }
function addItem(o) {
  const it = {id: SR.nextId(), kind: o.kind, name: o.name, w: o.w, d: o.d, h: o.h, rot: o.rot || 0, glass: !!o.glass, color: o.color || null, devices: o.devices !== undefined ? o.devices : (o.kind === 'rack' ? [] : null), orig: false};
  const p = o.cx !== undefined ? {cx: o.cx, cz: o.cz} : M.findFree(it); it.cx = p.cx; it.cz = p.cz;
  st.items.push(it); I.buildItem(it); SR.select(it); changed(); return it;
}
function rotateSel() { const it = SR.sel.it; if (!it) return; it.rot = (it.rot + 90) % 360; I.place(it); changed(); }
function deleteSel() { const it = SR.sel.it; if (!it) return; SR.select(null); st.items.splice(st.items.indexOf(it), 1); I.removeItem(it); changed(); SR.emit('toast', 'Удалено: ' + it.name + '. Ctrl+Z вернёт.'); }
function duplicateSel() {
  const s = SR.sel.it; if (!s) return; const f = M.fp(s);
  const c = {kind: s.kind, name: s.name + ' (копия)', w: s.w, d: s.d, h: s.h, rot: s.rot, glass: s.glass, color: s.color, devices: s.devices ? s.devices.map(x => Object.assign({}, x)) : (s.kind === 'rack' ? [] : null)};
  const probe = Object.assign({id: '~', cx: s.cx + f.fw + 5, cz: s.cz}, c);
  if (M.conflicts(probe).length === 0) { c.cx = probe.cx; c.cz = probe.cz; }
  addItem(c);
}
function homeSel() { const it = SR.sel.it, b = it && M.baseOf(it); if (!b) return; Object.assign(it, {cx: b.cx, cz: b.cz, w: b.w, d: b.d, h: b.h, rot: 0}); I.buildItem(it); changed(); }
SR.edit = {addItem, rotateSel, deleteSel, duplicateSel, homeSel, changed};

/* ---------- указатель ---------- */
let drag = null, downAt = null, lastMove = null, moveSeen = false, overCanvas = false;
host.addEventListener('pointerdown', ev => {
  if (ev.target !== cv || ev.button !== 0 || SR.cam.walking()) return;
  downAt = {x: ev.clientX, y: ev.clientY};
  if (SR.mode !== 'edit') return;
  const h = pickObject(ev.clientX, ev.clientY); if (!h || !h.it) return;
  SR.select(h.it, h.dev); const p = floorPoint(); if (!p) return;
  drag = {it: h.it, ox: h.it.cx - p.x, oz: h.it.cz - p.z, moved: false, guide: null}; SR.cam.controls.enabled = false; ev.stopPropagation();
}, true);
window.addEventListener('pointermove', ev => {
  lastMove = {x: ev.clientX, y: ev.clientY, shift: ev.shiftKey}; moveSeen = true; overCanvas = ev.target === cv;
  if (!drag) return;
  setRay(ev.clientX, ev.clientY); const p = floorPoint(); if (!p) return;
  const s = M.snapPos(drag.it, p.x + drag.ox, p.z + drag.oz);
  if (s.cx !== drag.it.cx || s.cz !== drag.it.cz) { drag.it.cx = s.cx; drag.it.cz = s.cz; drag.moved = true; I.place(drag.it); SR.dirty = true; }
  drag.guide = s;
});
function axisLock(a, p) { const d = p.clone().sub(a), ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z); const q = a.clone(); if (ax >= ay && ax >= az) q.x = p.x; else if (ay >= az) q.y = p.y; else q.z = p.z; return q; }
window.addEventListener('pointerup', ev => {
  if (drag) { const moved = drag.moved; drag = null; SR.cam.controls.enabled = !SR.cam.walking(); SR.dirty = true; downAt = null; if (moved) SR.history.commit(); return; }
  if (!downAt) return;
  const dist = Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y); downAt = null;
  if (dist > 5 || ev.target !== cv || SR.cam.walking()) return;
  if (SR.mode === 'view' || SR.mode === 'edit') {
    const h = pickObject(ev.clientX, ev.clientY);
    if (h && h.slot) SR.selectSlot(h.slot); else if (h && h.it) SR.select(h.it, h.dev); else { if (SR.sel.slot) SR.selectSlot(null); SR.select(null); }
  } else if (SR.mode === 'measure') {
    let p = pickPoint(ev.clientX, ev.clientY); if (!p) return;
    if (!P.a) { P.a = p; P.hover = null; } else { if (ev.shiftKey) p = axisLock(P.a, p); st.measures.push({a: P.a.toArray(), b: p.toArray()}); P.a = null; P.hover = null; SR.history.commit(); }
    I.rebuildMeasure(P); SR.emit('annot');
  } else if (SR.mode === 'note') {
    const p = pickPoint(ev.clientX, ev.clientY); if (p) SR.emit('note-at', p.toArray());
  }
});
cv.addEventListener('dblclick', ev => {
  if (SR.cam.walking() || SR.mode === 'measure' || SR.mode === 'note') return;
  const h = pickObject(ev.clientX, ev.clientY);
  if (h && h.slot) SR.cam.focusSlot(h.slot); else if (h && h.it && h.dev) SR.cam.focusDev(h.it, h.dev); else if (h && h.it) SR.cam.focusItem(h.it);
  else { const p = pickSurface(ev.clientX, ev.clientY); if (p) SR.cam.focusPoint(p, 130); }
});
cv.addEventListener('pointerleave', () => { overCanvas = false; moveSeen = true; });

/* раз в кадр: наведение, подсказка, координаты курсора, предпросмотр линейки */
function tick() {
  if (drag) { I.drawLive(drag.guide); return; }
  if (!moveSeen) return; moveSeen = false;
  if (!overCanvas || !lastMove || SR.cam.walking()) { I.setHover(null); SR.emit('hover', null); return; }
  const x = lastMove.x, y = lastMove.y;
  if (SR.mode === 'measure') {
    let p = pickPoint(x, y); if (p && P.a && lastMove.shift) p = axisLock(P.a, p);
    P.hover = p; I.rebuildMeasure(P); I.setHover(null); SR.emit('hover', {x, y, point: p}); return;
  }
  const h = pickObject(x, y), tgt = h && (h.slot ? {slot: h.slot} : h.it ? {it: h.it, dev: h.dev} : null);
  I.setHover(SR.mode === 'note' ? null : tgt);
  if (SR.mode !== 'note') cv.style.cursor = tgt ? (SR.mode === 'edit' && tgt.it ? 'move' : 'pointer') : '';
  SR.emit('hover', {x, y, point: h ? h.point : null, target: SR.mode === 'note' ? null : tgt});
}

/* ---------- клавиатура ---------- */
const typing = ev => { const t = ev.target, n = t && t.tagName; return n === 'INPUT' || n === 'TEXTAREA' || n === 'SELECT' || (t && t.isContentEditable); };
const PRESET_KEYS = {Digit1: 'iso', Digit2: 'top', Digit3: 'aisle', Digit4: 'door', Digit5: 'racks', Digit6: 'shelf'};
window.addEventListener('keydown', ev => {
  const mod = ev.ctrlKey || ev.metaKey;
  if (ev.code === 'Escape') {
    if (SR.modalOpen && SR.modalOpen()) { SR.emit('modal-close'); return; }
    if (typing(ev)) { ev.target.blur(); return; }
    if (SR.cam.walking()) { SR.cam.setWalk(false); return; }
    if (P.a) { P.a = null; P.hover = null; I.rebuildMeasure(null); return; }
    if (SR.sel.dev) { SR.select(SR.sel.it, null); return; }
    if (SR.sel.it || SR.sel.slot) { SR.selectSlot(null); SR.select(null); return; }
    if (SR.mode !== 'view') setMode('view');
    return;
  }
  if (typing(ev) || (SR.modalOpen && SR.modalOpen())) return;
  if (mod && ev.code === 'KeyZ') { ev.preventDefault(); if (ev.shiftKey) SR.history.redo(); else SR.history.undo(); return; }
  if (mod && ev.code === 'KeyY') { ev.preventDefault(); SR.history.redo(); return; }
  if (mod && ev.code === 'KeyD') { ev.preventDefault(); if (SR.mode === 'edit') duplicateSel(); return; }
  if (mod || ev.altKey) return;
  if (ev.code === 'KeyG') { SR.cam.setWalk(!SR.cam.walking()); return; }
  if (SR.cam.walking()) return;
  if (ev.code === 'Slash' && ev.shiftKey || ev.code === 'F1') { ev.preventDefault(); SR.emit('help'); return; }
  if (ev.code === 'Slash') { ev.preventDefault(); SR.emit('search'); return; }
  if (PRESET_KEYS[ev.code]) { SR.cam.preset(PRESET_KEYS[ev.code]); return; }
  const it = SR.sel.it;
  if (SR.mode === 'edit' && it) {
    const stp = ev.shiftKey ? 10 : 1; let mv = true;
    if (ev.code === 'ArrowLeft') it.cx -= stp; else if (ev.code === 'ArrowRight') it.cx += stp; else if (ev.code === 'ArrowUp') it.cz -= stp; else if (ev.code === 'ArrowDown') it.cz += stp; else mv = false;
    if (mv) { ev.preventDefault(); I.place(it); changed(); return; }
    if (ev.code === 'KeyR') { rotateSel(); return; }
    if (ev.code === 'Delete' || ev.code === 'Backspace') { ev.preventDefault(); deleteSel(); return; }
  }
  switch (ev.code) {
    case 'KeyV': setMode('view'); break;
    case 'KeyE': setMode('edit'); break;
    case 'KeyM': setMode('measure'); break;
    case 'KeyN': setMode('note'); break;
    case 'KeyP': SR.cam.setOrtho(!SR.cam.isOrtho()); break;
    case 'KeyD': SR.emit('toggle-dims'); break;
    case 'KeyB': SR.emit('toggle-side'); break;
    case 'KeyO': if (it && it.kind === 'rack') { I.toggleDoor(it); SR.emit('sel'); } break;
    case 'KeyF': if (it && SR.sel.dev) SR.cam.focusDev(it, SR.sel.dev); else if (it) SR.cam.focusItem(it); else if (SR.sel.slot) SR.cam.focusSlot(SR.sel.slot); else SR.cam.preset('iso'); break;
    default: if (ev.code.indexOf('Arrow') === 0) ev.preventDefault();
  }
});

SR.tools = {tick, pending: P, dragging: () => !!drag};
})();
