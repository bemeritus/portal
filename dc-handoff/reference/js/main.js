/* Запуск и главный цикл. */
(function () {
'use strict';
const SR = window.SR; if (!SR.three) return;
const T = SR.three, I = SR.items, {renderer, scene, host, cv} = T;

function resize() {
  const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
  renderer.setSize(w, h, false); cv.style.width = w + 'px'; cv.style.height = h + 'px'; SR.cam.resize(w, h);
}
SR.resize = resize;
window.addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe(host);

/* снимок сцены в двойном разрешении; подписи масштабируются под размер кадра */
SR.shot = function () {
  return new Promise(res => {
    const pr = renderer.getPixelRatio(), cam = SR.cam.active;
    try {
      renderer.setPixelRatio(Math.max(2, pr)); renderer.setSize(SR.cam.w, SR.cam.h, false);
      SR.labels.update(cam, SR.cam.w, SR.cam.h); renderer.render(scene, cam);
      cv.toBlob(b => res(b), 'image/png');
    } catch (e) { res(null); }
    renderer.setPixelRatio(pr); renderer.setSize(SR.cam.w, SR.cam.h, false);
  });
};

SR.io.loadUI();
SR.io.loadInitial();          /* вызывает событие layout: сцена строится в ui.js */
T.setShadows(SR.ui.shadows);
SR.uiApi.init();
resize();
SR.io.initCloud();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { SR.labels.redrawAll(); });

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  SR.tools.tick();
  if (SR.dirty) { SR.dirty = false; I.rebuildDims(); if (!SR.tools.dragging()) I.drawLive(null); I.updateTints(); SR.uiApi.syncSel(); }
  I.tick(dt, now); T.tickRoomDoor(dt);
  SR.cam.update(now, dt);
  I.updateHi();
  SR.labels.update(SR.cam.active, SR.cam.w, SR.cam.h);
  renderer.render(scene, SR.cam.active);
}
requestAnimationFrame(frame);
})();
