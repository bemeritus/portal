/* Ядро: замеры комнаты, модель объектов, устройства, история правок. Без THREE и без DOM-разметки. */
(function () {
'use strict';
const SR = window.SR = {};

/* ================= исходные замеры, см ================= */
// x: от левой стены (стулья) к правой (дверь). z: от стены со стелажом (0) к стене за стойками (W). y: вверх.
const L = 554.5, W = 384.5, H = 241, UH = 4.445;
/* все стойки одного типоразмера: ширина 60, глубина 100, высота 204 см */
const RACK = Object.freeze({w: 60, d: 100, h: 204});
/* gap — замеренный проход от стелажа до фронта стойки; расстояние до задней стены выводится из него */
const BASE = [
  {id:'r1', name:'Стойка 1', gap:134,   glass:true },
  {id:'r2', name:'Стойка 2', gap:135,   glass:false},
  {id:'r3', name:'Стойка 3', gap:131,   glass:true },
  {id:'r4', name:'Стойка 4', gap:130.5, glass:false}
];
const gapsX = [53, 46.5, 44, 20];
const S = {x0:20, len:453, z0:2.5, d:91, h:179.5, boards:[10, 94.75, 179.5], cells:14, split:5};
S.x1 = S.x0 + S.len; S.zF = S.z0 + S.d; S.cellW = S.len / S.cells;
const ac = [
  {len:125,   lv:[120,130], gap:7  },
  {len:114.5, lv:[114,115], gap:6.5},
  {len:114.5, lv:[114,115], gap:9.5}
];
const acGaps = [37.25, 104.5], acGapV = [[33,41.5],[104,105]], acOff = 29, acZ0 = 3, acDz = 65, acH = 38;
(function () { let xr = L - acOff; ac.forEach((u, k) => { u.x1 = xr; u.x0 = xr - u.len; u.y1 = H - u.gap; u.y0 = u.y1 - acH; xr = u.x0 - (acGaps[k] || 0); }); })();
const D = {z0:86, w:93, h:197}; D.hz = D.z0 + D.w;
const SF = {w:50.6, d:40, h:123}; SF.x1 = L - 3; SF.x0 = SF.x1 - SF.w;
const TRAY = {drop:36, w:20, t:6};
SR.K = {L, W, H, UH, RACK, BASE, gapsX, S, ac, acGaps, acGapV, acOff, acZ0, acDz, acH, D, SF, TRAY};

/* ================= утилиты ================= */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash(str) { let h = 7; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return h >>> 0; }
function el(tag, props, kids) {
  const n = document.createElement(tag);
  if (props) for (const k in props) {
    const v = props[k];
    if (v === undefined || v === null) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'hidden' || k === 'disabled' || k === 'selected') n[k] = v;
    else if (k === 'style') n.style.cssText = v;
    else n.setAttribute(k, v);
  }
  if (kids !== undefined && kids !== null) (Array.isArray(kids) ? kids : [kids]).forEach(c => { if (c === null || c === undefined || c === false) return; n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
  return n;
}
SR.U = {clamp, mulberry32, hash, el, $: id => document.getElementById(id), lerp: (a, b, t) => a + (b - a) * t};

/* события */
const handlers = {};
SR.on = (e, f) => { (handlers[e] = handlers[e] || []).push(f); };
SR.emit = (e, a) => { (handlers[e] || []).forEach(f => f(a)); };

/* ================= настройки просмотра (личные, не часть раскладки) ================= */
SR.ui = {
  unit:'cm', labelScale:1, declutter:true, snap:true, step:0.5, doorMode:'closed', colorMode:'none',
  shadows:true, leds:true, roomDoor:false, side:true, tab:'obj', layers:{}
};

/* единицы */
const t2 = n => String(+Number(n).toFixed(2));
const toM = n => { let s = (n / 100).toFixed(3); if (s.endsWith('0')) s = s.slice(0, -1); return s; };
const numU = n => SR.ui.unit === 'cm' ? t2(n) : toM(n);
const sufU = () => SR.ui.unit === 'cm' ? ' см' : ' м';
function fmt(vals, prefix) { const u = [...new Set(vals.map(v => +Number(v).toFixed(2)))]; return (prefix || '') + u.map(numU).join('–') + sufU(); }
function fmtW(w) { return w >= 1000 ? (+(w / 1000).toFixed(2)) + ' кВт' : Math.round(w) + ' Вт'; }
Object.assign(SR.U, {t2, toM, numU, sufU, fmt, fmtW});

/* ================= типы устройств ================= */
SR.DEV = {
  server:  {n:'Сервер',         d:72,  c:'#39485c'},
  storage: {n:'СХД',            d:75,  c:'#4b4170'},
  switch:  {n:'Коммутатор',     d:38,  c:'#1d5f6e'},
  router:  {n:'Маршрутизатор',  d:40,  c:'#2c5c8c'},
  patch:   {n:'Патч-панель',    d:10,  c:'#575c63'},
  ups:     {n:'ИБП',            d:65,  c:'#73511f'},
  pdu:     {n:'PDU',            d:12,  c:'#733232'},
  kvm:     {n:'KVM / консоль',  d:55,  c:'#3e5c40'},
  blank:   {n:'Заглушка',       d:1.5, c:'#262a30'},
  other:   {n:'Другое',         d:50,  c:'#474d56'}
};
const TYPE_RX = [
  ['ups',     /(^|[^a-zа-я])(ибп|ups|apc|smart-?ups)([^a-zа-я]|$)/i],
  ['pdu',     /(^|[^a-zа-я])(pdu|розетк\S*|блок розеток)([^a-zа-я]|$)/i],
  ['patch',   /(патч|patch|кросс)/i],
  ['kvm',     /(^|[^a-zа-я])(kvm|консоль)([^a-zа-я]|$)/i],
  ['blank',   /(заглушк|blank)/i],
  ['storage', /(схд|storage|nas|jbod|полка|synology|qnap|netapp)/i],
  ['router',  /(маршрутизатор|router|роутер|mikrotik|ccr|juniper mx|asr)/i],
  ['switch',  /(коммутатор|switch|свитч|catalyst|nexus|arista|huawei s\d|qfx|crs\d)/i]
];
function guessType(name) { for (const [t, rx] of TYPE_RX) if (rx.test(name)) return t; return 'server'; }
SR.guessType = guessType;

/* ================= состояние раскладки ================= */
const st = SR.state = {items:[], shelf:null, measures:[], notes:[], bookmarks:[]};
SR.sel = {it:null, dev:null, slot:null};
let seq = 0;
SR.nextId = () => 'u' + (++seq);

const BASE_POS = {};
(function () { let cx = 0; BASE.forEach((r, k) => { cx += gapsX[k]; const x = cx; cx += RACK.w; const zF = S.zF + r.gap;
  BASE_POS[r.id] = {cx: x + RACK.w / 2, cz: zF + RACK.d / 2, w: RACK.w, d: RACK.d, h: RACK.h, rot: 0, glass: r.glass, name: r.name}; }); })();

function defaultItems() {
  return BASE.map(r => { const b = BASE_POS[r.id]; return {id: r.id, kind:'rack', name: b.name, cx: b.cx, cz: b.cz, w: b.w, d: b.d, h: b.h, rot: 0, glass: b.glass, color: null, devices: null, orig: true}; });
}

const unitsOf = it => Math.max(1, Math.floor((it.h - 16) / UH));
function fp(it) { const sw = (it.rot % 180 === 0), fw = sw ? it.w : it.d, fd = sw ? it.d : it.w; return {x0: it.cx - fw / 2, x1: it.cx + fw / 2, z0: it.cz - fd / 2, z1: it.cz + fd / 2, fw, fd}; }
const near = (a, b) => Math.abs(a - b) < .01;
function baseOf(it) { return it.orig ? BASE_POS[it.id] || null : null; }
function isBase(it) { const b = baseOf(it); return !!b && near(it.cx, b.cx) && near(it.cz, b.cz) && near(it.w, b.w) && near(it.d, b.d) && near(it.h, b.h) && (it.rot % 360) === 0; }
const itemById = id => st.items.find(i => i.id === id) || null;

function obstacles() { return [
  {n:'Стелаж', x0: S.x0, x1: S.x1, z0: S.z0, z1: S.zF},
  {n:'Сейф',   x0: SF.x0, x1: SF.x1, z0: .5, z1: .5 + SF.d}
]; }
function conflicts(it) {
  const a = fp(it), out = [];
  if (a.x0 < -.01 || a.x1 > L + .01 || a.z0 < -.01 || a.z1 > W + .01) out.push('Выходит за стены');
  st.items.forEach(o => { if (o === it || o.id === it.id) return; const b = fp(o); if (a.x0 < b.x1 - .01 && a.x1 > b.x0 + .01 && a.z0 < b.z1 - .01 && a.z1 > b.z0 + .01) out.push('Пересекается: ' + o.name); });
  obstacles().forEach(o => { if (a.x0 < o.x1 - .01 && a.x1 > o.x0 + .01 && a.z0 < o.z1 - .01 && a.z1 > o.z0 + .01) out.push('Пересекается: ' + o.n); });
  const px = clamp(L, a.x0, a.x1), pz = clamp(D.hz, a.z0, a.z1);
  if (pz <= D.hz + .01 && px <= L && (px - L) * (px - L) + (pz - D.hz) * (pz - D.hz) < D.w * D.w && a.x1 > L - D.w && a.z1 > D.z0) out.push('Мешает открыванию двери');
  return out;
}
/* расстояние от объекта до ближайшей преграды в четырёх направлениях */
function rayDist(it, dir) {
  const a = fp(it), bl = [];
  st.items.forEach(o => { if (o !== it) bl.push(fp(o)); }); obstacles().forEach(o => bl.push(o));
  const cx = it.cx, cz = it.cz; let best;
  if (dir === 'l') { best = 0; bl.forEach(b => { if (b.z0 < a.z1 - .01 && b.z1 > a.z0 + .01 && b.x1 <= a.x0 + .01) best = Math.max(best, b.x1); }); return {a:[best, cz], b:[a.x0, cz], v: a.x0 - best}; }
  if (dir === 'r') { best = L; bl.forEach(b => { if (b.z0 < a.z1 - .01 && b.z1 > a.z0 + .01 && b.x0 >= a.x1 - .01) best = Math.min(best, b.x0); }); return {a:[a.x1, cz], b:[best, cz], v: best - a.x1}; }
  if (dir === 'u') { best = 0; bl.forEach(b => { if (b.x0 < a.x1 - .01 && b.x1 > a.x0 + .01 && b.z1 <= a.z0 + .01) best = Math.max(best, b.z1); }); return {a:[cx, best], b:[cx, a.z0], v: a.z0 - best}; }
  best = W; bl.forEach(b => { if (b.x0 < a.x1 - .01 && b.x1 > a.x0 + .01 && b.z0 >= a.z1 - .01) best = Math.min(best, b.z0); }); return {a:[cx, a.z1], b:[cx, best], v: best - a.z1};
}
/* привязка: к стенам и краям соседей, иначе к шагу сетки. gx/gz — координата линии, к которой прилипли. */
function snapPos(it, cx, cz) {
  const sw = (it.rot % 180 === 0), fw = sw ? it.w : it.d, fd = sw ? it.d : it.w, step = SR.ui.step || .5;
  const rs = v => Math.round(v / step) * step;
  if (!SR.ui.snap) return {cx: rs(cx), cz: rs(cz), gx: null, gz: null};
  const xs = [0, L], zs = [0, W];
  st.items.forEach(o => { if (o === it) return; const b = fp(o); xs.push(b.x0, b.x1); zs.push(b.z0, b.z1); });
  obstacles().forEach(o => { xs.push(o.x0, o.x1); zs.push(o.z0, o.z1); });
  const T = 2.5; let bx = null, bz = null, dx = T, dz = T, gx = null, gz = null;
  xs.forEach(e => { let q = Math.abs(cx - fw / 2 - e); if (q < dx) { dx = q; bx = e + fw / 2; gx = e; } q = Math.abs(cx + fw / 2 - e); if (q < dx) { dx = q; bx = e - fw / 2; gx = e; } });
  zs.forEach(e => { let q = Math.abs(cz - fd / 2 - e); if (q < dz) { dz = q; bz = e + fd / 2; gz = e; } q = Math.abs(cz + fd / 2 - e); if (q < dz) { dz = q; bz = e - fd / 2; gz = e; } });
  return {cx: bx !== null ? bx : rs(cx), cz: bz !== null ? bz : rs(cz), gx, gz};
}
function findFree(o) {
  const w = o.w, d = o.d;
  for (let z = W - d / 2 - 2; z >= S.zF + d / 2 + 60; z -= 5) for (let x = L - w / 2 - 2; x >= w / 2 + 2; x -= 5) {
    if (conflicts({id:'~', cx: x, cz: z, w, d, rot: 0}).length === 0) return {cx: x, cz: z};
  }
  return {cx: L - w / 2 - 2, cz: W - d / 2 - 2};
}

/* ---------- устройства в стойке ---------- */
const PW_RX = /^(\d+(?:[.,]\d+)?)\s*(квт|kw|вт|w)$/i;
function parseDev(text, U) {
  const out = [], errs = [];
  text.split('\n').forEach((ln, i) => {
    ln = ln.trim(); if (!ln) return;
    const m = ln.match(/^(\d+)(?:\s*[-–—]\s*(\d+))?\s+(.+)$/);
    if (!m) { errs.push('Строка ' + (i + 1) + ': нужен формат «10-11 Название»'); return; }
    let a = +m[1], b = m[2] ? +m[2] : a; if (b < a) { const t = a; a = b; b = t; }
    if (a < 1 || b > U) { errs.push('Строка ' + (i + 1) + ': юниты вне диапазона 1–' + U); return; }
    const parts = m[3].split('|').map(s => s.trim()), name = parts.shift();
    if (!name) { errs.push('Строка ' + (i + 1) + ': пустое название'); return; }
    const dev = {u: a, n: b - a + 1, name: name.slice(0, 80), type: null, pw: 0, note: ''};
    parts.forEach(p => {
      const pm = p.match(PW_RX), tm = p.match(/^тип\s*=\s*(\w+)$/i);
      if (pm) dev.pw = Math.round(parseFloat(pm[1].replace(',', '.')) * (/^(квт|kw)$/i.test(pm[2]) ? 1000 : 1));
      else if (tm && SR.DEV[tm[1].toLowerCase()]) dev.type = tm[1].toLowerCase();
      else if (p) dev.note = dev.note ? dev.note + ' | ' + p : p;
    });
    if (!dev.type) dev.type = guessType(name);
    out.push(dev);
  });
  const s = out.slice().sort((p, q) => p.u - q.u);
  for (let i = 1; i < s.length; i++) if (s[i].u < s[i - 1].u + s[i - 1].n) errs.push('Пересечение: «' + s[i - 1].name + '» и «' + s[i].name + '»');
  return {out, errs};
}
function devText(it) {
  return (it.devices || []).slice().sort((a, b) => a.u - b.u).map(d => {
    let s = (d.n > 1 ? d.u + '-' + (d.u + d.n - 1) : String(d.u)) + ' ' + d.name;
    if (d.pw) s += ' | ' + d.pw + ' Вт';
    if (d.note) s += ' | ' + d.note;
    if (d.type && d.type !== guessType(d.name)) s += ' | тип=' + d.type;
    return s;
  }).join('\n');
}
/* свободен ли диапазон юнитов (кроме устройства skip) */
function unitsFree(it, u, n, skip) {
  if (u < 1 || u + n - 1 > unitsOf(it)) return false;
  return !(it.devices || []).some(d => d !== skip && u < d.u + d.n && d.u < u + n);
}
function rackStats(it) {
  const U = unitsOf(it), list = it.devices || [];
  let used = 0, pw = 0; list.forEach(d => { used += d.n; pw += d.pw || 0; });
  return {U, used, pw, count: list.length, known: it.devices !== null};
}

/* ---------- ячейки стелажа: 1–14 верхняя полка, 15–28 средняя, 29–42 нижняя (без табличек) ---------- */
const SLOTS = S.cells * 3;
function slotInfo(n) {
  const row = Math.floor((n - 1) / S.cells), col = (n - 1) % S.cells, xc = S.x0 + S.cellW * (col + .5);
  const blocked = row === 0 && ac.some(u => xc + 11 > u.x0 - 3 && xc - 11 < u.x1 + 3);
  return {n, row, col, xc, y: S.boards[2 - row], blocked, label: n <= 28 ? '№ ' + n : 'низ ' + (n - 28)};
}

/* ================= сериализация ================= */
function serItem(it) {
  return {id: it.id, kind: it.kind, name: it.name, cx: it.cx, cz: it.cz, w: it.w, d: it.d, h: it.h, rot: it.rot, glass: !!it.glass, color: it.color || null,
    devices: it.devices ? it.devices.map(d => ({u: d.u, n: d.n, name: d.name, type: d.type, pw: d.pw || 0, note: d.note || ''})) : null, orig: !!it.orig};
}
function snapshot() {
  return {v: 2, items: st.items.map(serItem), shelf: st.shelf ? JSON.parse(JSON.stringify(st.shelf)) : null,
    measures: st.measures.map(m => ({a: m.a.slice(), b: m.b.slice()})), notes: st.notes.map(n => ({p: n.p.slice(), t: n.t})),
    bookmarks: st.bookmarks.map(b => JSON.parse(JSON.stringify(b)))};
}
const fin = (v, d) => (typeof v === 'number' || typeof v === 'string') && isFinite(+v) && v !== '' ? +v : d;
const vec = a => Array.isArray(a) && a.length === 3 && a.every(v => isFinite(+v)) ? a.map(Number) : null;
function normColor(c) { if (typeof c === 'number' && isFinite(c)) return '#' + ('000000' + (c & 0xffffff).toString(16)).slice(-6); if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase(); return null; }
function normItem(o, seen) {
  if (!o || typeof o !== 'object') return null;
  let id = String(o.id || ''); const b = o.orig ? BASE_POS[id] : null;
  if (!id || seen.has(id)) id = SR.nextId();
  seen.add(id);
  const um = id.match(/^u(\d+)$/); if (um) seq = Math.max(seq, +um[1]);
  const it = {id, kind: o.kind === 'rack' ? 'rack' : 'box', name: String(o.name === undefined || o.name === null ? 'Объект' : o.name).slice(0, 60),
    w: clamp(fin(o.w, 60), 10, 400), d: clamp(fin(o.d, 60), 10, 400), h: clamp(fin(o.h, 100), 10, H - 1),
    rot: ((Math.round(fin(o.rot, 0) / 90) * 90) % 360 + 360) % 360, glass: !!o.glass, color: normColor(o.color), devices: null, orig: !!b};
  it.cx = fin(o.cx, L / 2); it.cz = fin(o.cz, W / 2);
  if (it.kind === 'rack') {
    Object.assign(it, RACK);
    /* раскладки до перехода на единый типоразмер: исходная стойка, стоявшая на своём месте (в пределах 3 см), встаёт на новое место по замерам */
    if (b && Math.abs(it.cx - b.cx) < 3 && Math.abs(it.cz - b.cz) < 3 && it.rot === 0) { it.cx = b.cx; it.cz = b.cz; }
  }
  if (it.kind === 'rack' && Array.isArray(o.devices)) {
    const U = unitsOf(it); it.devices = [];
    o.devices.forEach(d => {
      if (!d || typeof d !== 'object') return;
      const u = Math.round(fin(d.u, 0)), n = Math.round(fin(d.n, 1)), name = String(d.name || '').slice(0, 80);
      if (!name || n < 1 || !unitsFree(it, u, n, null) || u + n - 1 > U) return;
      it.devices.push({u, n, name, type: SR.DEV[d.type] ? d.type : guessType(name), pw: Math.max(0, Math.round(fin(d.pw, 0))), note: String(d.note || '').slice(0, 200)});
    });
  }
  return it;
}
/* принимает данные версии 1 (старый файл) и 2; возвращает чистую раскладку либо null */
function normalize(raw) {
  if (!raw || typeof raw !== 'object' || (raw.v !== 1 && raw.v !== 2) || !Array.isArray(raw.items)) return null;
  const seen = new Set(), out = {items: [], shelf: null, measures: [], notes: [], bookmarks: []};
  raw.items.forEach(o => { const it = normItem(o, seen); if (it) out.items.push(it); });
  if (raw.shelf && typeof raw.shelf === 'object') {
    out.shelf = {};
    for (let n = 1; n <= SLOTS; n++) { const c = raw.shelf[n]; if (c && typeof c === 'object' && c.name && !slotInfo(n).blocked) out.shelf[n] = {name: String(c.name).slice(0, 60), pw: Math.max(0, Math.round(fin(c.pw, 0))), note: String(c.note || '').slice(0, 200)}; }
  }
  (raw.measures || []).forEach(m => { const a = vec(m && m.a), b = vec(m && m.b); if (a && b) out.measures.push({a, b}); });
  (raw.notes || []).forEach(n => { const p = vec(n && n.p); if (p && n.t) out.notes.push({p, t: String(n.t).slice(0, 120)}); });
  (raw.bookmarks || []).forEach(b => { const p = vec(b && b.p), t = vec(b && b.t); if (p && t) out.bookmarks.push({name: String(b.name || 'Вид').slice(0, 40), p, t, f: clamp(fin(b.f, 45), 20, 100), o: !!b.o, hh: clamp(fin(b.hh, 300), 10, 3000)}); });
  return out;
}
function setLayout(lay) {
  const keep = SR.sel.it && SR.sel.it.id;
  st.items = lay.items; st.shelf = lay.shelf; st.measures = lay.measures; st.notes = lay.notes; st.bookmarks = lay.bookmarks;
  SR.sel.it = keep ? itemById(keep) : null; SR.sel.dev = null;
  SR.emit('layout');
}

/* ================= история ================= */
const hist = {stack: [], idx: -1, max: 150};
function commit() {
  const j = JSON.stringify(snapshot());
  if (hist.idx >= 0 && hist.stack[hist.idx] === j) return false;
  hist.stack.length = hist.idx + 1; hist.stack.push(j);
  if (hist.stack.length > hist.max) hist.stack.shift();
  hist.idx = hist.stack.length - 1;
  SR.emit('change');
  return true;
}
function travel(step) {
  const i = hist.idx + step; if (i < 0 || i >= hist.stack.length) return false;
  hist.idx = i; setLayout(normalize(JSON.parse(hist.stack[i]))); SR.emit('change'); return true;
}
SR.history = {commit, undo: () => travel(-1), redo: () => travel(1), canUndo: () => hist.idx > 0, canRedo: () => hist.idx < hist.stack.length - 1,
  reset() { hist.stack = [JSON.stringify(snapshot())]; hist.idx = 0; }, json: () => hist.stack[hist.idx]};

SR.model = {unitsOf, fp, isBase, baseOf, itemById, obstacles, conflicts, rayDist, snapPos, findFree, parseDev, devText, unitsFree, rackStats,
  slotInfo, SLOTS, snapshot, normalize, setLayout, defaultItems, BASE_POS,
  /* раскладка «как по замерам» в том же виде, что даёт snapshot() */
  defaultJson: () => JSON.stringify({v: 2, items: defaultItems().map(serItem), shelf: null, measures: [], notes: [], bookmarks: []})};
})();
