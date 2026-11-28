/* Сохранение (браузер + общее хранилище страницы), импорт и экспорт: план, развёртки стоек, CSV, JSON, снимок. */
(function () {
'use strict';
const SR = window.SR; if (!SR.three) return;
const K = SR.K, U = SR.U, M = SR.model, I = SR.items, T = SR.three, st = SR.state, {L, W, S, ac, acZ0, acDz, D, SF, TRAY} = K;
const LS = {layout: 'sr3d-v2', old: 'sr3d-v1', ui: 'sr3d-ui', dirty: 'sr3d-unsynced'};
const lsGet = k => { try { return window.localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { if (v === null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); return true; } catch (e) { return false; } };

/* ================= личные настройки просмотра ================= */
const UI_KEYS = {unit: ['cm', 'm'], doorMode: ['closed', 'ghost', 'open'], colorMode: ['none', 'fill', 'power'], tab: ['obj', 'view', 'sum', 'data']};
const UI_BOOL = ['declutter', 'snap', 'shadows', 'leds', 'roomDoor', 'side'];
function loadUI() {
  let o = null; try { o = JSON.parse(lsGet(LS.ui) || 'null'); } catch (e) { o = null; }
  if (!o || typeof o !== 'object') return;
  for (const k in UI_KEYS) if (UI_KEYS[k].indexOf(o[k]) >= 0) SR.ui[k] = o[k];
  UI_BOOL.forEach(k => { if (typeof o[k] === 'boolean') SR.ui[k] = o[k]; });
  if (isFinite(o.labelScale)) SR.ui.labelScale = U.clamp(+o.labelScale, .6, 1.8);
  if ([.5, 1, 5, 10].indexOf(o.step) >= 0) SR.ui.step = o.step;
  if (o.layers && typeof o.layers === 'object') for (const n in o.layers) if (T.G[n] && typeof o.layers[n] === 'boolean') T.G[n].visible = o.layers[n];
}
let ut = null;
function saveUI() { clearTimeout(ut); ut = setTimeout(() => { const layers = {}; SR.LAYERS.forEach(n => { layers[n] = T.G[n].visible; }); lsSet(LS.ui, JSON.stringify(Object.assign({}, SR.ui, {layers}))); }, 300); }
SR.LAYERS = ['racks', 'shelf', 'equip', 'ac', 'tray', 'doorSafe', 'chairs', 'details', 'ceiling', 'grid', 'notes', 'measure', 'dimRoom', 'dimRacks', 'dimShelf', 'dimAC', 'dimTray', 'dimDoor'];

/* ================= раскладка: браузер ================= */
const blank = () => ({items: M.defaultItems(), shelf: null, measures: [], notes: [], bookmarks: []});
function loadInitial() {
  let lay = null; const raw = lsGet(LS.layout) || lsGet(LS.old);
  if (raw) { try { const o = JSON.parse(raw); lay = M.normalize(o); if (lay && o.v === 1) { if (o.unit === 'm' || o.unit === 'cm') SR.ui.unit = o.unit; if (UI_KEYS.doorMode.indexOf(o.doorMode) >= 0) SR.ui.doorMode = o.doorMode; } } catch (e) { lay = null; } }
  M.setLayout(lay || blank()); SR.history.reset();
}
let lt = null;
function saveLocal() { clearTimeout(lt); lt = setTimeout(() => { lsSet(LS.layout, SR.history.json()); }, 200); }

/* ================= раскладка: общее хранилище страницы (если доступно) ================= */
const cloud = {ref: null, last: null, busy: false, again: false, readonly: false, state: 'local', retry: 0};
function setSync(s) { cloud.state = s; SR.emit('sync', s); }
function cloudPush() {
  if (!cloud.ref || cloud.readonly) return;
  if (SR.history.json() === cloud.last) { lsSet(LS.dirty, null); if (!cloud.busy) setSync('synced'); return; }
  if (cloud.busy) { cloud.again = true; return; }
  cloud.busy = true; setSync('saving'); setTimeout(doWrite, 900);
}
async function doWrite() {
  const j = SR.history.json();
  if (j !== cloud.last) {
    try { await cloud.ref.set({v: 2, json: j, ts: Date.now()}); cloud.last = j; cloud.retry = 0; }
    catch (e) {
      cloud.busy = false; const code = e && e.code;
      if (code === 'invalid_argument') { cloud.readonly = true; setSync('readonly'); }
      else if (code === 'unavailable' && cloud.retry < 1) { cloud.retry++; setTimeout(cloudPush, 1500 + Math.random() * 1500); }
      else setSync('error');
      return;
    }
  }
  cloud.busy = false;
  if (cloud.again || SR.history.json() !== cloud.last) { cloud.again = false; cloudPush(); } else { lsSet(LS.dirty, null); setSync('synced'); }
}
function onRemote(snap) {
  if (!snap.exists) { cloud.last = null; if (SR.history.json() !== M.defaultJson()) cloudPush(); else setSync('synced'); return; }
  const d = snap.data(), j = d && typeof d.json === 'string' ? d.json : null; if (!j) return;
  cloud.last = j;
  if (j === SR.history.json()) { lsSet(LS.dirty, null); if (!cloud.busy) setSync('synced'); return; }
  if (cloud.busy || lsGet(LS.dirty) === '1') { cloudPush(); return; }
  if (SR.tools.dragging()) { setTimeout(() => onRemote(snap), 800); return; }
  let lay = null; try { lay = M.normalize(JSON.parse(j)); } catch (e) { lay = null; }
  if (!lay) return;
  M.setLayout(lay); SR.history.commit(); setSync('synced'); SR.emit('toast', 'Раскладка обновлена из общего хранилища');
}
async function initCloud() {
  if (!(window.claude && window.claude.use)) { setSync('local'); return; }
  setSync('connecting');
  let db = null; try { db = await window.claude.use('db'); } catch (e) { db = null; }
  if (!db) { setSync('local'); return; }
  try { cloud.ref = db.doc('layout/main'); } catch (e) { setSync('local'); return; }
  const timer = setTimeout(() => { if (cloud.state === 'connecting') setSync('offline'); }, 10000);
  cloud.ref.onSnapshot(snap => {
    if (snap.metadata && snap.metadata.hasPendingWrites) return;
    if (!snap.metadata || !snap.metadata.fromCache) clearTimeout(timer);
    onRemote(snap);
  }, () => { clearTimeout(timer); cloud.ref = null; setSync('error'); });
}
SR.on('change', () => { saveLocal(); if (SR.history.json() !== cloud.last) lsSet(LS.dirty, '1'); cloudPush(); });

/* ================= файлы ================= */
let dl = null;
if (window.claude && window.claude.use) window.claude.use('downloads').then(d => { dl = d; }).catch(() => { dl = null; });
async function saveFile(name, data) {
  if (dl) { try { await dl.save({filename: name, data}); return true; } catch (e) { if (e && e.code === 'declined') return false; } }
  try { const blob = data instanceof Blob ? data : new Blob([data]); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); return true; } catch (e) { return false; }
}
const today = () => new Date().toLocaleDateString('ru-RU');

/* ---------- план сверху ---------- */
function renderPlan() {
  const s = 2.6, mx = 140, my = 120, rows = st.items.slice().sort((a, b) => M.fp(a).x0 - M.fp(b).x0), rh = 24, th = 110 + (rows.length + 1) * rh + (st.notes.length ? (st.notes.length + 2) * rh : 0);
  const cw = Math.round(L * s + mx * 2), ch = Math.round(my + W * s + 80 + th);
  const c = T.canvas(cw, ch), g = c.getContext('2d'), X = x => mx + x * s, Z = z => my + z * s, unit = SR.ui.unit;
  g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch);
  g.fillStyle = '#111'; g.font = 'bold 28px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText('План серверной комнаты, вид сверху', mx, 50);
  g.font = '16px sans-serif'; g.fillStyle = '#555';
  g.fillText('Размеры в ' + (unit === 'cm' ? 'сантиметрах' : 'метрах') + '. Сверху стена со стелажом, справа стена с дверью. ' + today(), mx, 76);
  g.fillStyle = '#f7f7f3'; g.fillRect(X(0), Z(0), L * s, W * s);
  g.strokeStyle = '#7a5cff'; g.lineWidth = 2; g.setLineDash([14, 5, 3, 5]);
  g.beginPath(); g.moveTo(X(TRAY.w / 2), Z(0)); g.lineTo(X(TRAY.w / 2), Z(W - TRAY.w / 2)); g.lineTo(X(L), Z(W - TRAY.w / 2)); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#e3f2e3'; g.strokeStyle = '#2b7a2b'; g.lineWidth = 2; g.fillRect(X(S.x0), Z(S.z0), S.len * s, S.d * s); g.strokeRect(X(S.x0), Z(S.z0), S.len * s, S.d * s);
  g.beginPath(); g.moveTo(X(S.x0 + S.cellW * S.split), Z(S.z0)); g.lineTo(X(S.x0 + S.cellW * S.split), Z(S.zF)); g.stroke();
  g.fillStyle = '#1f5a1f'; g.font = 'bold 15px sans-serif'; g.textAlign = 'left'; g.fillText('Стелаж ' + U.numU(S.len) + '×' + U.fmt([S.d]), X(S.x0) + 8, Z(S.zF) - 8);
  ac.forEach((u, k) => { g.setLineDash([9, 5]); g.strokeStyle = '#d0489a'; g.fillStyle = 'rgba(255,143,208,.16)'; g.fillRect(X(u.x0), Z(acZ0), u.len * s, acDz * s); g.strokeRect(X(u.x0), Z(acZ0), u.len * s, acDz * s); g.setLineDash([]);
    g.fillStyle = '#a0307a'; g.font = '13px sans-serif'; g.textAlign = 'center'; g.fillText('Конд. ' + (k + 1), X((u.x0 + u.x1) / 2), Z(acZ0 + acDz / 2) + 4); });
  g.fillStyle = '#d8d8d8'; g.strokeStyle = '#555'; g.lineWidth = 2; g.fillRect(X(SF.x0), Z(.5), SF.w * s, SF.d * s); g.strokeRect(X(SF.x0), Z(.5), SF.w * s, SF.d * s);
  g.fillStyle = '#333'; g.font = '13px sans-serif'; g.textAlign = 'center'; g.fillText('Сейф', X((SF.x0 + SF.x1) / 2), Z(.5 + SF.d / 2) + 4);
  g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(X(0), Z(0), L * s, W * s);
  g.fillStyle = '#fff'; g.fillRect(X(L) - 5, Z(D.z0), 10, D.w * s);
  g.strokeStyle = '#e0723a'; g.lineWidth = 5; g.beginPath(); g.moveTo(X(L), Z(D.hz)); g.lineTo(X(L), Z(D.z0)); g.stroke();
  g.lineWidth = 2; g.setLineDash([8, 5]); g.beginPath(); g.arc(X(L), Z(D.hz), D.w * s, Math.PI, Math.PI * 1.5); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#c25a26'; g.font = '13px sans-serif'; g.textAlign = 'center'; g.fillText('Дверь', X(L - D.w / 2) + 10, Z(D.hz) - D.w * s * .2);
  st.items.forEach(it => {
    const f = M.fp(it), x = X(f.x0), y = Z(f.z0), w = f.fw * s, h = f.fd * s, bad = M.conflicts(it).length > 0;
    g.fillStyle = it.kind === 'rack' ? '#2a2d33' : (it.color || '#7d8794'); g.strokeStyle = bad ? '#d21f1f' : '#000'; g.lineWidth = bad ? 4 : 2; g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h);
    if (it.kind === 'rack') { g.strokeStyle = '#ffb84d'; g.lineWidth = 5; g.beginPath();
      if (it.rot === 0) { g.moveTo(x + 3, y + 2); g.lineTo(x + w - 3, y + 2); } else if (it.rot === 180) { g.moveTo(x + 3, y + h - 2); g.lineTo(x + w - 3, y + h - 2); } else if (it.rot === 90) { g.moveTo(x + w - 2, y + 3); g.lineTo(x + w - 2, y + h - 3); } else { g.moveTo(x + 2, y + 3); g.lineTo(x + 2, y + h - 3); }
      g.stroke(); }
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = 'bold 15px sans-serif'; g.fillText(it.name, x + w / 2, y + h / 2 - 2, Math.max(40, w - 6));
    g.font = '12px sans-serif'; g.fillText(U.numU(it.w) + '×' + U.numU(it.d) + '×' + U.numU(it.h), x + w / 2, y + h / 2 + 15, Math.max(40, w - 6));
  });
  const col = {dimRoom: '#b8741c', dimRacks: '#0a6ea0', dimShelf: '#2b7a2b', dimDoor: '#c25a26'};
  I.floorDims().forEach(d => {
    const ax = X(d.a[0]), ay = Z(d.a[1]), bx = X(d.b[0]), by = Z(d.b[1]);
    g.strokeStyle = col[d.g]; g.lineWidth = 1.6; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by);
    const vert = Math.abs(bx - ax) < Math.abs(by - ay);
    if (vert) [ay, by].forEach(yy => { g.moveTo(ax - 6, yy); g.lineTo(ax + 6, yy); }); else [ax, bx].forEach(xx => { g.moveTo(xx, ay - 6); g.lineTo(xx, ay + 6); });
    g.stroke();
    const txt = U.fmt(d.vals, d.prefix).replace(U.sufU(), ''); g.font = 'bold 14px sans-serif'; const tw = g.measureText(txt).width + 8;
    const mxp = (ax + bx) / 2, myp = (ay + by) / 2 + (vert ? 0 : -9);
    g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(mxp - tw / 2, myp - 9, tw, 18); g.fillStyle = col[d.g]; g.textAlign = 'center'; g.fillText(txt, mxp, myp + 5);
  });
  st.notes.forEach((n, i) => { const x = X(n.p[0]), y = Z(n.p[2]); g.fillStyle = '#ffcf5c'; g.strokeStyle = '#7a5200'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 11, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#231700'; g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.fillText(String(i + 1), x, y + 5); });
  let ty = my + W * s + 120; g.fillStyle = '#111'; g.font = 'bold 18px sans-serif'; g.textAlign = 'left'; g.fillText('Объекты (размеры в ' + (unit === 'cm' ? 'см' : 'м') + ', расстояния до стен)', mx, ty); ty += rh;
  const cols = [0, 260, 520, 700, 880, 1080], head = ['Объект', 'Ш × Г × В', 'Слева', 'Сверху (стена стелажа)', 'Справа', 'Снизу (стена за стойками)'];
  g.font = 'bold 14px sans-serif'; head.forEach((t, i) => g.fillText(t, mx + cols[i], ty)); g.strokeStyle = '#999'; g.lineWidth = 1; g.beginPath(); g.moveTo(mx, ty + 6); g.lineTo(cw - mx, ty + 6); g.stroke(); ty += rh;
  g.font = '14px sans-serif';
  rows.forEach(it => { const f = M.fp(it); [it.name, U.numU(it.w) + ' × ' + U.numU(it.d) + ' × ' + U.numU(it.h), U.numU(f.x0), U.numU(f.z0), U.numU(L - f.x1), U.numU(W - f.z1)].forEach((t, i) => g.fillText(t, mx + cols[i], ty, i === 0 ? 250 : 190)); ty += rh; });
  if (st.notes.length) { ty += rh / 2; g.font = 'bold 18px sans-serif'; g.fillStyle = '#111'; g.fillText('Заметки', mx, ty); ty += rh; g.font = '14px sans-serif'; st.notes.forEach((n, i) => { g.fillText((i + 1) + '. ' + n.t, mx, ty, cw - mx * 2); ty += rh; }); }
  g.fillStyle = '#666'; g.font = '13px sans-serif'; g.fillText('Жёлтая линия у стойки — фронт. Фиолетовый пунктир — кабельный лоток. Розовый пунктир — кондиционеры над стелажом. Оранжевая дуга — открывание двери.', mx, ch - 18, cw - mx * 2);
  return c;
}

/* ---------- развёртки стоек: вид спереди с подписями устройств ---------- */
function renderElev() {
  const racks = st.items.filter(i => i.kind === 'rack').sort((a, b) => M.fp(a).x0 - M.fp(b).x0);
  const cwid = 300, rowH = 17, mx = 50, top = 110, maxU = Math.max(1, ...racks.map(M.unitsOf));
  const cw = Math.max(700, mx * 2 + racks.length * cwid), ch = top + maxU * rowH + 120, c = T.canvas(cw, ch), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch); g.textBaseline = 'alphabetic';
  g.fillStyle = '#111'; g.font = 'bold 26px sans-serif'; g.textAlign = 'left'; g.fillText('Развёртки стоек, вид спереди', mx, 46);
  g.font = '15px sans-serif'; g.fillStyle = '#555'; g.fillText('Юниты считаются снизу. ' + today(), mx, 70);
  if (!racks.length) { g.fillText('В раскладке нет стоек.', mx, 120); return c; }
  racks.forEach((it, k) => {
    const x = mx + k * cwid, Un = M.unitsOf(it), s = M.rackStats(it), bw = cwid - 70, y0 = top + (maxU - Un) * rowH;
    g.fillStyle = '#111'; g.font = 'bold 17px sans-serif'; g.textAlign = 'left'; g.fillText(it.name, x + 30, y0 - 12, bw);
    g.fillStyle = '#f1f2f4'; g.fillRect(x + 30, y0, bw, Un * rowH); g.strokeStyle = '#222'; g.lineWidth = 2; g.strokeRect(x + 30, y0, bw, Un * rowH);
    g.font = '11px monospace'; g.textAlign = 'right';
    for (let u = 1; u <= Un; u++) { const y = y0 + (Un - u) * rowH; g.fillStyle = '#777'; g.fillText(String(u), x + 25, y + 12.5); g.strokeStyle = '#dcdfe3'; g.lineWidth = 1; g.beginPath(); g.moveTo(x + 30, y); g.lineTo(x + 30 + bw, y); g.stroke(); }
    (it.devices || []).forEach(d => { const y = y0 + (Un - (d.u + d.n - 1)) * rowH, h = d.n * rowH, info = SR.DEV[d.type] || SR.DEV.other;
      g.fillStyle = info.c; g.fillRect(x + 31, y + 1, bw - 2, h - 2); g.strokeStyle = '#111'; g.lineWidth = 1; g.strokeRect(x + 31, y + 1, bw - 2, h - 2);
      g.fillStyle = '#fff'; g.font = '600 12.5px sans-serif'; g.textAlign = 'left'; g.fillText(d.name, x + 37, y + h / 2 + 4.5, bw - (d.pw ? 76 : 14));
      if (d.pw) { g.font = '11px monospace'; g.textAlign = 'right'; g.fillText(d.pw + ' Вт', x + 26 + bw, y + h / 2 + 4); } });
    g.fillStyle = '#333'; g.font = '13px sans-serif'; g.textAlign = 'left';
    const yb = top + maxU * rowH + 24;
    g.fillText(s.known ? 'Занято ' + s.used + ' из ' + s.U + 'U, свободно ' + (s.U - s.used) + 'U' : s.U + 'U, состав не заполнен', x + 30, yb, bw);
    if (s.known) g.fillText('Мощность ' + (s.pw ? U.fmtW(s.pw) : 'не указана') + ', устройств ' + s.count, x + 30, yb + 20, bw);
  });
  return c;
}

/* ---------- инвентарь CSV (разделитель «;», открывается в Excel) ---------- */
function csv() {
  const q = v => { v = String(v === undefined || v === null ? '' : v); return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const rows = [['Место', 'Юнит с', 'Юнит по', 'Высота U', 'Название', 'Тип', 'Мощность, Вт', 'Заметка']];
  st.items.filter(i => i.kind === 'rack').forEach(it => (it.devices || []).slice().sort((a, b) => a.u - b.u).forEach(d => rows.push([it.name, d.u, d.u + d.n - 1, d.n, d.name, (SR.DEV[d.type] || SR.DEV.other).n, d.pw || '', d.note || ''])));
  if (st.shelf) for (let n = 1; n <= M.SLOTS; n++) { const cell = st.shelf[n]; if (cell) rows.push(['Стелаж, ячейка ' + M.slotInfo(n).label, '', '', '', cell.name, 'Tower', cell.pw || '', cell.note || '']); }
  return '﻿' + rows.map(r => r.map(q).join(';')).join('\r\n');
}

/* ---------- импорт и сброс ---------- */
function importText(text) {
  let o; try { o = JSON.parse(text); } catch (e) { return 'Не удалось прочитать JSON: в тексте ошибка разметки.'; }
  const lay = M.normalize(o); if (!lay) return 'Это не файл раскладки серверной: нет поля items или версия не 1 и не 2.';
  if (o.v === 1) { if (o.unit === 'm' || o.unit === 'cm') SR.ui.unit = o.unit; if (UI_KEYS.doorMode.indexOf(o.doorMode) >= 0) SR.ui.doorMode = o.doorMode; saveUI(); }
  M.setLayout(lay); SR.history.commit(); return null;
}
function reset() { SR.select(null); SR.selectSlot(null); M.setLayout(blank()); SR.history.commit(); }

SR.io = {loadUI, saveUI, loadInitial, initCloud, saveFile, renderPlan, renderElev, csv, importText, reset, exportJSON: () => JSON.stringify(M.snapshot(), null, 1), syncState: () => cloud.state};
})();
