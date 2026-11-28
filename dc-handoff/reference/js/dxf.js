/* Чертёж для CAD: DXF R12 в миллиметрах. Только геометрия по замерам: план сверху с размерами и 3D-коробки объектов, без заметок и пояснений.
   Текст в кодировке Windows-1251 ($DWGCODEPAGE ANSI_1251), шрифт Arial — так кириллицу читают AutoCAD, nanoCAD, BricsCAD и LibreCAD. */
(function () {
'use strict';
const SR = window.SR; if (!SR.three) return;
const K = SR.K, M = SR.model, I = SR.items, st = SR.state, {L, W, H, S, ac, acZ0, acDz, D, SF, TRAY} = K;
const MM = 10;                         /* модель в см, чертёж в мм */
const px = x => x * MM, py = z => (W - z) * MM;   /* стена стелажа сверху, как на плане PNG */

/* слои: имя, цвет ACI, тип линии */
const LAYERS = [
  ['СТЕНЫ', 7, 'CONTINUOUS'], ['ДВЕРЬ', 30, 'CONTINUOUS'], ['СТОЙКИ', 4, 'CONTINUOUS'], ['ОБЪЕКТЫ', 8, 'CONTINUOUS'],
  ['СТЕЛАЖ', 3, 'CONTINUOUS'], ['КОНДИЦИОНЕРЫ', 6, 'DASHED'], ['ЛОТОК', 140, 'DASHED'], ['СЕЙФ', 9, 'CONTINUOUS'],
  ['РАЗМЕРЫ', 2, 'CONTINUOUS'], ['ПОДПИСИ', 7, 'CONTINUOUS'], ['3D', 252, 'CONTINUOUS']
];

/* ---------- Windows-1251 ---------- */
const CP_EXTRA = {0x401: 0xA8, 0x451: 0xB8, 0x2116: 0xB9, 0x2013: 0x96, 0x2014: 0x97, 0xB0: 0xB0, 0xAB: 0xAB, 0xBB: 0xBB, 0x2026: 0x85};
const CP_SUBST = {0xD7: 'x', 0x2248: '~', 0x203A: '>', 0x2192: '->', 0x2715: 'x'};
function cp1251(str) {
  const out = [];
  for (const ch of str) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c >= 0x410 && c <= 0x44F) out.push(c - 0x410 + 0xC0);
    else if (CP_EXTRA[c] !== undefined) out.push(CP_EXTRA[c]);
    else if (CP_SUBST[c] !== undefined) for (const s of CP_SUBST[c]) out.push(s.charCodeAt(0));
    else out.push(0x3F);
  }
  return out;
}

/* ---------- запись групп ---------- */
function Writer() {
  const parts = [];
  const g = (code, val) => { parts.push(String(code).padStart(3, ' '), typeof val === 'number' ? fnum(val) : val); };
  const fnum = v => { const s = (Math.round(v * 1000) / 1000).toString(); return s === '-0' ? '0' : (s.indexOf('.') < 0 && s.indexOf('e') < 0 ? s + '.0' : s); };
  const int = (code, v) => { parts.push(String(code).padStart(3, ' '), String(v | 0).padStart(6, ' ')); };
  /* ^ и %% — управляющие последовательности текста AutoCAD */
  const clean = t => String(t).replace(/[\r\n]+/g, ' ').replace(/\^/g, '^ ').replace(/%%/g, '%%%%%%').trim() || ' ';
  const e = (type, layer) => { g(0, type); g(8, layer); };
  return {
    g, int,
    line(layer, x1, y1, x2, y2, z1, z2) { e('LINE', layer); g(10, x1); g(20, y1); g(30, z1 || 0); g(11, x2); g(21, y2); g(31, z2 === undefined ? (z1 || 0) : z2); },
    rect(layer, x0, y0, x1, y1, z) { this.line(layer, x0, y0, x1, y0, z); this.line(layer, x1, y0, x1, y1, z); this.line(layer, x1, y1, x0, y1, z); this.line(layer, x0, y1, x0, y0, z); },
    arc(layer, x, y, r, a0, a1) { e('ARC', layer); g(10, x); g(20, y); g(30, 0); g(40, r); g(50, a0); g(51, a1); },
    /* h: 0 лево, 1 центр, 2 право; v: 0 база, 1 низ, 2 середина, 3 верх */
    text(layer, x, y, height, str, opt) {
      opt = opt || {}; const hj = opt.h === undefined ? 1 : opt.h, vj = opt.v === undefined ? 2 : opt.v;
      e('TEXT', layer); g(10, x); g(20, y); g(30, opt.z || 0); g(40, height); g(1, clean(str));
      if (opt.rot) g(50, opt.rot); g(7, 'ПЛАН');
      if (hj || vj) { int(72, hj); g(11, x); g(21, y); g(31, opt.z || 0); int(73, vj); }
    },
    face(layer, p) { e('3DFACE', layer); for (let i = 0; i < 4; i++) { const q = p[Math.min(i, p.length - 1)]; g(10 + i, q[0]); g(20 + i, q[1]); g(30 + i, q[2]); } },
    /* коробка из шести граней: x0..x1, y0..y1 в координатах чертежа, z0..z1 высота */
    box(layer, x0, y0, x1, y1, z0, z1) {
      const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      this.face(layer, c.map(q => [q[0], q[1], z0])); this.face(layer, c.map(q => [q[0], q[1], z1]));
      for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; this.face(layer, [[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]]); }
    },
    parts
  };
}

/* размерная линия: отрезок, архитектурные засечки, выносные к точкам, подпись над линией */
function dim(w, ax, ay, bx, by, text, off) {
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy); if (len < 1) return;
  const ux = dx / len, uy = dy / len, nx = -uy, ny = ux, t = 35;
  w.line('РАЗМЕРЫ', ax, ay, bx, by);
  [[ax, ay], [bx, by]].forEach(p => w.line('РАЗМЕРЫ', p[0] - (ux + nx) * t * .7, p[1] - (uy + ny) * t * .7, p[0] + (ux + nx) * t * .7, p[1] + (uy + ny) * t * .7));
  /* подпись всегда читается слева направо или снизу вверх и стоит над линией */
  let rot = Math.atan2(dy, dx) * 180 / Math.PI; if (rot > 90.01) rot -= 180; else if (rot <= -89.99) rot += 180;
  const o = off === undefined ? 45 : off, rr = rot * Math.PI / 180;
  w.text('РАЗМЕРЫ', (ax + bx) / 2 - Math.sin(rr) * o, (ay + by) / 2 + Math.cos(rr) * o, 55, text, {rot: Math.abs(rot) < .01 ? 0 : rot, v: 1});
}
const mmText = (vals, prefix) => (prefix || '') + [...new Set(vals.map(v => Math.round(v * MM * 10) / 10))].join('–');

/* ================= содержимое ================= */
function plan(w) {
  /* стены и дверь */
  w.rect('СТЕНЫ', px(0), py(0), px(L), py(W));
  const hx = px(L), hy = py(D.hz), r = D.w * MM;
  w.line('ДВЕРЬ', hx, hy, hx - r, hy); w.arc('ДВЕРЬ', hx, hy, r, 90, 180);
  w.line('ДВЕРЬ', hx, hy, hx, py(D.z0));
  w.text('ПОДПИСИ', hx - r * .5, hy + r * .35, 60, 'Дверь ' + D.w * MM + '×' + D.h * MM);

  /* стелаж, ячейки, кондиционеры над ним */
  w.rect('СТЕЛАЖ', px(S.x0), py(S.z0), px(S.x1), py(S.zF));
  w.line('СТЕЛАЖ', px(S.x0 + S.cellW * S.split), py(S.z0), px(S.x0 + S.cellW * S.split), py(S.zF));
  w.text('ПОДПИСИ', px(S.x0 + S.len / 2), py(S.zF) + 110, 70, 'Стелаж colocation, h ' + S.h * MM);
  ac.forEach((u, k) => { w.rect('КОНДИЦИОНЕРЫ', px(u.x0), py(acZ0), px(u.x1), py(acZ0 + acDz)); const cx = px((u.x0 + u.x1) / 2), cy = py(acZ0 + acDz / 2); w.text('КОНДИЦИОНЕРЫ', cx, cy + 50, 55, 'Конд. ' + (k + 1)); w.text('КОНДИЦИОНЕРЫ', cx, cy - 50, 45, 'низ на ' + Math.round(u.y0 * MM)); });

  /* лоток вдоль стены за стойками и левой стены */
  const tY = py(W - TRAY.w / 2), tX = px(TRAY.w / 2);
  w.line('ЛОТОК', tX, py(0), tX, tY); w.line('ЛОТОК', tX, tY, px(L), tY);
  w.text('ЛОТОК', px(L) - 900, tY + 60, 50, 'Лоток');

  /* сейф */
  w.rect('СЕЙФ', px(SF.x0), py(.5), px(SF.x1), py(.5 + SF.d));
  w.text('ПОДПИСИ', px((SF.x0 + SF.x1) / 2), py(.5 + SF.d / 2), 50, 'Сейф');

  /* стойки и объекты: контур, фронт, подпись */
  st.items.forEach(it => {
    const f = M.fp(it), lay = it.kind === 'rack' ? 'СТОЙКИ' : 'ОБЪЕКТЫ', x0 = px(f.x0), x1 = px(f.x1), y0 = py(f.z1), y1 = py(f.z0);
    w.rect(lay, x0, y0, x1, y1);
    if (it.kind === 'rack') {
      const fr = {0: [x0, y1, x1, y1], 180: [x0, y0, x1, y0], 90: [x1, y0, x1, y1], 270: [x0, y0, x0, y1]}[it.rot], k = 25;
      const nx = it.rot === 0 ? [0, -k] : it.rot === 180 ? [0, k] : it.rot === 90 ? [-k, 0] : [k, 0];
      w.line(lay, fr[0] + nx[0], fr[1] + nx[1], fr[2] + nx[0], fr[3] + nx[1]);
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, vert = (x1 - x0) < 450;
    w.text('ПОДПИСИ', cx, cy + (vert ? 0 : 50), 60, it.name, {rot: vert ? 90 : 0});
    w.text('ПОДПИСИ', cx + (vert ? 80 : 0), cy - (vert ? 0 : 60), 40, Math.round(it.w * MM) + '×' + Math.round(it.d * MM) + ', h ' + Math.round(it.h * MM), {rot: vert ? 90 : 0});
  });

  /* размеры с плана */
  I.floorDims().forEach(d => dim(w, px(d.a[0]), py(d.a[1]), px(d.b[0]), py(d.b[1]), mmText(d.vals, d.prefix)));
}

/* 3D: те же объекты коробками, чтобы чертёж можно было повернуть в CAD */
function solids(w) {
  st.items.forEach(it => { const f = M.fp(it); w.box('3D', px(f.x0), py(f.z1), px(f.x1), py(f.z0), 0, it.h * MM); });
  w.box('3D', px(S.x0), py(S.zF), px(S.x1), py(S.z0), 0, S.h * MM);
  ac.forEach(u => w.box('3D', px(u.x0), py(acZ0 + acDz), px(u.x1), py(acZ0), u.y0 * MM, u.y1 * MM));
  w.box('3D', px(SF.x0), py(.5 + SF.d), px(SF.x1), py(.5), 0, SF.h * MM);
  const c = [[0, 0], [L, 0], [L, W], [0, W]];
  for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; w.face('3D', [[px(a[0]), py(a[1]), 0], [px(b[0]), py(b[1]), 0], [px(b[0]), py(b[1]), H * MM], [px(a[0]), py(a[1]), H * MM]]); }
}

/* ================= сборка файла ================= */
function build() {
  const w = Writer();
  plan(w); solids(w);
  const ents = w.parts.slice(); w.parts.length = 0;
  /* границы для $EXTMIN/$EXTMAX */
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < ents.length; i += 2) { const c = +ents[i]; if (c >= 10 && c <= 13) { const v = +ents[i + 1]; x0 = Math.min(x0, v); x1 = Math.max(x1, v); } else if (c >= 20 && c <= 23) { const v = +ents[i + 1]; y0 = Math.min(y0, v); y1 = Math.max(y1, v); } }
  const g = w.g, int = w.int;
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$DWGCODEPAGE'); g(3, 'ANSI_1251');
  g(9, '$INSBASE'); g(10, 0); g(20, 0); g(30, 0);
  g(9, '$EXTMIN'); g(10, x0); g(20, y0); g(30, 0);
  g(9, '$EXTMAX'); g(10, x1); g(20, y1); g(30, H * MM);
  g(9, '$LIMMIN'); g(10, x0); g(20, y0);
  g(9, '$LIMMAX'); g(10, x1); g(20, y1);
  g(9, '$LTSCALE'); g(40, 20);
  g(9, '$TEXTSTYLE'); g(7, 'ПЛАН');
  g(9, '$CLAYER'); g(8, '0');
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); int(70, 2);
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); int(70, 0); g(3, 'Solid line'); int(72, 65); int(73, 0); g(40, 0);
  g(0, 'LTYPE'); g(2, 'DASHED'); int(70, 0); g(3, '__ __ __ __'); int(72, 65); int(73, 2); g(40, 9.525); g(49, 6.35); g(49, -3.175);
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); int(70, LAYERS.length + 1);
  g(0, 'LAYER'); g(2, '0'); int(70, 0); int(62, 7); g(6, 'CONTINUOUS');
  LAYERS.forEach(l => { g(0, 'LAYER'); g(2, l[0]); int(70, 0); int(62, l[1]); g(6, l[2]); });
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'STYLE'); int(70, 1);
  g(0, 'STYLE'); g(2, 'ПЛАН'); int(70, 0); g(40, 0); g(41, 1); g(50, 0); int(71, 0); g(42, 60); g(3, 'arial.ttf'); g(4, '');
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'BLOCKS'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  const head = w.parts.slice();
  const tail = ['  0', 'ENDSEC', '  0', 'EOF'];
  const lines = head.concat(ents, tail);
  const bytes = []; lines.forEach(s => { cp1251(s).forEach(b => bytes.push(b)); bytes.push(13, 10); });
  return new Uint8Array(bytes);
}

/* ================= ZIP без сжатия (метод «stored») ================= */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zip(name, data) {
  const nm = new TextEncoder().encode(name), crc = crc32(data), d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const out = new Uint8Array(30 + nm.length + data.length + 46 + nm.length + 22), v = new DataView(out.buffer);
  let o = 0;
  const u32 = x => { v.setUint32(o, x, true); o += 4; }, u16 = x => { v.setUint16(o, x, true); o += 2; };
  u32(0x04034B50); u16(20); u16(0x0800); u16(0); u16(time); u16(date); u32(crc); u32(data.length); u32(data.length); u16(nm.length); u16(0);
  out.set(nm, o); o += nm.length; out.set(data, o); o += data.length;
  const cd = o;
  u32(0x02014B50); u16(20); u16(20); u16(0x0800); u16(0); u16(time); u16(date); u32(crc); u32(data.length); u32(data.length); u16(nm.length); u16(0); u16(0); u16(0); u16(0); u32(0); u32(0);
  out.set(nm, o); o += nm.length;
  const cdLen = o - cd;
  u32(0x06054B50); u16(0); u16(0); u16(1); u16(1); u32(cdLen); u32(cd); u16(0);
  return out;
}

SR.dxf = {build, zip, cp1251};
})();
