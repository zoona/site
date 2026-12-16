/* 첫 화면. 전시실 목록은 build_site.py가 페이지의 #rooms-data에 넣는다. */
(function () {
  "use strict";
  var A = window.DArt, Q = new URLSearchParams(location.search);
  var theme = document.documentElement.getAttribute("data-theme");
  var reduced = matchMedia("(prefers-reduced-motion: reduce)").matches || Q.get("motion") === "0";
  var KEEP = window.__keepQuery || "";

  // 전시실: { key, en, ko, desc, fig, meta(글이 있을 때), href(들어갈 주소가 있을 때), sub(준비 중일 때) }
  var ROOMS = JSON.parse(document.getElementById("rooms-data").textContent);
  var N = ROOMS.length;
  var ART = ROOMS.map(function (r) { for (var k = 0; k < A.ROOMS.length; k++) if (A.ROOMS[k].key === r.key) return k; return 0; });
  var PAL = ROOMS.map(function (_, i) { return A.palette(theme, ART[i]); });

  // 방문 통계(stats.js)에 알린다. stats.js가 없거나 꺼져 있어도 아무 일도 일어나지 않는다.
  // name이 null이면 WebGL 준비 실패: 곧 ?gl=0으로 다시 열므로 다음 페이지가 보내도록 이 탭에 남긴다.
  function stat(name, d) {
    try {
      if (name) dispatchEvent(new CustomEvent("zoona:" + name, { detail: d }));
      else sessionStorage.setItem("zs-webgl", String(d && d.message || d).slice(0, 200));
    } catch (e) {}
  }

  /* ---------- WebGL 준비 ---------- */
  var glc = document.getElementById("gl"), gl = null;
  if (Q.get("gl") !== "0") {
    try { gl = glc.getContext("webgl", { premultipliedAlpha: true, antialias: true, alpha: true }); } catch (e) { gl = null; }
  }
  var MODE = gl && !reduced ? "gl" : "dom";
  if (MODE !== "gl") glc.style.display = "none";

  /* ---------- 배치 ---------- */
  var L = {};
  function layout() {
    var vw = innerWidth, vh = innerHeight, mob = vw < 700;
    L.vw = vw; L.vh = vh; L.mob = mob;
    L.dpr = Math.min(devicePixelRatio || 1, mob ? 1.6 : 2);
    if (mob) {
      L.W = Math.round(vw * 0.8); L.H = Math.round(Math.min(L.W * 1.36, vh * 0.56));
      L.left = Math.round(vw * 0.08); L.top = Math.round(Math.max(72, vh * 0.11)); L.gap = Math.round(vw * 0.05);
      L.rad = 8; L.title = Math.min(76, vw * 0.19);
      L.cw = 118; L.ch = 84;
    } else {
      L.W = Math.round(Math.min(vw * 0.62, vh * 0.58 * 1.62)); L.H = Math.round(L.W / 1.62);
      L.left = Math.round(Math.max(vw * 0.09, (vw - L.W) / 2 - vw * 0.05)); L.top = Math.round(Math.max(84, vh * 0.12)); L.gap = Math.round(vw * 0.075);
      L.rad = 12; L.title = Math.max(64, Math.min(L.H * 0.34, vw * 0.115));
      L.cw = Math.round(Math.max(170, L.W * 0.22)); L.ch = Math.round(L.cw * 0.68);
    }
    L.S = L.W + L.gap;
  }

  /* ---------- 그림 판 ---------- */
  var plates = [], dom = document.getElementById("dom"), cardsBox = document.getElementById("cards");
  ROOMS.forEach(function (r, i) {
    var c = document.createElement("canvas"), m = document.createElement("canvas");
    var p = { i: i, c: c, ctx: c.getContext("2d"), mc: m, mctx: m.getContext("2d"), st: {}, ptr: { x: .5, y: .5, on: false }, tex: null, el: null };
    if (MODE === "dom") { p.el = document.createElement("div"); p.el.className = "plate"; p.el.appendChild(c); dom.appendChild(p.el); }
    p.card = document.createElement("div"); p.card.className = "card"; p.card.appendChild(m); cardsBox.appendChild(p.card);
    plates.push(p);
  });
  function sizeCanvases() {
    plates.forEach(function (p) {
      p.c.width = Math.round(L.W * L.dpr); p.c.height = Math.round(L.H * L.dpr);
      p.mc.width = Math.round(L.cw * L.dpr); p.mc.height = Math.round(L.ch * L.dpr);
      p.card.style.width = L.cw + "px"; p.card.style.height = L.ch + "px";
      if (p.el) { p.el.style.width = L.W + "px"; p.el.style.height = L.H + "px"; p.el.style.borderRadius = L.rad + "px"; }
    });
  }
  function paint(p, t) {
    var W = p.c.width, H = p.c.height;
    A.ROOMS[ART[p.i]].draw(p.ctx, W, H, { x: 0, y: 0, w: W, h: H }, t, p.ptr, PAL[p.i], p.st, L.dpr);
  }
  function paintMini(p, t) { A.ROOMS[ART[p.i]].mini(p.mctx, p.mc.width, p.mc.height, t, PAL[p.i], p.st, L.dpr); }

  /* ---------- WebGL ---------- */
  var prog, loc = {}, ibuf, icount;
  function initGL() {
    var vs = [
      "attribute vec2 a; uniform vec4 r; uniform vec2 res; uniform float vel; varying vec2 v;",
      "void main(){ v=a; vec2 p=r.xy+a*r.zw;",
      " float b=vel;",
      " p.x += sin(a.y*3.14159)*b*r.z*0.075;",
      " p.y += (a.y-0.5)*sin(a.x*3.14159)*abs(b)*r.w*0.09;",
      " vec2 c=r.xy+r.zw*0.5; p=c+(p-c)*(1.0-abs(b)*0.05);",
      " vec2 q=p/res*2.0-1.0; gl_Position=vec4(q.x,-q.y,0.0,1.0); }"
    ].join("\n");
    var fs = [
      "#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\nvarying vec2 v; uniform sampler2D tex; uniform vec4 r; uniform vec2 tsz;",
      "uniform float rad, vel, alpha, zoom, par, time, fx;",
      "void main(){",
      " vec2 px=(v-0.5)*r.zw; vec2 hb=r.zw*0.5; vec2 q=abs(px)-hb+rad;",
      " float d=length(max(q,0.0))+min(max(q.x,q.y),0.0)-rad; float m=clamp(0.5-d,0.0,1.0);",
      " float ra=r.z/r.w, ta=tsz.x/tsz.y; vec2 uv=v-0.5; if(ra>ta) uv.y*=ta/ra; else uv.x*=ra/ta;",
      " uv=uv/zoom+0.5; uv.x+=par;",
      " float s=vel*0.0035;",
      " vec3 col=vec3(texture2D(tex,uv+vec2(s,0.0)).r, texture2D(tex,uv).g, texture2D(tex,uv-vec2(s,0.0)).b);",
      " float g=fract(sin(dot(gl_FragCoord.xy+vec2(time*61.0,time*17.0),vec2(12.9898,78.233)))*43758.5453);",
      " col += (g-0.5)*0.022*fx;",
      " float e=1.0-smoothstep(0.35,0.9,length((v-0.5)*vec2(1.0,1.2))); col*=1.0-0.035*fx*(1.0-e);",
      " gl_FragColor=vec4(col*m*alpha, m*alpha); }"
    ].join("\n");
    function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
    prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link");
    gl.useProgram(prog);
    ["r", "res", "vel", "tex", "tsz", "rad", "alpha", "zoom", "par", "time", "fx"].forEach(function (k) { loc[k] = gl.getUniformLocation(prog, k); });
    var GX = 40, GY = 24, verts = [], idx = [];
    for (var y = 0; y <= GY; y++) for (var x = 0; x <= GX; x++) verts.push(x / GX, y / GY);
    for (y = 0; y < GY; y++) for (x = 0; x < GX; x++) { var a = y * (GX + 1) + x, b = a + 1, c = a + GX + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    var vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    var al = gl.getAttribLocation(prog, "a"); gl.enableVertexAttribArray(al); gl.vertexAttribPointer(al, 2, gl.FLOAT, false, 0, 0);
    ibuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW); icount = idx.length;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    plates.forEach(function (p) {
      p.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, p.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    });
    gl.uniform1i(loc.tex, 0);
  }
  if (MODE === "gl") { try { initGL(); } catch (e) { console.warn(e); stat(null, e); document.documentElement.setAttribute("data-stats-skip", ""); MODE = "dom"; glc.style.display = "none"; location.replace(location.pathname + "?gl=0" + (Q.get("theme") ? "&theme=" + Q.get("theme") : "") + location.hash); } }
  document.documentElement.setAttribute("data-gl", MODE === "gl" ? "1" : "0");
  glc.addEventListener("webglcontextlost", function () { stat("webgl-error", { message: "webglcontextlost" }); });
  function sizeGL() { if (MODE !== "gl") return; glc.width = Math.round(L.vw * L.dpr); glc.height = Math.round(L.vh * L.dpr); gl.viewport(0, 0, glc.width, glc.height); }

  /* ---------- 상태 ---------- */
  var KEYS = ROOMS.map(function (r) { return r.key; });
  var start = Math.max(0, KEYS.indexOf(location.hash.slice(1)));
  var S = { cur: start, target: start, vel: 0, bend: 0, ci: -1, enter: null, inRoom: -1, mouse: { x: -1, y: -1, on: false } };
  var t0 = performance.now(), lastT = t0;

  function plateRect(i) {
    var x = L.left + (i - S.cur) * L.S;
    return [x, L.top, L.W, L.H];
  }
  function ease(k) { return k < .5 ? 16 * k * k * k * k * k : 1 - Math.pow(-2 * k + 2, 5) / 2; }

  /* ---------- 글자 ---------- */
  var $t = document.getElementById("title"), cap = document.querySelector(".cap"), meta = document.querySelector(".cap .meta");
  var $num = document.getElementById("num"), $ko = document.getElementById("ko"), $desc = document.getElementById("desc"), $fig = document.getElementById("fig");
  var $cnum = document.getElementById("cnum"), $cbar = document.getElementById("cbar"), $enterTxt = document.getElementById("enterTxt");
  var swapTimer = null;
  function setTitle(txt, instant) {
    $t.innerHTML = ""; $t.setAttribute("aria-label", txt);
    txt.split("").forEach(function (ch, k) {
      var s = document.createElement("span"); s.className = "ch"; s.setAttribute("aria-hidden", "true");
      s.textContent = ch === " " ? " " : ch; s.style.transitionDelay = (k * 0.045) + "s"; $t.appendChild(s);
    });
    if (!instant) { $t.classList.add("out"); void $t.offsetWidth; requestAnimationFrame(function () { $t.classList.remove("out"); }); }
  }
  function showRoom(i, instant) {
    var r = ROOMS[i], num = (i + 1 < 10 ? "0" : "") + (i + 1);
    clearTimeout(swapTimer);
    function apply() {
      setTitle(r.en, instant);
      $num.textContent = num; $ko.textContent = r.ko + (r.meta ? ", " + r.meta : ", 준비 중");
      $desc.textContent = r.desc; $fig.textContent = r.fig;
      meta.classList.remove("out");
    }
    $cnum.textContent = num;
    if (!instant && ROOMS[i].key === "cinema") plates[i].st.revealAt = (performance.now() - t0) / 1000;
    if (instant) apply();
    else { $t.classList.add("out"); meta.classList.add("out"); swapTimer = setTimeout(apply, reduced ? 0 : 260); }
    dots.forEach(function (d, k) { d.setAttribute("aria-current", k === i ? "true" : "false"); });
    document.getElementById("enter").setAttribute("aria-label", r.en + " 전시실 들어가기");
    if (history.replaceState) history.replaceState(null, "", location.pathname + location.search + "#" + KEYS[i]);
    document.documentElement.setAttribute("data-room", KEYS[i]);
    stat("room", { key: KEYS[i] });
  }
  var nav = document.querySelector(".dots"), dots = [];
  ROOMS.forEach(function (r, i) {
    var b = document.createElement("button"); b.type = "button"; b.innerHTML = "<i></i>";
    b.setAttribute("aria-label", (i + 1) + ". " + r.en + " (" + r.ko + ")");
    b.addEventListener("click", function () { go(i); });
    nav.appendChild(b); dots.push(b);
  });
  var aboutList = document.getElementById("aboutList");
  ROOMS.forEach(function (r, i) {
    var li = document.createElement("li"), b = document.createElement("button"); b.type = "button";
    b.innerHTML = "<span>0" + (i + 1) + "</span>" + r.en;
    b.addEventListener("click", function () { closeAbout(); go(i); });
    li.appendChild(b); aboutList.appendChild(li);
  });

  function placeCaption() {
    var x = L.mob ? L.left : L.left - Math.round(L.vw * 0.022);
    $t.style.fontSize = L.title + "px";
    cap.style.transform = "translate(" + x + "px," + Math.round(L.top + L.H - L.title * 0.6) + "px)";
    cap.style.width = (L.mob ? L.W : L.W + (L.left - x)) + "px";
  }

  /* ---------- 이동 ---------- */
  function clampT(v, rub) { return rub ? Math.max(-0.3, Math.min(N - 0.7, v)) : Math.max(0, Math.min(N - 1, v)); }
  function go(i) { if (S.enter || S.inRoom >= 0) return; S.target = clampT(Math.round(i)); if (reduced) S.cur = S.target; kick(); }
  function step(d) { go(Math.round(S.target) + d); }

  // 휠, 트랙패드
  var wheelBase = null, wheelTimer = null;
  addEventListener("wheel", function (e) {
    if (S.enter || S.inRoom >= 0 || aboutOpen) return;
    e.preventDefault();
    var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (e.deltaMode === 1) d *= 33;
    if (wheelBase === null) wheelBase = Math.round(S.target);
    if (reduced) { if (Math.abs(d) > 8) { step(d > 0 ? 1 : -1); wheelBase = null; } return; }
    S.target = clampT(S.target + d / (L.S * 0.6), true);
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(function () {
      var diff = S.target - wheelBase, to = wheelBase;
      if (Math.abs(diff) > 0.12) to = wheelBase + Math.sign(diff) * Math.max(1, Math.round(Math.abs(diff)));
      S.target = clampT(to); wheelBase = null; kick();
    }, 150);
    kick();
  }, { passive: false });

  // 끌기, 스와이프
  var stage = document.getElementById("stage"), drag = null;
  stage.addEventListener("pointerdown", function (e) {
    if (S.enter || S.inRoom >= 0) return;
    drag = { x: e.clientX, y: e.clientY, t0: S.target, base: Math.round(S.target), moved: 0, hist: [[e.clientX, performance.now()]] };
    stage.setPointerCapture(e.pointerId); stage.classList.add("dragging");
  });
  stage.addEventListener("pointermove", function (e) {
    S.mouse.x = e.clientX; S.mouse.y = e.clientY; S.mouse.on = e.pointerType === "mouse";
    if (!drag) return;
    var dx = e.clientX - drag.x; drag.moved = Math.max(drag.moved, Math.abs(dx), Math.abs(e.clientY - drag.y));
    drag.hist.push([e.clientX, performance.now()]); if (drag.hist.length > 6) drag.hist.shift();
    if (!reduced) S.target = clampT(drag.t0 - dx / L.S * 1.1, true);
    kick();
  });
  function endDrag(e) {
    if (!drag) return;
    stage.classList.remove("dragging");
    var h = drag.hist, a = h[0], b = h[h.length - 1], v = (b[0] - a[0]) / Math.max(1, b[1] - a[1]); // px/ms
    var dx = e.clientX - drag.x;
    if (drag.moved < 6) { // 눌렀다 뗀 것
      var hit = -1;
      for (var i = 0; i < N; i++) { var r = plateRect(i); if (e.clientX >= r[0] && e.clientX <= r[0] + r[2] && e.clientY >= r[1] && e.clientY <= r[1] + r[3]) hit = i; }
      if (hit === Math.round(S.cur)) enter(hit); else if (hit >= 0) go(hit);
    } else {
      var proj = drag.t0 - (dx / L.S) * 1.1 - v * 0.35, diff = proj - drag.base, to = drag.base;
      if (Math.abs(diff) > 0.14 || Math.abs(v) > 0.35) to = drag.base + Math.sign(diff || -v) * Math.max(1, Math.round(Math.abs(diff)));
      S.target = clampT(to);
      if (reduced) S.cur = S.target;
    }
    drag = null; kick();
  }
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);
  stage.addEventListener("pointerleave", function () { S.mouse.on = false; });

  // 키보드
  addEventListener("keydown", function (e) {
    if (aboutOpen) { if (e.key === "Escape") closeAbout(); return; }
    if (S.inRoom >= 0) { if (e.key === "Escape" || e.key === "Backspace") leave(); return; }
    if (S.enter) return;
    var k = e.key;
    if (k === "ArrowRight" || k === "PageDown" || k === "ArrowDown") { e.preventDefault(); step(1); }
    else if (k === "ArrowLeft" || k === "PageUp" || k === "ArrowUp") { e.preventDefault(); step(-1); }
    else if (k === "Home") { e.preventDefault(); go(0); }
    else if (k === "End") { e.preventDefault(); go(N - 1); }
    else if (k === "Enter" && (document.activeElement === document.body || !document.activeElement)) { e.preventDefault(); enter(Math.round(S.target)); }
  });
  document.getElementById("enter").addEventListener("click", function () { enter(Math.round(S.target)); });

  /* ---------- 들어가기, 나오기 ---------- */
  var soon = document.getElementById("soon");
  function enter(i) {
    if (S.enter || S.inRoom >= 0) return;
    stat("enter", { key: KEYS[i] });
    S.target = i;
    if (reduced || MODE === "dom" && reduced) { arrive(i); return; }
    S.cur = S.target = i; // 정렬된 상태에서 시작
    document.body.classList.add("entering");
    S.enter = { i: i, t: performance.now(), dur: MODE === "gl" ? 950 : 800, dir: 1 };
    kick();
  }
  var lastEntered = -1, stuckTimer = 0;
  function arrive(i) {
    if (ROOMS[i].href) {
      lastEntered = i;
      try { sessionStorage.setItem("d-enter", JSON.stringify({ t: (performance.now() - t0) / 1000, at: Date.now() })); } catch (e) {}
      location.href = ROOMS[i].href + KEEP;
      // 이동이 취소되거나(뒤로 가기를 빨리 누름 등) 이 페이지가 그대로 남으면 들어가기 상태를 풀어 다시 조작되게 한다.
      stuckTimer = setTimeout(resetEnter, 4000); return;
    }
    S.inRoom = i;
    document.getElementById("soonT").textContent = ROOMS[i].en;
    document.getElementById("soonSub").textContent = ROOMS[i].sub;
    soon.classList.add("on"); void soon.offsetWidth; soon.classList.add("show");
    document.body.classList.add("entering");
    document.getElementById("back").focus({ preventScroll: true });
  }
  function leave() {
    var i = S.inRoom; if (i < 0) return;
    soon.classList.remove("show");
    setTimeout(function () {
      soon.classList.remove("on"); S.inRoom = -1;
      if (reduced) { S.enter = null; document.body.classList.remove("entering"); document.getElementById("enter").focus({ preventScroll: true }); return; }
      S.enter = { i: i, t: performance.now(), dur: 1050, dir: -1 }; kick();
    }, reduced ? 0 : 380);
  }
  document.getElementById("back").addEventListener("click", leave);

  var aboutOpen = false, aboutEl = document.getElementById("about");
  document.querySelector(".about").addEventListener("click", function () { aboutOpen = true; aboutEl.classList.add("on"); document.getElementById("aboutClose").focus(); });
  function closeAbout() { aboutOpen = false; aboutEl.classList.remove("on"); document.querySelector(".about").focus({ preventScroll: true }); }
  document.getElementById("aboutClose").addEventListener("click", closeAbout);

  /* ---------- 그리기 ---------- */
  var running = false;
  function kick() { if (!running) { running = true; lastT = performance.now(); requestAnimationFrame(frame); } }
  function setColors() {
    var c = Math.max(0, Math.min(N - 1, S.cur)), a = Math.floor(c), b = Math.min(N - 1, a + 1), k = c - a;
    var bg = A.mixHex(PAL[a].bg, PAL[b].bg, k), ink = A.mixHex(PAL[a].ink, PAL[b].ink, k);
    var root = document.documentElement.style;
    root.setProperty("--bg", bg); root.setProperty("--ink", ink);
    $cbar.style.width = (c / (N - 1) * 100) + "%";
  }
  function frame(now) {
    var dt = Math.max(0, Math.min(0.05, (now - lastT) / 1000)); lastT = now;
    // 화면 갱신 시각(now)은 이 스크립트가 시작한 t0보다 조금 이를 수 있다. 음수 시간이면 그림 쪽에서 없는 칸을 읽어 멈추므로 0에서 자른다.
    var t = Math.max(0, (now - t0) / 1000);
    var prev = S.cur;
    if (!S.enter) S.cur += (S.target - S.cur) * (1 - Math.exp(-dt * 6.2));
    if (Math.abs(S.target - S.cur) < 0.0005) S.cur = S.target;
    var v = dt > 0 ? (S.cur - prev) / dt : 0;
    S.vel += (v - S.vel) * 0.25;
    S.bend = Math.max(-1, Math.min(1, S.vel * 0.3));
    var ci = Math.max(0, Math.min(N - 1, Math.round(S.cur)));
    if (ci !== S.ci) { var first = S.ci < 0; S.ci = ci; showRoom(ci, first); }
    setColors();

    // 들어가기 진행
    var E = S.inRoom >= 0 ? { i: S.inRoom, e: 1, done: false } : null;
    if (S.enter) {
      var k = Math.min(1, (now - S.enter.t) / S.enter.dur);
      var e = ease(k); if (S.enter.dir < 0) e = 1 - e;
      E = { i: S.enter.i, e: e, done: k >= 1 };
    }

    // 포인터 → 판 안 좌표
    plates.forEach(function (p) {
      var r = plateRect(p.i), m = S.mouse;
      p.ptr.on = m.on && !drag && !E && m.x >= r[0] && m.x <= r[0] + r[2] && m.y >= r[1] && m.y <= r[1] + r[3];
      if (p.ptr.on) { p.ptr.x = (m.x - r[0]) / r[2]; p.ptr.y = (m.y - r[1]) / r[3]; }
    });

    if (MODE === "gl") {
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(loc.res, L.vw, L.vh); gl.uniform1f(loc.time, t);
      plates.forEach(function (p) {
        var r = plateRect(p.i), alpha = 1, rad = L.rad, bend = S.bend, tw = L.W, th = L.H, fx = 1, zoom = 1.04, par = Math.max(-0.018, Math.min(0.018, (p.i - S.cur) * 0.02));
        var visible = r[0] + r[2] > -40 && r[0] < L.vw + 40;
        if (E) {
          if (p.i === E.i) {
            var T = goal(E.i);
            r = lerpRect(r, T, E.e);
            rad = L.rad + (T[4] - L.rad) * E.e + 0.0001; bend = S.enter ? Math.sin(E.e * Math.PI) * 0.12 * S.enter.dir : 0; visible = true;
            if (ROOMS[E.i].href) {
              // 커지는 동안 판 그림을 지금 자리의 크기와 비율로 다시 그린다. 판 비율로 그린 그림을 잘라 늘리면
              // 마지막 장면이 전시실 페이지의 첫 장면(같은 그림을 그 자리 비율로 그림)과 달라 바뀌는 순간 깜빡인다.
              var cw = Math.max(2, Math.round(r[2] * L.dpr)), ch = Math.max(2, Math.round(r[3] * L.dpr));
              if (p.c.width !== cw || p.c.height !== ch) { p.c.width = cw; p.c.height = ch; }
              tw = r[2]; th = r[3]; zoom = 1; par = 0; bend *= 1 - E.e; fx = 1 - E.e; // 입자와 가장자리 어둡게도 전시실 페이지에는 없다
            }
          } else alpha = 1 - Math.min(1, E.e * 1.6);
        }
        if (!visible || alpha <= 0.001) { p.card.style.opacity = 0; return; }
        try { paint(p, t); } catch (err) { reportOnce(err); }
        gl.bindTexture(gl.TEXTURE_2D, p.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p.c);
        gl.uniform4f(loc.r, r[0], r[1], r[2], r[3]);
        gl.uniform2f(loc.tsz, tw, th);
        gl.uniform1f(loc.vel, bend);
        gl.uniform1f(loc.rad, rad);
        gl.uniform1f(loc.alpha, alpha);
        gl.uniform1f(loc.zoom, zoom);
        gl.uniform1f(loc.par, par);
        gl.uniform1f(loc.fx, fx);
        gl.drawElements(gl.TRIANGLES, icount, gl.UNSIGNED_SHORT, 0);
        placeCard(p, alpha);
        try { paintMini(p, t); } catch (err) { reportOnce(err); }
      });
    } else {
      plates.forEach(function (p) {
        var r = plateRect(p.i), rad = L.rad, op = 1;
        if (E) {
          if (p.i === E.i) { var T2 = goal(E.i); r = lerpRect(r, T2, E.e); rad = L.rad + (T2[4] - L.rad) * E.e; }
          else op = 1 - Math.min(1, E.e * 1.6);
        }
        p.el.style.transform = "translate3d(" + r[0] + "px," + r[1] + "px,0) scale(" + (r[2] / L.W) + "," + (r[3] / L.H) + ")";
        p.el.style.transformOrigin = "0 0";
        p.el.style.borderRadius = (rad / (r[2] / L.W)) + "px / " + (rad / (r[3] / L.H)) + "px";
        p.el.style.opacity = op;
        placeCard(p, op);
      });
    }

    if (E && E.done) {
      if (S.enter.dir > 0) { var ei = S.enter.i; S.enter = null; arrive(ei); if (ROOMS[ei].href) { running = false; return; } }
      else { S.enter = null; sizeCanvases(); document.documentElement.classList.remove("leaving"); document.body.classList.remove("entering"); document.getElementById("enter").focus({ preventScroll: true }); }
    }
    var moving = Math.abs(S.target - S.cur) > 0.0005 || Math.abs(S.vel) > 0.002 || S.enter;
    if (MODE === "gl" || moving) requestAnimationFrame(frame); else running = false;
  }
  // 판이 커져서 닿을 자리. 글이 있는 전시실은 그 페이지 맨 위 그림 자리(room.js layout의 hero와 같은 계산)까지만
  // 커진다. 화면 전체로 커졌다가 다음 페이지에서 다시 줄어드는 왕복이 없고, 페이지가 바뀌는 순간 같은 자리에 같은 그림이 있다.
  // 준비 중인 전시실은 안내 화면이 덮으므로 화면 전체로 커진다.
  function goal(i) {
    var vw = L.vw, vh = L.vh;
    if (!ROOMS[i].href) return [0, 0, vw, vh, 0];
    var mob = vw < 760, m = Math.max(20, Math.min(46, vw * 0.032)), w = vw - m * 2;
    var h = Math.round(mob ? Math.min(vh * 0.32, vw * 0.78) : Math.min(vh * 0.40, w * 0.32));
    return [m, mob ? 62 : 80, w, h, mob ? 8 : 12];
  }
  function lerpRect(r, T, e) { return [r[0] + (T[0] - r[0]) * e, r[1] + (T[1] - r[1]) * e, r[2] + (T[2] - r[2]) * e, r[3] + (T[3] - r[3]) * e]; }
  // 그림 하나의 오류가 그리기 반복 전체를 멈추지 않게 한다. 콘솔에는 한 번만 남긴다.
  var reported = false;
  function reportOnce(err) { if (!reported) { reported = true; console.error(err); } }
  function placeCard(p, alpha) {
    var r = plateRect(p.i), d = p.i - S.cur;
    var x = r[0] + r[2] * (L.mob ? 0.56 : 0.64) + d * L.S * 0.14, y = r[1] + r[3] - L.ch * (L.mob ? 0.42 : 0.46);
    // 작은 카드는 휘지 않는 DOM이라, 판이 움직이며 휘는 동안 그대로 보이면 판 밖으로 삐져나온 사각형과 그림자가 남는다.
    // 넘기는 동안은 빨리 사라지고 멈춘 뒤에 다시 나타나게 한다.
    var o = Math.max(0, 1 - Math.abs(d) * 4) * Math.max(0, 1 - Math.abs(S.bend) * 12) * alpha;
    p.card.style.opacity = o;
    p.card.style.transform = "translate3d(" + x + "px," + y + "px,0) skewX(" + (-S.bend * 6) + "deg)";
  }

  function staticPaint() {
    // 움직임을 줄였거나 WebGL이 없을 때: 한 장면을 한 번만 그린다
    plates.forEach(function (p) {
      var tt = 14 + p.i * 3;
      for (var k = 0; k < 40; k++) paint(p, tt); // 부드럽게 따라가는 값이 자리를 잡도록
      paintMini(p, tt);
    });
  }

  function resize() {
    layout(); sizeCanvases(); sizeGL(); placeCaption();
    if (MODE === "dom") staticPaint();
    kick();
  }
  addEventListener("resize", resize);
  var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  layout(); sizeCanvases(); sizeGL(); placeCaption();

  // 전시실에서 돌아왔을 때: 판이 전시실 페이지의 그림 자리에서 제자리로 줄어든다(들어가기의 반대).
  // room.js가 떠나기 직전 그림 시각과 전시실을 d-leave에 남긴다. 시각을 이어 받아 같은 장면에서 시작한다.
  function playLeave(i) {
    S.cur = S.target = i; S.inRoom = -1;
    document.body.classList.add("entering");
    S.enter = { i: i, t: performance.now(), dur: MODE === "gl" ? 950 : 800, dir: -1 };
    running = false; kick();
  }
  var leave0 = null;
  try { leave0 = JSON.parse(sessionStorage.getItem("d-leave") || "null"); sessionStorage.removeItem("d-leave"); } catch (e) {}
  if (leave0 && !reduced && Date.now() - leave0.at < 8000 && leave0.key === KEYS[start] && ROOMS[start].href) {
    t0 = performance.now() - leave0.t * 1000; lastT = performance.now();
    playLeave(start); // 글꼴을 기다리지 않는다. 기다리면 그동안 빈 화면이 보인다.
  } else {
    document.documentElement.classList.remove("leaving");
    Promise.race([ready, new Promise(function (r) { setTimeout(r, 1500); })]).then(function () {
      if (MODE === "dom") staticPaint();
      kick();
    });
  }
  // 다른 탭에서 돌아왔을 때 들어가기 상태 정리
  // 뒤로 가기로 이 페이지가 캐시에서 그대로 살아났을 때 들어가기 상태를 풀고 그리기를 다시 시작한다.
  function resetEnter() { S.enter = null; S.inRoom = -1; document.body.classList.remove("entering"); sizeCanvases(); running = false; kick(); }
  addEventListener("pageshow", function (e) {
    if (!e.persisted) return;
    clearTimeout(stuckTimer); // 캐시에 얼어 있던 4초 타이머가 되살아난 뒤 새 들어가기를 끊지 않게
    // 뒤로 가기로 되살아났으면 판이 아직 전시실 그림 자리 크기로 멈춰 있다. 거기서 제자리로 줄어든다.
    if (lastEntered >= 0 && !reduced) { var i = lastEntered; lastEntered = -1; playLeave(i); } else resetEnter();
  });
})();
