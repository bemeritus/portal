/* Интерфейс: верхняя полоса, вкладки панели, инспектор объекта и стойки, сводка, экспорт, подсказки. */
(function () {
'use strict';
const SR = window.SR; if (!SR.three) return;
const K = SR.K, U = SR.U, M = SR.model, I = SR.items, T = SR.three, st = SR.state, {el, $} = U, {L, W, H} = K, G = T.G, C = T.C;
const DIM_LAYERS = ['dimRoom', 'dimRacks', 'dimShelf', 'dimAC', 'dimTray', 'dimDoor'];
const btn = (text, fn, cls, kbd) => el('button', {class: 'b' + (cls ? ' ' + cls : ''), type: 'button', onclick: fn}, kbd ? [text, el('kbd', {text: kbd})] : text);
const h2 = (text, extra) => el('h2', null, extra ? [text, el('b', {text: extra})] : text);
const fld = (label, input, wide) => el('label', {class: 'fld' + (wide ? ' wide' : '')}, [el('span', {text: label}), input]);
function seg(opts, cur, onPick, label) {
  const box = el('div', {class: 'seg fill', role: 'group', 'aria-label': label});
  opts.forEach(o => box.appendChild(el('button', {type: 'button', 'data-v': o[0], 'aria-pressed': String(o[0] === cur), text: o[1], onclick: () => { box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === o[0]))); onPick(o[0]); }})));
  box.set = v => box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
  return box;
}
function check(text, on, fn, dot) { const cb = el('input', {type: 'checkbox', checked: on, onchange: () => fn(cb.checked)}); const l = el('label', {class: 'row'}, [cb, dot ? el('span', {class: 'dot', style: 'background:' + dot}) : null, text]); l.box = cb; return l; }

/* ================= окно и уведомления ================= */
const modal = $('modal'); let lastFocus = null;
function openModal(title, node) { lastFocus = document.activeElement; $('mtitle').textContent = title; const b = $('mbody'); b.textContent = ''; b.appendChild(node); modal.hidden = false; (b.querySelector('[data-focus]') || $('mclose')).focus(); }
function closeModal() { if (modal.hidden) return; modal.hidden = true; $('mbody').textContent = ''; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
$('mclose').addEventListener('click', closeModal);
modal.addEventListener('pointerdown', e => { if (e.target === modal) closeModal(); });
SR.modalOpen = () => !modal.hidden; SR.on('modal-close', closeModal);
let toastT = null;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200); }
SR.on('toast', toast);
function confirmBox(title, text, yes, fn) {
  const w = el('div', null, [el('p', {text}), el('div', {class: 'row2'}, [btn(yes, () => { closeModal(); fn(); }, 'danger'), btn('Отмена', closeModal)])]);
  openModal(title, w);
}

/* ================= верхняя полоса ================= */
const HINTS = {
  view: 'Левая кнопка вращает, правая двигает, колесо приближает к курсору. Щелчок выбирает, двойной щелчок приближает.',
  edit: 'Тащите объект по полу. Стрелки двигают на 1 см, с Shift на 10. R поворачивает, Delete удаляет, Ctrl+Z отменяет.',
  measure: 'Щёлкните две точки. Курсор прилипает к углам. Shift держит линию по одной оси, Esc отменяет начатый замер.',
  note: 'Щёлкните место в комнате и введите текст заметки.',
  walk: 'Прогулка: W A S D или щелчок по полу, мышью осматривайтесь. Esc возвращает прежний вид.'
};
function syncTop() {
  document.querySelectorAll('#modes button').forEach(b => b.setAttribute('aria-pressed', String(!SR.cam.walking() && b.dataset.m === SR.mode)));
  $('b-walk').setAttribute('aria-pressed', String(SR.cam.walking())); $('walkhud').hidden = !SR.cam.walking();
  $('st-hint').textContent = SR.cam.walking() ? HINTS.walk : HINTS[SR.mode];
  $('b-proj').textContent = SR.cam.isOrtho() ? 'Ортогональ' : 'Перспектива';
  $('b-undo').disabled = !SR.history.canUndo(); $('b-redo').disabled = !SR.history.canRedo();
  $('b-dims').setAttribute('aria-pressed', String(DIM_LAYERS.some(n => G[n].visible)));
}
document.querySelectorAll('#modes button').forEach(b => b.addEventListener('click', () => SR.setMode(b.dataset.m)));
$('b-walk').addEventListener('click', () => SR.cam.setWalk(!SR.cam.walking()));
$('b-walk-exit').addEventListener('click', () => SR.cam.setWalk(false));
$('b-undo').addEventListener('click', () => SR.history.undo());
$('b-redo').addEventListener('click', () => SR.history.redo());
$('b-proj').addEventListener('click', () => SR.cam.setOrtho(!SR.cam.isOrtho()));
function toggleDims() { const on = !DIM_LAYERS.some(n => G[n].visible); DIM_LAYERS.forEach(n => { G[n].visible = on; }); syncLayers(); syncTop(); SR.io.saveUI(); }
$('b-dims').addEventListener('click', toggleDims); SR.on('toggle-dims', toggleDims);
function setSide(on) { SR.ui.side = on; $('app').classList.toggle('noside', !on); SR.resize(); SR.io.saveUI(); }
$('b-side').addEventListener('click', () => setSide(!SR.ui.side)); SR.on('toggle-side', () => setSide(!SR.ui.side));
const SYNC = {local: ['Сохранено в браузере', ''], connecting: ['Подключение…', ''], synced: ['Сохранено', 'ok'], saving: ['Сохранение…', ''], readonly: ['Только просмотр', 'warn'], error: ['Хранилище недоступно', 'warn'], offline: ['Нет связи с хранилищем', 'warn']};
const SYNC_TIP = {local: 'Раскладка хранится в этом браузере. Для переноса используйте JSON на вкладке «Данные».', synced: 'Раскладка лежит в хранилище страницы и видна всем, кому открыт доступ.', readonly: 'У вас нет права записи: правки останутся только в этом браузере.', error: 'Запись в хранилище страницы не прошла. Правки сохранены в этом браузере.', offline: 'Хранилище не отвечает. Правки сохранены в этом браузере и отправятся, когда связь вернётся.'};
SR.on('sync', s => { const c = $('sync'), v = SYNC[s] || SYNC.local; c.textContent = v[0]; c.className = 'chip ' + v[1]; c.title = SYNC_TIP[s] || ''; });

/* ---------- поиск ---------- */
const q = $('q'), qres = $('q-res'); let qlist = [], qcur = 0;
const urange = d => d.n > 1 ? 'U' + d.u + '–' + (d.u + d.n - 1) : 'U' + d.u;
function showDevice(it, d) { if (SR.ui.doorMode === 'closed' && !it.glass && !I.doorOpen(it)) I.toggleDoor(it); SR.select(it, d); SR.cam.focusDev(it, d); }
function searchAll(text) {
  const s = text.trim().toLowerCase(), out = []; if (!s) return out;
  const has = v => String(v || '').toLowerCase().indexOf(s) >= 0;
  st.items.forEach(it => {
    if (has(it.name)) out.push({t: it.name, m: it.kind === 'rack' ? 'стойка' : 'объект', s: U.numU(it.w) + ' × ' + U.numU(it.d) + ' × ' + U.numU(it.h) + U.sufU(), go: () => { SR.select(it); SR.cam.focusItem(it); }});
    (it.devices || []).forEach(d => { if (has(d.name) || has(d.note)) out.push({t: d.name, m: urange(d), s: it.name + ' · ' + SR.DEV[d.type].n + (d.note ? ' · ' + d.note : ''), go: () => showDevice(it, d)}); });
  });
  if (st.shelf) for (let n = 1; n <= M.SLOTS; n++) { const c = st.shelf[n]; if (c && (has(c.name) || has(c.note))) out.push({t: c.name, m: M.slotInfo(n).label, s: 'Стелаж' + (c.note ? ' · ' + c.note : ''), go: () => { SR.selectSlot(n); SR.cam.focusSlot(n); }}); }
  st.notes.forEach(n => { if (has(n.t)) out.push({t: n.t, m: 'заметка', s: 'x ' + U.numU(n.p[0]) + ' · z ' + U.numU(n.p[2]), go: () => SR.cam.focusPoint(T.V3(n.p[0], n.p[1], n.p[2]), 120)}); });
  return out.slice(0, 40);
}
function renderSearch() {
  qlist = searchAll(q.value); qcur = 0; qres.textContent = '';
  if (!q.value.trim()) { qres.hidden = true; return; }
  const r = q.getBoundingClientRect(); qres.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 348)) + 'px'; qres.style.top = (r.bottom + 4) + 'px'; qres.hidden = false;
  if (!qlist.length) { qres.appendChild(el('div', {class: 'none', text: 'Ничего не найдено. Поиск идёт по названиям стоек, устройств, ячеек стелажа и заметкам.'})); return; }
  qlist.forEach((x, i) => qres.appendChild(el('button', {type: 'button', class: i === 0 ? 'cur' : '', onclick: () => pickSearch(i)}, [el('span', {text: x.t}), el('span', {class: 'mt', text: x.m}), el('small', {text: x.s})])));
}
function pickSearch(i) { const x = qlist[i]; if (!x) return; qres.hidden = true; q.blur(); setTab('obj'); x.go(); }
q.addEventListener('input', renderSearch); q.addEventListener('focus', renderSearch);
q.addEventListener('keydown', ev => {
  if (ev.code === 'ArrowDown' || ev.code === 'ArrowUp') { ev.preventDefault(); if (!qlist.length) return; qcur = (qcur + (ev.code === 'ArrowDown' ? 1 : qlist.length - 1)) % qlist.length; qres.querySelectorAll('button').forEach((b, i) => { b.classList.toggle('cur', i === qcur); if (i === qcur) b.scrollIntoView({block: 'nearest'}); }); }
  else if (ev.code === 'Enter') { ev.preventDefault(); pickSearch(qcur); }
});
document.addEventListener('pointerdown', ev => { if (!qres.hidden && !qres.contains(ev.target) && ev.target !== q) qres.hidden = true; });
SR.on('search', () => { q.focus(); q.select(); });

/* ================= вкладки ================= */
const TABS = ['obj', 'view', 'sum', 'data'];
function setTab(t) { SR.ui.tab = t; document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === t))); TABS.forEach(n => { $('p-' + n).hidden = n !== t; }); if (t === 'sum') renderSum(); SR.io.saveUI(); }
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));

/* ================= вкладка «Объект» ================= */
let rackView = 'map', devForm = null, formItem = null;
const PRESETS = [
  {t: 'Стойка 600×1000', o: Object.assign({kind: 'rack', glass: false}, K.RACK)},
  {t: 'Ящик или шкаф', o: {kind: 'box', w: 60, d: 60, h: 100, color: '#3a4452'}}
];
function addSection() {
  const sec = el('section', null, [h2('Добавить')]), g = el('div', {class: 'grid2'});
  PRESETS.forEach(p => g.appendChild(btn(p.t, () => { const n = st.items.filter(i => i.kind === p.o.kind).length + 1; SR.edit.addItem(Object.assign({name: (p.o.kind === 'rack' ? 'Стойка ' : 'Объект ') + n}, p.o)); })));
  sec.appendChild(g);
  sec.appendChild(check('Прилипать к стенам и краям соседей', SR.ui.snap, v => { SR.ui.snap = v; SR.io.saveUI(); }));
  const stp = el('select', {id: 'f-step', onchange: () => { SR.ui.step = +stp.value; SR.io.saveUI(); }}, [.5, 1, 5, 10].map(v => el('option', {value: String(v), text: v + ' см', selected: SR.ui.step === v})));
  sec.appendChild(fld('Шаг перемещения мышью', stp));
  return sec;
}
function setIfIdle(id, val) { const e = $(id); if (e && document.activeElement !== e) e.value = val; }
function applyFields(rebuild) {
  const it = SR.sel.it; if (!it) return;
  const f = M.fp(it), num = id => parseFloat($(id).value), x0 = num('f-x'), z0 = num('f-z'), w = num('f-w'), d = num('f-d'), h = num('f-h');
  /* размер стойки фиксирован, меняется только положение */
  if (it.kind !== 'rack') { if (isFinite(w) && w >= 10) it.w = Math.min(w, 400); if (isFinite(d) && d >= 10) it.d = Math.min(d, 400); if (isFinite(h) && h >= 10) it.h = Math.min(h, H - 1); }
  const g = M.fp(it); it.cx = (isFinite(x0) ? x0 : f.x0) + g.fw / 2; it.cz = (isFinite(z0) ? z0 : f.z0) + g.fd / 2;
  if (rebuild) { I.buildItem(it); SR.edit.changed(); renderObj(); } else { I.place(it); SR.edit.changed(); }
}
function itemSection(it) {
  const sec = el('section', null, [h2(it.kind === 'rack' ? 'Стойка' : 'Объект', it.kind === 'rack' ? M.unitsOf(it) + 'U' : '')]);
  const name = el('input', {type: 'text', id: 'f-name', value: it.name, maxlength: '60', oninput: () => { it.name = name.value; I.redrawTag(it); syncStatus(); }, onchange: () => SR.edit.changed()});
  sec.appendChild(fld('Название', name, true));
  const n = (id, min, fn) => el('input', {type: 'number', id, step: '0.5', min: min === undefined ? null : String(min), onchange: fn});
  sec.appendChild(fld('До левой стены, см', n('f-x', undefined, () => applyFields(false))));
  sec.appendChild(fld('До стены стелажа, см', n('f-z', undefined, () => applyFields(false))));
  if (it.kind === 'rack') sec.appendChild(el('p', {class: 'hint', text: 'Типоразмер стоек единый: 60 × 100 × 204 см, ' + M.unitsOf(it) + 'U.'}));
  else {
    sec.appendChild(fld('Ширина, см', n('f-w', 10, () => applyFields(true))));
    sec.appendChild(fld('Глубина, см', n('f-d', 10, () => applyFields(true))));
    sec.appendChild(fld('Высота, см', n('f-h', 10, () => applyFields(true))));
  }
  sec.appendChild(el('p', {class: 'hint', id: 'f-info'})); sec.appendChild(el('p', {class: 'warn', id: 'f-warn', hidden: true}));
  const g = el('div', {class: 'grid2'}, [btn('Повернуть 90°', SR.edit.rotateSel, '', 'R'), btn('Показать', () => SR.cam.focusItem(it), '', 'F'), btn('Дубликат', SR.edit.duplicateSel, '', 'Ctrl+D')]);
  if (M.baseOf(it)) g.appendChild(el('button', {class: 'b', type: 'button', id: 'b-home', text: 'На место по замерам', onclick: SR.edit.homeSel}));
  g.appendChild(btn('Удалить', SR.edit.deleteSel, 'danger', 'Del'));
  sec.appendChild(g);
  if (it.kind === 'rack') {
    sec.appendChild(el('p', {class: 'hint', text: 'Дверь этой стойки'}));
    sec.appendChild(seg([['g', 'Стекло'], ['p', 'Перфорация']], it.glass ? 'g' : 'p', v => { it.glass = v === 'g'; I.buildItem(it); SR.edit.changed(); }, 'Тип двери'));
    sec.appendChild(btn(I.doorOpen(it) ? 'Закрыть дверь' : 'Открыть дверь', () => { I.toggleDoor(it); renderObj(); }, '', 'O'));
  } else {
    const col = el('input', {type: 'color', id: 'f-color', value: it.color || '#3a4452', onchange: () => { it.color = col.value; I.buildItem(it); SR.edit.changed(); }});
    sec.appendChild(fld('Цвет', col));
  }
  return sec;
}
function syncSel() {
  const it = SR.sel.it; if (!it || !$('f-x')) return;
  const f = M.fp(it);
  setIfIdle('f-name', it.name); setIfIdle('f-x', +f.x0.toFixed(2)); setIfIdle('f-z', +f.z0.toFixed(2)); if (it.kind !== 'rack') { setIfIdle('f-w', it.w); setIfIdle('f-d', it.d); setIfIdle('f-h', it.h); }
  $('f-info').textContent = 'До правой стены ' + U.t2(L - f.x1) + ' см · до стены за стойками ' + U.t2(W - f.z1) + ' см · поворот ' + it.rot + '°';
  const cf = M.conflicts(it), w = $('f-warn'); w.hidden = !cf.length; w.textContent = cf.join('; ');
  const hb = $('b-home'); if (hb) hb.disabled = M.isBase(it);
}

/* ---------- устройства стойки ---------- */
const stripe = name => 'hsl(' + (U.hash(name) % 360) + ',55%,55%)';
function usageBar(used, total) { const f = total ? used / total : 0; return el('div', {class: 'bar'}, el('i', {class: f > .95 ? 'full' : f > .75 ? 'hi' : '', style: 'width:' + Math.round(f * 100) + '%'})); }
function rackSection(it) {
  const s = M.rackStats(it), sec = el('section', null, [h2('Устройства', s.known ? s.used + ' из ' + s.U + 'U' + (s.pw ? ' · ' + U.fmtW(s.pw) : '') : 'не заполнено')]);
  if (s.known) sec.appendChild(usageBar(s.used, s.U));
  else sec.appendChild(el('p', {class: 'hint', text: 'В 3D показано условное наполнение. Добавьте первое устройство, и стойка покажет только то, что вы внесли.'}));
  sec.appendChild(seg([['map', 'Схема'], ['text', 'Текстом']], rackView, v => { rackView = v; renderObj(); }, 'Способ правки'));
  if (rackView === 'text') {
    const ta = el('textarea', {id: 'f-dev', spellcheck: 'false', placeholder: '1-2 ИБП APC | 900 Вт\n10-11 DELL R740 клиент | 450 Вт | договор 118\n40 Коммутатор'}); ta.value = M.devText(it);
    const err = el('p', {class: 'warn', hidden: true});
    sec.appendChild(ta);
    sec.appendChild(el('p', {class: 'hint', text: 'Строка: юнит снизу или диапазон через дефис, затем название. Через «|» можно добавить мощность и заметку.'}));
    sec.appendChild(err);
    sec.appendChild(btn('Применить список', () => { const r = M.parseDev(ta.value, M.unitsOf(it)); if (r.errs.length) { err.hidden = false; err.textContent = r.errs.join('; '); return; } it.devices = r.out; devForm = null; I.buildItem(it); SR.select(it, null); SR.edit.changed(); }, 'primary'));
  } else {
    sec.appendChild(elevation(it));
    if (devForm) sec.appendChild(deviceForm(it));
    else sec.appendChild(el('p', {class: 'hint', text: 'Нажмите свободный юнит, чтобы поставить устройство, или устройство, чтобы изменить его.'}));
  }
  sec.appendChild(el('div', {class: 'grid2'}, [
    btn('Пустая стойка', () => { it.devices = []; devForm = null; I.buildItem(it); SR.select(it, null); SR.edit.changed(); }),
    btn('Условное наполнение', () => { it.devices = null; devForm = null; I.buildItem(it); SR.select(it, null); SR.edit.changed(); })]));
  return sec;
}
function elevation(it) {
  const Un = M.unitsOf(it), list = it.devices || [], g = el('div', {class: 'elev', style: 'grid-template-rows:repeat(' + Un + ',15px)'}), busy = {};
  list.forEach(d => { for (let u = d.u; u < d.u + d.n; u++) busy[u] = true; });
  for (let u = Un; u >= 1; u--) {
    const row = Un - u + 1;
    g.appendChild(el('span', {class: 'un', style: 'grid-column:1;grid-row:' + row, text: String(u)}));
    if (!busy[u]) g.appendChild(el('button', {type: 'button', class: 'free' + (devForm && !devForm.dev && devForm.u === u ? ' cur' : ''), style: 'grid-column:2;grid-row:' + row, title: 'Юнит ' + u + ' свободен', 'aria-label': 'Свободный юнит ' + u,
      onclick: () => { devForm = {dev: null, u}; SR.select(it, null); }}));
  }
  list.forEach(d => g.appendChild(el('button', {type: 'button', class: 'dev' + (SR.sel.dev === d ? ' cur' : ''), title: d.name + ' · ' + urange(d) + (d.pw ? ' · ' + d.pw + ' Вт' : ''),
    style: 'grid-column:2;grid-row:' + (Un - (d.u + d.n - 1) + 1) + '/span ' + d.n + ';background:' + SR.DEV[d.type].c + ';border-left-color:' + stripe(d.name),
    onclick: () => { if (SR.ui.doorMode === 'closed' && !it.glass && !I.doorOpen(it)) I.toggleDoor(it); SR.select(it, d); }}, [d.name, el('small', {text: urange(d)})])));
  return g;
}
function deviceForm(it) {
  const d = devForm.dev, Un = M.unitsOf(it), box = el('div', {class: 'devform'}, [el('h3', {text: d ? 'Устройство' : 'Новое устройство'})]);
  let typeTouched = !!d;
  const name = el('input', {type: 'text', id: 'd-name', value: d ? d.name : '', maxlength: '80', placeholder: 'Например, DELL R740 клиент', oninput: () => { if (!typeTouched) type.value = SR.guessType(name.value); }});
  const u = el('input', {type: 'number', id: 'd-u', min: '1', max: String(Un), step: '1', value: String(d ? d.u : devForm.u)});
  const n = el('input', {type: 'number', id: 'd-n', min: '1', max: String(Un), step: '1', value: String(d ? d.n : 1)});
  const type = el('select', {id: 'd-type', onchange: () => { typeTouched = true; }}, Object.keys(SR.DEV).map(k => el('option', {value: k, text: SR.DEV[k].n, selected: (d ? d.type : 'server') === k})));
  const pw = el('input', {type: 'number', id: 'd-pw', min: '0', step: '10', value: d && d.pw ? String(d.pw) : '', placeholder: '0'});
  const note = el('input', {type: 'text', id: 'd-note', value: d ? d.note || '' : '', maxlength: '200', placeholder: 'Клиент, договор, серийный номер'});
  const err = el('p', {class: 'warn', hidden: true});
  box.appendChild(fld('Название', name, true));
  box.appendChild(el('div', {class: 'grid2'}, [fld('Юнит снизу', u, true), fld('Высота, U', n, true)]));
  box.appendChild(el('div', {class: 'grid2'}, [fld('Тип', type, true), fld('Мощность, Вт', pw, true)]));
  box.appendChild(fld('Заметка', note, true)); box.appendChild(err);
  const save = () => {
    const nm = name.value.trim(), uu = Math.round(+u.value), nn = Math.round(+n.value);
    if (!nm) { err.hidden = false; err.textContent = 'Введите название устройства.'; name.focus(); return; }
    if (!(uu >= 1) || !(nn >= 1) || !M.unitsFree(it, uu, nn, d)) { err.hidden = false; err.textContent = 'Юниты ' + uu + '–' + (uu + nn - 1) + ' заняты или выходят за стойку (1–' + Un + ').'; return; }
    if (it.devices === null) it.devices = [];
    const tgt = d || {}; Object.assign(tgt, {u: uu, n: nn, name: nm, type: type.value, pw: Math.max(0, Math.round(+pw.value || 0)), note: note.value.trim()});
    if (!d) it.devices.push(tgt);
    if (SR.ui.doorMode === 'closed' && !it.glass && !I.doorOpen(it)) I.toggleDoor(it);
    devForm = {dev: tgt, u: uu}; I.buildItem(it); I.sweepTextures(); SR.select(it, tgt); SR.edit.changed();
  };
  box.addEventListener('keydown', ev => { if (ev.code === 'Enter' && ev.target.tagName !== 'SELECT') { ev.preventDefault(); save(); } });
  const row = el('div', {class: 'row2'}, [btn(d ? 'Сохранить' : 'Поставить', save, 'primary')]);
  if (d) row.appendChild(btn('Убрать из стойки', () => { it.devices.splice(it.devices.indexOf(d), 1); devForm = null; I.buildItem(it); SR.select(it, null); SR.edit.changed(); }, 'danger'));
  row.appendChild(btn('Отмена', () => { devForm = null; SR.select(it, null); }));
  box.appendChild(row);
  return box;
}

/* ---------- стелаж ---------- */
function shelfMap() {
  const g = el('div', {class: 'shelfmap', role: 'group', 'aria-label': 'Ячейки стелажа'});
  for (let n = 1; n <= M.SLOTS; n++) { const s = M.slotInfo(n), cell = st.shelf && st.shelf[n];
    g.appendChild(el('button', {type: 'button', class: (s.blocked ? 'blk' : cell ? 'on' : '') + (SR.sel.slot === n ? ' cur' : ''), text: n <= 28 ? String(n) : '', title: 'Ячейка ' + s.label + (s.blocked ? ': под кондиционером' : cell ? ': ' + cell.name : ': свободна'), onclick: () => SR.selectSlot(n)})); }
  return g;
}
function shelfCount() { return st.shelf ? Object.keys(st.shelf).length : 0; }
function shelfSection() {
  const sec = el('section', null, [h2('Стелаж colocation', st.shelf ? shelfCount() + ' из ' + M.SLOTS : 'не заполнен'), shelfMap()]);
  sec.appendChild(el('p', {class: 'hint', text: 'Ряды сверху вниз: верхняя полка 1–14, средняя 15–28, нижняя без табличек. Заштрихованные ячейки закрыты кондиционерами.'}));
  if (st.shelf) sec.appendChild(btn('Вернуть условное оборудование', () => confirmBox('Стелаж', 'Убрать все внесённые корпуса со стелажа и показать условное наполнение?', 'Да, убрать', () => { st.shelf = null; SR.selectSlot(null); I.rebuildShelf(); I.sweepTextures(); SR.edit.changed(); renderObj(); })));
  return sec;
}
function slotSection(n) {
  const s = M.slotInfo(n), cell = st.shelf && st.shelf[n], sec = el('section', null, [h2('Ячейка стелажа', s.label)]);
  if (s.blocked) { sec.appendChild(el('p', {class: 'hint', text: 'Над этой ячейкой висит кондиционер: до него около 16 см, корпус Tower не встанет.'})); return sec; }
  const name = el('input', {type: 'text', id: 's-name', value: cell ? cell.name : '', maxlength: '60', placeholder: 'Клиент или имя сервера'});
  const pw = el('input', {type: 'number', id: 's-pw', min: '0', step: '10', value: cell && cell.pw ? String(cell.pw) : '', placeholder: '0'});
  const note = el('input', {type: 'text', id: 's-note', value: cell ? cell.note || '' : '', maxlength: '200'});
  const err = el('p', {class: 'warn', hidden: true});
  sec.appendChild(fld('Название', name, true)); sec.appendChild(fld('Мощность, Вт', pw)); sec.appendChild(fld('Заметка', note, true)); sec.appendChild(err);
  if (st.shelf === null) sec.appendChild(el('p', {class: 'hint', text: 'Сейчас на стелаже условное оборудование. После первого сохранения останется только то, что вы внесли.'}));
  const save = () => { const nm = name.value.trim(); if (!nm) { err.hidden = false; err.textContent = 'Введите название.'; name.focus(); return; }
    if (st.shelf === null) st.shelf = {}; st.shelf[n] = {name: nm, pw: Math.max(0, Math.round(+pw.value || 0)), note: note.value.trim()}; I.rebuildShelf(); I.sweepTextures(); SR.edit.changed(); renderObj(); };
  sec.addEventListener('keydown', ev => { if (ev.code === 'Enter') { ev.preventDefault(); save(); } });
  const row = el('div', {class: 'row2'}, [btn(cell ? 'Сохранить' : 'Занять ячейку', save, 'primary')]);
  if (cell) row.appendChild(btn('Освободить', () => { delete st.shelf[n]; I.rebuildShelf(); I.sweepTextures(); SR.edit.changed(); renderObj(); }, 'danger'));
  sec.appendChild(row);
  return sec;
}

/* ---------- списки ---------- */
function objectList() {
  const sec = el('section', null, [h2('Объекты', String(st.items.length))]), list = el('div', {class: 'list'});
  st.items.slice().sort((a, b) => M.fp(a).x0 - M.fp(b).x0).forEach(it => {
    const s = it.kind === 'rack' ? M.rackStats(it) : null, bad = M.conflicts(it).length > 0;
    list.appendChild(el('button', {type: 'button', class: 'item' + (bad ? ' bad' : ''), title: bad ? M.conflicts(it).join('; ') : 'Выбрать', onclick: () => SR.select(it), ondblclick: () => SR.cam.focusItem(it)}, [
      el('span', {class: 'nm', text: it.name}), el('span', {class: 'mt', text: s ? (s.known ? s.used + '/' + s.U + 'U' : s.U + 'U') : U.numU(it.w) + '×' + U.numU(it.d)}),
      s && s.known ? usageBar(s.used, s.U) : null]));
  });
  if (!st.items.length) list.appendChild(el('p', {class: 'hint', text: 'Объектов нет. Включите «Правка» и добавьте стойку.'}));
  sec.appendChild(list); return sec;
}
function measureSection() {
  const sec = el('section', null, [h2('Замеры линейкой', String(st.measures.length))]);
  if (!st.measures.length) sec.appendChild(el('p', {class: 'hint', text: 'Пока нет замеров. Включите «Линейка» и щёлкните две точки.'}));
  st.measures.forEach((m, i) => { const d = Math.hypot(m.a[0] - m.b[0], m.a[1] - m.b[1], m.a[2] - m.b[2]);
    sec.appendChild(el('div', {class: 'mrow'}, [el('span', {text: (i + 1) + '. ' + U.fmt([d])}), el('button', {type: 'button', text: '✕', 'aria-label': 'Удалить замер ' + (i + 1), onclick: () => { st.measures.splice(i, 1); I.rebuildMeasure(null); SR.edit.changed(); renderObj(); }})])); });
  if (st.measures.length) sec.appendChild(btn('Очистить замеры', () => { st.measures = []; I.rebuildMeasure(null); SR.edit.changed(); renderObj(); }));
  return sec;
}
function noteSection() {
  const sec = el('section', null, [h2('Заметки', String(st.notes.length))]);
  if (!st.notes.length) sec.appendChild(el('p', {class: 'hint', text: 'Заметок нет. Включите «Заметка» и щёлкните место в комнате.'}));
  st.notes.forEach((n, i) => sec.appendChild(el('div', {class: 'mrow'}, [el('span', {text: (i + 1) + '. ' + n.t, title: n.t, style: 'cursor:pointer', onclick: () => SR.cam.focusPoint(T.V3(n.p[0], n.p[1], n.p[2]), 120)}),
    el('button', {type: 'button', text: '✕', 'aria-label': 'Удалить заметку ' + (i + 1), onclick: () => { st.notes.splice(i, 1); I.rebuildNotes(); SR.edit.changed(); renderObj(); }})])));
  return sec;
}
SR.on('note-at', p => {
  const inp = el('input', {type: 'text', maxlength: '120', placeholder: 'Например: сюда встанет стойка 5', 'data-focus': '1'});
  const add = () => { const t = inp.value.trim(); if (!t) { inp.focus(); return; } st.notes.push({p, t}); I.rebuildNotes(); SR.edit.changed(); closeModal(); renderObj(); };
  inp.addEventListener('keydown', ev => { if (ev.code === 'Enter') { ev.preventDefault(); add(); } });
  openModal('Новая заметка', el('div', {style: 'display:flex;flex-direction:column;gap:10px;min-width:min(420px,80vw)'}, [inp, el('div', {class: 'row2'}, [btn('Добавить', add, 'primary'), btn('Отмена', closeModal)])]));
});

function renderObj() {
  const p = $('p-obj'), top = p.scrollTop, it = SR.sel.it;
  if (formItem !== it) { formItem = it; devForm = null; }
  if (it && SR.sel.dev) devForm = {dev: SR.sel.dev, u: SR.sel.dev.u}; else if (devForm && devForm.dev) devForm = null;
  p.textContent = '';
  if (SR.mode === 'edit') p.appendChild(addSection());
  if (SR.mode === 'measure') p.appendChild(measureSection());
  if (SR.mode === 'note') p.appendChild(noteSection());
  if (it) { p.appendChild(itemSection(it)); if (it.kind === 'rack') p.appendChild(rackSection(it)); }
  else if (SR.sel.slot) { p.appendChild(slotSection(SR.sel.slot)); p.appendChild(shelfSection()); }
  else {
    p.appendChild(objectList()); p.appendChild(shelfSection());
    if (SR.mode !== 'measure' && st.measures.length) p.appendChild(measureSection());
    if (SR.mode !== 'note' && st.notes.length) p.appendChild(noteSection());
  }
  p.scrollTop = top; syncSel(); syncStatus();
}
function syncStatus() {
  const s = SR.sel; let t = '';
  if (s.it && s.dev) t = s.it.name + ' › ' + s.dev.name + ' · ' + urange(s.dev);
  else if (s.it) t = s.it.name + ' · ' + U.numU(s.it.w) + '×' + U.numU(s.it.d) + '×' + U.numU(s.it.h) + U.sufU();
  else if (s.slot) { const c = st.shelf && st.shelf[s.slot]; t = 'Стелаж, ячейка ' + M.slotInfo(s.slot).label + (c ? ' · ' + c.name : ''); }
  $('st-sel').textContent = t;
}

/* ================= вкладка «Вид» ================= */
const layerBoxes = {};
function syncLayers() { for (const n in layerBoxes) layerBoxes[n].checked = G[n].visible; }
function layerRow(n, text, dot) { const l = check(text, G[n].visible, v => { G[n].visible = v; syncTop(); SR.io.saveUI(); }, dot); layerBoxes[n] = l.box; return l; }
function bookmarkList() {
  const box = $('bm-list'); if (!box) return; box.textContent = '';
  if (!st.bookmarks.length) box.appendChild(el('p', {class: 'hint', text: 'Сохранённых видов нет.'}));
  st.bookmarks.forEach((b, i) => box.appendChild(el('div', {class: 'mrow'}, [el('span', {text: b.name, style: 'cursor:pointer', title: 'Перейти к виду', onclick: () => SR.cam.go(b)}),
    el('button', {type: 'button', text: '✕', 'aria-label': 'Удалить вид ' + b.name, onclick: () => { st.bookmarks.splice(i, 1); SR.edit.changed(); bookmarkList(); }})])));
}
function buildView() {
  const p = $('p-view'); p.textContent = '';
  const pg = el('div', {class: 'grid2'}); Object.keys(SR.cam.VIEWS).forEach((k, i) => pg.appendChild(btn(SR.cam.VIEWS[k].n, () => SR.cam.preset(k), '', String(i + 1))));
  p.appendChild(el('section', null, [h2('Готовые виды'), pg]));
  p.appendChild(el('section', null, [h2('Свои виды'), el('div', {id: 'bm-list'}),
    btn('Запомнить текущий вид', () => { if (SR.cam.walking()) { toast('Выйдите из прогулки, чтобы сохранить вид.'); return; } const v = SR.cam.getView(); v.name = 'Вид ' + (st.bookmarks.length + 1); st.bookmarks.push(v); SR.edit.changed(); bookmarkList(); })]));
  const doors = seg([['closed', 'Закрыты'], ['ghost', 'Прозрачные'], ['open', 'Открыты']], SR.ui.doorMode, v => { SR.ui.doorMode = v; st.items.forEach(I.applyDoorMode); SR.io.saveUI(); }, 'Двери стоек');
  p.appendChild(el('section', null, [h2('Двери'), el('p', {class: 'hint', text: 'Двери стоек'}), doors,
    check('Дверь комнаты открыта', SR.ui.roomDoor, v => { SR.ui.roomDoor = v; SR.io.saveUI(); })]));
  p.appendChild(el('section', null, [h2('Раскраска стоек'), seg([['none', 'Нет'], ['fill', 'Заполнение'], ['power', 'Мощность']], SR.ui.colorMode, v => { SR.ui.colorMode = v; SR.dirty = true; SR.io.saveUI(); }, 'Раскраска стоек'),
    el('p', {class: 'hint', text: 'Зелёный — свободно, красный — занято. Работает для стоек с заполненным составом.'})]));
  const scale = el('input', {type: 'range', id: 'lscale', min: '60', max: '180', value: String(Math.round(SR.ui.labelScale * 100)), 'aria-label': 'Размер подписей', oninput: () => { SR.ui.labelScale = scale.value / 100; SR.io.saveUI(); }});
  p.appendChild(el('section', null, [h2('Подписи и единицы'),
    seg([['cm', 'сантиметры'], ['m', 'метры']], SR.ui.unit, v => { SR.ui.unit = v; SR.labels.redrawAll(); renderObj(); SR.io.saveUI(); }, 'Единицы измерения'),
    el('p', {class: 'hint', text: 'Размер подписей'}), scale,
    check('Прятать подписи, которые наезжают друг на друга', SR.ui.declutter, v => { SR.ui.declutter = v; SR.io.saveUI(); })]));
  p.appendChild(el('section', null, [h2('Картинка'),
    check('Тени', SR.ui.shadows, v => { SR.ui.shadows = v; T.setShadows(v); SR.io.saveUI(); }),
    check('Светодиоды оборудования', SR.ui.leds, v => { SR.ui.leds = v; I.setLeds(v); SR.io.saveUI(); }),
    layerRow('grid', 'Сетка пола: 50 см и 1 м'), layerRow('ceiling', 'Потолок')]));
  const lo = el('details', null, [el('summary', {text: 'Объекты'})]);
  [['racks', 'Стойки и добавленные объекты'], ['shelf', 'Стелаж'], ['equip', 'Оборудование на стелаже'], ['ac', 'Кондиционеры'], ['tray', 'Кабельный лоток'], ['doorSafe', 'Дверь и сейф'], ['chairs', 'Стулья'], ['details', 'Лампы, камера, щиток (по фото)'], ['notes', 'Заметки'], ['measure', 'Замеры линейкой']].forEach(r => lo.appendChild(layerRow(r[0], r[1])));
  p.appendChild(lo);
  const ld = el('details', {open: ''}, [el('summary', {text: 'Размеры'})]);
  [['dimRoom', 'Комната', C.room], ['dimRacks', 'Стойки и проходы', C.racks], ['dimShelf', 'Стелаж', C.shelf], ['dimAC', 'Кондиционеры', C.ac], ['dimTray', 'Лоток', C.tray], ['dimDoor', 'Дверь и сейф', C.door]].forEach(r => ld.appendChild(layerRow(r[0], r[1], r[2])));
  p.appendChild(ld);
  bookmarkList();
}

/* ================= вкладка «Сводка» ================= */
function renderSum() {
  const p = $('p-sum'); if (p.hidden) return; p.textContent = '';
  const racks = st.items.filter(i => i.kind === 'rack'); let U_all = 0, U_used = 0, pw = 0, devs = 0, known = 0;
  racks.forEach(it => { const s = M.rackStats(it); if (s.known) { known++; U_all += s.U; U_used += s.used; pw += s.pw; devs += s.count; } });
  let spw = 0; if (st.shelf) for (const n in st.shelf) spw += st.shelf[n].pw || 0;
  const tile = (v, t) => el('div', {class: 'tile'}, [el('b', {text: v}), el('span', {text: t})]);
  const total = pw + spw;
  p.appendChild(el('section', null, [h2('Комната'), el('div', {class: 'tiles'}, [
    tile(String(racks.length), 'стоек, заполнено ' + known),
    tile(known ? U_used + ' / ' + U_all : '—', known ? 'юнитов занято, ' + Math.round(U_used / U_all * 100) + '%' : 'юниты: состав не внесён'),
    tile(total ? U.fmtW(total) : '—', total ? 'нагрузка ≈ ' + Math.round(total * 3.412).toLocaleString('ru-RU') + ' BTU/ч тепла' : 'мощность не указана'),
    tile(String(devs), 'устройств в стойках'),
    tile(st.shelf ? shelfCount() + ' / ' + M.SLOTS : '—', st.shelf ? 'ячеек стелажа занято' : 'стелаж не заполнен'),
    tile(String(st.items.filter(i => M.conflicts(i).length).length), 'объектов с замечаниями')])]));
  const list = el('div', {class: 'list'});
  racks.slice().sort((a, b) => M.fp(a).x0 - M.fp(b).x0).forEach(it => { const s = M.rackStats(it);
    list.appendChild(el('button', {type: 'button', class: 'item', onclick: () => { SR.select(it); SR.cam.focusItem(it); setTab('obj'); }}, [
      el('span', {class: 'nm', text: it.name}), el('span', {class: 'mt', text: s.known ? s.used + '/' + s.U + 'U' + (s.pw ? ' · ' + U.fmtW(s.pw) : '') : s.U + 'U · не заполнена'}), s.known ? usageBar(s.used, s.U) : null])); });
  p.appendChild(el('section', null, [h2('Стойки'), racks.length ? list : el('p', {class: 'hint', text: 'Стоек нет.'})]));
  const bad = st.items.filter(i => M.conflicts(i).length);
  if (bad.length) { const bl = el('div', {class: 'list'}); bad.forEach(it => bl.appendChild(el('button', {type: 'button', class: 'item bad', onclick: () => { SR.select(it); SR.cam.focusItem(it); setTab('obj'); }}, [el('span', {class: 'nm', text: it.name}), el('span'), el('span', {class: 'hint bar', style: 'height:auto;background:none', text: M.conflicts(it).join('; ')})])));
    p.appendChild(el('section', null, [h2('Замечания к расстановке'), bl])); }
  p.appendChild(el('p', {class: 'hint', text: 'Мощность складывается из значений, которые вы указали у устройств и ячеек стелажа. Тепло посчитано как 1 Вт ≈ 3,412 BTU/ч.'}));
}

/* ================= вкладка «Данные» ================= */
function previewImage(title, canvas, file) {
  const img = new Image(); img.alt = title; img.src = canvas.toDataURL('image/png');
  const w = el('div', {style: 'display:flex;flex-direction:column;gap:10px'}, [img, el('div', {class: 'row2'}, [btn('Скачать PNG', () => canvas.toBlob(b => { if (b) SR.io.saveFile(file, b); }, 'image/png'), 'primary')]),
    el('p', {class: 'hint', text: 'Если скачивание не началось, нажмите на картинку правой кнопкой и сохраните её.'})]);
  openModal(title, w);
}
function jsonModal(importOnly) {
  const ta = el('textarea', {style: 'min-height:260px;width:min(900px,80vw)', spellcheck: 'false', 'data-focus': '1', placeholder: 'Вставьте сюда JSON раскладки'}); if (!importOnly) ta.value = SR.io.exportJSON();
  const msg = el('p', {class: 'hint'});
  const row = el('div', {class: 'row2'}, [btn('Применить', () => { const e = SR.io.importText(ta.value); if (e) { msg.className = 'warn'; msg.textContent = e; } else { closeModal(); toast('Раскладка загружена. Ctrl+Z вернёт прежнюю.'); } }, 'primary')]);
  if (!importOnly) {
    row.appendChild(btn('Копировать', () => { ta.select(); const fail = () => { msg.className = 'hint'; msg.textContent = 'Текст выделен, нажмите Ctrl+C.'; }; try { navigator.clipboard.writeText(ta.value).then(() => { msg.className = 'okmsg'; msg.textContent = 'Скопировано.'; }).catch(fail); } catch (e) { fail(); } }));
    row.appendChild(btn('Скачать JSON', () => SR.io.saveFile('serverroom-layout.json', ta.value)));
  }
  openModal(importOnly ? 'Загрузить раскладку' : 'Данные раскладки', el('div', {style: 'display:flex;flex-direction:column;gap:10px'}, [ta, row, msg]));
}
/* .dxf нет в списке разрешённых для скачивания со страницы расширений, поэтому внутри страницы файл отдаётся в ZIP */
function exportDxf() {
  let data;
  try { data = SR.dxf.build(); } catch (e) { toast('Не удалось собрать чертёж: ' + (e && e.message ? e.message : 'ошибка')); return; }
  const inPage = !!(window.claude && window.claude.use);
  SR.io.saveFile(inPage ? 'serverroom-dxf.zip' : 'serverroom.dxf', new Blob([inPage ? SR.dxf.zip('serverroom.dxf', data) : data]));
}
function buildData() {
  const p = $('p-data'); p.textContent = '';
  p.appendChild(el('section', null, [h2('Выгрузить'), el('div', {class: 'grid2'}, [
    btn('План сверху, PNG', () => previewImage('План для печати', SR.io.renderPlan(), 'plan-serverroom.png')),
    btn('Развёртки стоек, PNG', () => previewImage('Развёртки стоек', SR.io.renderElev(), 'racks-elevation.png')),
    btn('Инвентарь, CSV', () => SR.io.saveFile('serverroom-inventory.csv', SR.io.csv())),
    btn('Снимок 3D, PNG', () => SR.shot().then(b => { if (b) SR.io.saveFile('serverroom-3d.png', b); else toast('Не удалось снять изображение со сцены.'); })),
    btn('Раскладка, JSON', () => jsonModal(false)),
    btn('Чертёж для CAD, DXF', exportDxf)]),
    el('p', {class: 'hint', text: 'DXF открывается в AutoCAD, nanoCAD, BricsCAD и LibreCAD; в AutoCAD командой «Сохранить как» он станет DWG. Внутри только геометрия по замерам: план в миллиметрах с размерами и 3D-коробки на слое 3D.'})]));
  const file = el('input', {type: 'file', id: 'f-import', accept: '.json,application/json', hidden: true, onchange: () => { const f = file.files && file.files[0]; if (!f) return; f.text().then(t => { const e = SR.io.importText(t); toast(e || 'Раскладка загружена. Ctrl+Z вернёт прежнюю.'); file.value = ''; }); }});
  p.appendChild(el('section', null, [h2('Загрузить'), el('div', {class: 'grid2'}, [btn('JSON из файла', () => file.click()), btn('Вставить JSON', () => jsonModal(true))]), file,
    el('p', {class: 'hint', text: 'Подходит и файл из прежней версии модели: расстановка, списки устройств и замеры перенесутся.'})]));
  p.appendChild(el('section', null, [h2('Сброс'), btn('Вернуть расстановку по замерам', () => confirmBox('Сброс', 'Вернуть исходную расстановку и убрать добавленные объекты, списки устройств, стелаж, замеры, заметки и сохранённые виды? Отменить можно через Ctrl+Z.', 'Да, сбросить', () => { SR.io.reset(); toast('Расстановка сброшена. Ctrl+Z вернёт прежнюю.'); }), 'danger')]));
  p.appendChild(el('details', null, [el('summary', {text: 'Допущения модели'}), el('ul', null, [
    'Комната 554.5 × 384.5 × 241 см: середины пар замеров 554/555, 384/385, 240/242.',
    'Все стойки 60 × 100 × 204 см, 42U. Слева направо стоят по замеренным промежуткам 53, 46.5, 44 и 20 см, фронт — по замеренному проходу от стелажа; расстояние до задней стены выведено из этого.',
    'Стелаж: отступ слева 20 (из 20–30), справа вышло 81.5 (из 80–100). Три полки на равном шаге, два пролёта по 5 и 9 ячеек.',
    'Кондиционеры: три блока высотой 38 см над стелажом, отсчёт от стены с дверью, глубина 65 см (из замера 63–67).',
    'Лоток: верх на 36 см ниже потолка, ширина 20 см оценена.',
    'Лампы, извещатели, камера, щиток, термостаты, стулья и условное оборудование стоят ориентировочно, по фото.',
    'Юниты стойки: (высота − 16 см) / 4.445 см, первый юнит на 10 см от пола. Глубина устройств взята типовой по виду оборудования.',
    'Воздуховоды не моделировались.'].map(t => el('li', {text: t})))]));
}

/* ================= справка ================= */
function help() {
  const k = (keys, text) => [el('span', null, keys.map(x => el('kbd', {text: x}))), el('span', {text})];
  const rows = [el('h3', {text: 'Камера'}), ...k(['ЛКМ'], 'вращать'), ...k(['ПКМ'], 'двигать вид'), ...k(['Колесо'], 'приближать к точке под курсором'), ...k(['2×ЛКМ'], 'приблизиться к объекту или точке'),
    ...k(['←', '↑', '↓', '→'], 'сдвигать вид вдоль пола'), ...k(['1', '…', '6'], 'готовые виды'), ...k(['P'], 'перспектива или ортогональ'), ...k(['F'], 'показать выбранное, без выбора — общий вид'), ...k(['G'], 'прогулка: W A S D, Q и E поворот, Shift быстрее'),
    el('h3', {text: 'Режимы'}), ...k(['V'], 'обзор'), ...k(['E'], 'правка расстановки'), ...k(['M'], 'линейка'), ...k(['N'], 'заметка'), ...k(['Esc'], 'отменить действие, снять выбор, выйти из режима'),
    el('h3', {text: 'Правка'}), ...k(['←', '↑', '↓', '→'], 'двигать объект на 1 см, с Shift на 10'), ...k(['R'], 'повернуть на 90°'), ...k(['Del'], 'удалить объект'), ...k(['Ctrl', 'D'], 'дубликат'), ...k(['Ctrl', 'Z'], 'отменить'), ...k(['Ctrl', 'Shift', 'Z'], 'вернуть'),
    el('h3', {text: 'Разное'}), ...k(['/'], 'поиск устройства, стойки, ячейки, заметки'), ...k(['O'], 'открыть или закрыть дверь выбранной стойки'), ...k(['D'], 'показать или скрыть все размеры'), ...k(['B'], 'скрыть или показать панель')];
  openModal('Клавиши и мышь', el('div', {class: 'keys'}, rows));
}
$('b-help').addEventListener('click', help); SR.on('help', help);

/* ================= подсказка у курсора и координаты ================= */
const tip = $('tip'), stage = $('stage');
SR.on('hover', h => {
  const t = h && h.target; let title = '', sub = '';
  if (t && t.slot) { const s = M.slotInfo(t.slot), c = st.shelf && st.shelf[t.slot]; title = 'Ячейка ' + s.label; sub = s.blocked ? 'под кондиционером' : c ? c.name + (c.pw ? ' · ' + c.pw + ' Вт' : '') : 'свободна'; }
  else if (t && t.dev) { title = t.dev.name; sub = t.it.name + ' · ' + urange(t.dev) + ' · ' + SR.DEV[t.dev.type].n + (t.dev.pw ? ' · ' + t.dev.pw + ' Вт' : ''); }
  else if (t && t.it) { const s = t.it.kind === 'rack' ? M.rackStats(t.it) : null; title = t.it.name; sub = U.numU(t.it.w) + '×' + U.numU(t.it.d) + '×' + U.numU(t.it.h) + U.sufU() + (s && s.known ? ' · ' + s.used + '/' + s.U + 'U' : ''); }
  if (title) { tip.textContent = ''; tip.appendChild(el('b', {text: title})); tip.appendChild(el('span', {text: sub})); tip.hidden = false;
    const r = stage.getBoundingClientRect(), x = h.x - r.left + 14, y = h.y - r.top + 16; tip.style.left = Math.min(x, r.width - tip.offsetWidth - 8) + 'px'; tip.style.top = Math.min(y, r.height - tip.offsetHeight - 34) + 'px'; }
  else tip.hidden = true;
  const p = h && h.point; $('st-pos').textContent = p ? 'x ' + U.numU(p.x) + ' · z ' + U.numU(p.z) + (p.y > 1 ? ' · высота ' + U.numU(p.y) : '') + U.sufU() : '';
});

/* ================= связи ================= */
SR.on('sel', () => { renderObj(); if (SR.sel.it || SR.sel.slot) { if (SR.ui.tab !== 'obj') setTab('obj'); } });
SR.on('mode', () => { syncTop(); renderObj(); if (SR.mode !== 'view' && SR.ui.tab !== 'obj') setTab('obj'); });
SR.on('walk', syncTop); SR.on('proj', syncTop);
SR.on('layout', () => { I.buildAll(); renderObj(); bookmarkList(); });
SR.on('change', () => { syncTop(); renderSum(); });
SR.on('annot', renderObj);
const themeWatch = () => T.applyTheme();
new MutationObserver(themeWatch).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
if (window.matchMedia) { const mq = window.matchMedia('(prefers-color-scheme: dark)'); if (mq.addEventListener) mq.addEventListener('change', themeWatch); }

SR.uiApi = {
  init() { $('app').classList.toggle('noside', !SR.ui.side); buildView(); buildData(); setTab(SR.ui.tab); renderObj(); syncTop(); },
  syncSel, renderObj, renderSum, toast
};
})();
