/* 방문 통계. 쿠키, 저장소 식별자, 지문 없이 페이지 열림, 전시실 보기, 성능, 오류만 /api/e로 보낸다.
   GPC나 Do Not Track이 켜져 있거나, ?stats=0으로 연 탭이거나, localhost면 보내지 않는다.
   서버(site/worker/worker.js)가 필드를 검사하므로 필드 이름을 바꾸면 양쪽을 같이 고친다. */
(function () {
  "use strict";
  try {
    var W = window, D = document, N = navigator, L = location;
    var q = new URLSearchParams(L.search).get("stats");
    try {
      if (q === "0") sessionStorage.setItem("zs-off", "1");
      else if (q === "1") sessionStorage.removeItem("zs-off");
      if (sessionStorage.getItem("zs-off") === "1") return;
    } catch (e) { if (q === "0") return; }
    if (N.globalPrivacyControl || N.doNotTrack === "1" || W.doNotTrack === "1") return;
    // 로컬 미리보기는 보내지 않는다. ?stats=1은 확인용으로 이 규칙만 건너뛴다.
    if (/^(localhost|127\.0\.0\.1|\[::1\])$|\.localhost$/.test(L.hostname) && q !== "1") return;

    // 페이지당 20건. 떠날 때 보내는 전시실 보기와 성능 몫으로 8건을 남겨 둔다.
    var used = 0, sent = {};
    function send(o, last) {
      if (used >= (last ? 20 : 12)) return;
      used++;
      var body = JSON.stringify(o);
      try {
        if (N.sendBeacon && N.sendBeacon("/api/e", body)) return;
      } catch (e) {}
      try { fetch("/api/e", { method: "POST", body: body, keepalive: true, credentials: "omit", headers: { "Content-Type": "text/plain" } }).catch(function () {}); } catch (e) {}
    }

    // home.js가 WebGL 준비에 실패해 ?gl=0으로 다시 여는 로드에는 data-stats-skip이 붙는다. 그 로드는 세지 않는다.
    if (D.documentElement.hasAttribute("data-stats-skip")) return;
    // 404 페이지는 요청 주소 대신 고정값(data-stats-path)을 보낸다.
    var path = (D.documentElement.getAttribute("data-stats-path") || L.pathname).slice(0, 200);
    if (!/^\/(?!\/)[\x21-\x7e]*$/.test(path)) path = "/";
    var vw = D.documentElement.clientWidth || W.innerWidth;
    var dev = vw < 760 ? "m" : vw < 1100 ? "t" : "d";
    var home = path === "/";

    // 페이지 열림
    var ref = "";
    try { if (D.referrer) { ref = new URL(D.referrer).hostname.toLowerCase(); if (ref === L.hostname) ref = ""; } } catch (e) {}
    if (ref && !/^[a-z0-9.-]{1,100}$/.test(ref)) ref = "other";
    var theme = D.documentElement.getAttribute("data-theme");
    var dark = theme ? theme === "dark" : W.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
    var gl = D.documentElement.getAttribute("data-gl") || "";
    var lang = ((N.language || "").slice(0, 2).toLowerCase().match(/^[a-z]{2}$/) || [""])[0];
    send({ t: "pv", p: path, r: ref.slice(0, 100), d: dev, c: dark ? "d" : "l", g: gl, l: lang });

    // 오류. 같은 메시지는 한 번, 페이지당 다섯 건까지.
    var errs = 0;
    function err(kind, msg, file, line) {
      msg = String(msg || "").replace(/[\x00-\x1f\x7f]+/g, " ")
        .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"()<>]*/gi, "<url>").replace(/[^\s@'"<>]+@[^\s@'"<>]+\.[a-z]{2,}/gi, "<email>").slice(0, 200);
      if (!msg || errs >= 5 || sent[kind + msg]) return;
      sent[kind + msg] = 1; errs++;
      var f = "";
      try { if (file) f = new URL(file, L.href).pathname.split("/").pop().slice(0, 100); } catch (e) {}
      if (!/^[\w.-]*$/.test(f)) f = "";
      var o = { t: "err", p: path, k: kind, m: msg };
      if (f) o.f = f;
      if (line > 0) o.n = Math.min(line | 0, 1000000);
      send(o);
    }
    W.addEventListener("error", function (e) {
      try { if (e && e.message) err("js", e.message, e.filename, e.lineno); } catch (x) {}
    });
    W.addEventListener("unhandledrejection", function (e) {
      try { var r = e && e.reason; err("js", r && r.message ? r.message : r); } catch (x) {}
    });
    W.addEventListener("zoona:webgl-error", function (e) { err("webgl", e.detail && e.detail.message); });
    // home.js가 WebGL 준비에 실패하면 ?gl=0으로 다시 열기 전에 메시지를 이 탭에 남겨 둔다.
    try {
      var glErr = sessionStorage.getItem("zs-webgl");
      if (glErr) { sessionStorage.removeItem("zs-webgl"); err("webgl", glErr); }
    } catch (e) {}

    // 전시실 보기: 첫 화면에서 전시실마다 머문 시간을 모았다가 떠날 때 보낸다.
    // 탭이 가려진 동안은 재지 않는다. 가려질 때 그때까지의 시간을 보내고, 다시 보일 때부터 새로 잰다.
    var room = D.documentElement.getAttribute("data-room") || "", since = performance.now(), dwell = {};
    var hidden = D.visibilityState === "hidden";
    function stop() {
      if (room && !hidden) dwell[room] = (dwell[room] || 0) + (performance.now() - since) / 1000;
      since = performance.now();
    }
    W.addEventListener("zoona:room", function (e) { stop(); room = e.detail && e.detail.key || ""; });
    W.addEventListener("zoona:enter", function (e) { if (e.detail && e.detail.key) send({ t: "enter", k: e.detail.key }); });

    // 성능
    var perf = { t: "perf", p: path, d: dev }, perfSent = false, inpMax = 0;
    function observe(type, fn, opt) {
      try { new PerformanceObserver(function (l) { l.getEntries().forEach(fn); }).observe(Object.assign({ type: type, buffered: true }, opt || {})); } catch (e) {}
    }
    observe("largest-contentful-paint", function (e) { perf.lcp = Math.round(e.startTime); });
    try { if (PerformanceObserver.supportedEntryTypes.indexOf("layout-shift") >= 0) perf.cls = 0; } catch (e) {}
    var cls = 0, sess = 0, sessStart = 0, sessLast = 0;
    observe("layout-shift", function (e) {
      if (e.hadRecentInput) return;
      if (sess && e.startTime - sessLast < 1000 && e.startTime - sessStart < 5000) sess += e.value;
      else { sess = e.value; sessStart = e.startTime; }
      sessLast = e.startTime;
      if (sess > cls) cls = sess;
      perf.cls = Math.round(cls * 10000) / 10000;
    });
    observe("event", function (e) {
      if (e.interactionId && e.duration > inpMax) { inpMax = e.duration; perf.inp = Math.round(inpMax); }
    }, { durationThreshold: 16 });
    try {
      var nav = performance.getEntriesByType("navigation")[0];
      if (nav && nav.responseStart > 0) perf.ttfb = Math.round(nav.responseStart);
    } catch (e) {}

    // 첫 화면 평균 프레임 시간: 불러온 뒤 1초 쉬고 3초 동안 잰다.
    if (home && W.requestAnimationFrame) {
      setTimeout(function () {
        var n = 0, first = 0, last = 0;
        function tick(t) {
          if (D.visibilityState !== "visible") return;
          if (!first) first = t;
          last = t; n++;
          if (t - first < 3000) requestAnimationFrame(tick);
          else if (n > 1) perf.fr = Math.round((last - first) / (n - 1) * 10) / 10;
        }
        requestAnimationFrame(tick);
      }, 1000);
    }

    function flush() {
      stop();
      Object.keys(dwell).forEach(function (k) {
        var s = Math.round(dwell[k] * 10) / 10;
        if (s >= 1) send({ t: "room", k: k, s: Math.min(s, 1800) }, true);
      });
      dwell = {};
      if (!perfSent && (perf.lcp != null || perf.ttfb != null)) { perfSent = true; send(perf, true); }
    }
    function safeFlush() { try { flush(); } catch (e) {} }
    D.addEventListener("visibilitychange", function () {
      if (D.visibilityState === "hidden") { if (!hidden) { safeFlush(); hidden = true; } }
      else { hidden = false; since = performance.now(); }
    });
    W.addEventListener("pagehide", safeFlush);
  } catch (e) {}
})();
