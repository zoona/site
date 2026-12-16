/* 전시실 안. body의 data-room이 그림 이름(art.js ROOMS의 key), data-mode가 처음 그림 주제다. */
(function () {
  "use strict";
  var A = window.DArt, Q = new URLSearchParams(location.search);
  var theme = document.documentElement.getAttribute("data-theme");
  var reduced = matchMedia("(prefers-reduced-motion: reduce)").matches || Q.get("motion") === "0";
  var KEY = document.body.dataset.room, BASE = document.body.dataset.mode || undefined; // 그림 주제는 전시실마다 하나로 고정
  var ri = 0;
  for (var k = 0; k < A.ROOMS.length; k++) if (A.ROOMS[k].key === KEY) ri = k;
  var pal = A.palette(theme, ri), room = A.ROOMS[ri];
  var root = document.documentElement.style;
  root.setProperty("--bg", pal.bg); root.setProperty("--plate", pal.plate);

  var c = document.getElementById("art"), ctx = c.getContext("2d");
  var st = { mode: BASE }, ptr = { x: .5, y: .5, on: false };
  var L = {}, enter = window.__enter || null;
  var tOff = enter ? enter.t : 0, t0 = performance.now();
  // 첫 화면에서 들어오면 그림이 이미 제자리 크기로 와 있다(home.js goal). 여기서는 더 움직이지 않고 글 목록만 올린다.
  var anim = null;

  function layout() {
    var vw = document.documentElement.clientWidth, vh = innerHeight, mob = vw < 760;
    L.vw = vw; L.vh = vh; L.mob = mob;
    L.dpr = Math.min(devicePixelRatio || 1, mob ? 1.6 : 2);
    var m = Math.max(20, Math.min(46, vw * 0.032));
    L.hero = [m, mob ? 62 : 80, vw - m * 2, Math.round(mob ? Math.min(vh * 0.32, vw * 0.78) : Math.min(vh * 0.40, (vw - m * 2) * 0.32))];
    L.rad = mob ? 8 : 12;
    L.title = mob ? Math.min(96, vw * 0.26) : Math.max(96, Math.min(200, vw * 0.13));
    c.width = Math.round(vw * L.dpr); c.height = Math.round(vh * L.dpr);
    c.style.width = vw + "px"; c.style.height = vh + "px";
    root.setProperty("--hero-b", (L.hero[1] + L.hero[3]) + "px");
    root.setProperty("--title", L.title + "px");
  }
  function ease(k) { return k < .5 ? 16 * k * k * k * k * k : 1 - Math.pow(-2 * k + 2, 5) / 2; }

  function frame(now) {
    var t = tOff + Math.max(0, (now - t0) / 1000), e = 1; // 첫 장면의 now가 t0보다 이를 수 있다
    if (anim) { e = ease(Math.min(1, (now - anim.s) / anim.d)); }
    var h = L.hero, r = [h[0] * e, h[1] * e, L.vw + (h[2] - L.vw) * e, L.vh + (h[3] - L.vh) * e], rad = L.rad * e;
    c.style.clipPath = "inset(" + r[1] + "px " + (L.vw - r[0] - r[2]) + "px " + (L.vh - r[1] - r[3]) + "px " + r[0] + "px round " + rad + "px)";
    var d = L.dpr;
    room.draw(ctx, c.width, c.height, { x: r[0] * d, y: r[1] * d, w: r[2] * d, h: r[3] * d }, t, ptr, pal, st, d);
    if (anim && e >= 1) anim = null;
    if (!reduced) requestAnimationFrame(frame);
  }
  function still() { // 움직임 줄임: 바뀔 때만 한 번 그린다
    st.mix = 1; st.shown = st.mode; st.prev = st.mode;
    for (var k = 0; k < 30; k++) frame(t0 + 12000);
  }

  // 포인터
  addEventListener("pointermove", function (e) {
    var h = L.hero, x = e.clientX, y = e.clientY + scrollY;
    ptr.on = !anim && x >= h[0] && x <= h[0] + h[2] && y >= h[1] && y <= h[1] + h[3];
    if (ptr.on) { ptr.x = (x - h[0]) / h[2]; ptr.y = (y - h[1]) / h[3]; }
    if (reduced && ptr.on) still();
  });
  // 첫 화면으로 돌아갈 때 그림 시각을 남겨 첫 화면이 같은 장면에서 판을 제자리로 줄이게 한다(home.js playLeave).
  // 그림이 화면 맨 위에 있을 때만 남긴다. 스크롤해서 그림이 위로 밀려났으면 자리가 맞지 않으므로 그냥 바뀐다.
  function markLeave() {
    if (scrollY > 8) return;
    try { sessionStorage.setItem("d-leave", JSON.stringify({ t: tOff + Math.max(0, (performance.now() - t0) / 1000), key: KEY, at: Date.now() })); } catch (e) {}
  }
  document.querySelectorAll('.top a[href^="/#"]').forEach(function (a) { a.addEventListener("click", markLeave); });
  addEventListener("keydown", function (e) { if (e.key === "Escape") { markLeave(); location.href = "/" + (window.__keepQuery || "") + "#" + KEY; } });

  layout();
  addEventListener("resize", function () { layout(); if (reduced) still(); });
  var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  if (enter) frame(performance.now()); // 첫 장면을 바로 그려 페이지가 바뀌는 순간 빈 화면이 없게
  Promise.race([ready, new Promise(function (r) { setTimeout(r, enter ? 300 : 1200); })]).then(function () {
    if (reduced) { still(); document.documentElement.classList.add("go"); return; }
    if (anim) anim.s = performance.now();
    requestAnimationFrame(frame);
    setTimeout(function () { document.documentElement.classList.add("go"); }, enter ? 60 : 0);
  });
})();
