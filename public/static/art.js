/* 전시실 일곱 개의 그림.
   모든 그림은 같은 규칙으로 그린다.
   - 바탕은 판 색(plate) 한 가지, 선과 점은 잉크(ink) 한 가지를 투명도 네 단계(1, .55, .25, .1)로.
   - 강조색(accent) 하나를 일곱 그림이 같이 쓴다. 한 그림에서 한두 곳에만.
   - 선 굵기는 1px을 기본으로, 무게를 나타낼 때만 굵게.
   - 움직임은 느리게. 주기 20초에서 60초.
   - 글자는 Pretendard 작은 대문자, 왼쪽 위 이름표 하나와 읽음값 하나.
   draw(ctx, W, H, f, t, ptr, pal, st, u)
     f   : 그림을 앉힐 영역 {x, y, w, h} (캔버스 픽셀)
     t   : 초
     ptr : {x, y, on} 영역 안 0..1
     pal : {plate, ink, accent}
     st  : 그림마다 쓰는 상태 객체
     u   : CSS 1px에 해당하는 캔버스 픽셀 수 */
(function (G) {
  "use strict";

  /* ---------- 색 ---------- */
  var THEMES = {
    light: {
      accent: "#d24a1f",
      rooms: [
        { bg: "#c4cbd1", plate: "#b4bcc4", ink: "#1a2229" },
        { bg: "#c5cbbc", plate: "#b5bcab", ink: "#1d2419" },
        { bg: "#d4c7b6", plate: "#c6b8a5", ink: "#2a2117" },
        { bg: "#d7d4cc", plate: "#c8c4ba", ink: "#1f1d19" },
        { bg: "#ccc1c7", plate: "#beb1b8", ink: "#261c23" },
        { bg: "#bdcac7", plate: "#acbbb8", ink: "#162523" },
        { bg: "#d3c0b4", plate: "#c6b1a4", ink: "#2a1b15" }
      ]
    },
    dark: {
      accent: "#ff6b3d",
      rooms: [
        { bg: "#181d23", plate: "#212830", ink: "#dce3ea" },
        { bg: "#191d17", plate: "#232921", ink: "#dfe5d8" },
        { bg: "#211b16", plate: "#2c251e", ink: "#ece1d4" },
        { bg: "#1c1b19", plate: "#272623", ink: "#ece9e2" },
        { bg: "#1f1a1e", plate: "#2a2328", ink: "#ebe1e8" },
        { bg: "#151e1e", plate: "#1e2a29", ink: "#d9e8e5" },
        { bg: "#221914", plate: "#2e221c", ink: "#efe0d6" }
      ]
    }
  };

  function hex(h) {
    h = h.replace("#", "");
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function rgba(c, a) { return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")"; }
  function mixHex(a, b, k) {
    var A = hex(a), B = hex(b);
    return "#" + [0, 1, 2].map(function (i) {
      var v = Math.round(A[i] + (B[i] - A[i]) * k);
      return (v < 16 ? "0" : "") + v.toString(16);
    }).join("");
  }
  function palette(theme, i) {
    var T = THEMES[theme], r = T.rooms[i];
    return { bg: r.bg, plate: r.plate, ink: r.ink, accent: T.accent,
      P: hex(r.plate), I: hex(r.ink), A: hex(T.accent) };
  }

  /* ---------- 공용 ---------- */
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function smooth(k) { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); }
  var TAU = Math.PI * 2;

  function label(ctx, txt, x, y, u, pal, a, align) {
    ctx.font = "500 " + (10.5 * u) + "px 'Pretendard Variable', Pretendard, sans-serif";
    if ("letterSpacing" in ctx) ctx.letterSpacing = (0.9 * u) + "px";
    ctx.textAlign = align || "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = rgba(pal.I, a == null ? 0.55 : a);
    ctx.fillText(txt, x, y);
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  }
  function frameLabels(ctx, f, u, pal, name, read) {
    var m = Math.max(20 * u, f.w * 0.045);
    label(ctx, name, f.x + m, f.y + m + 6 * u, u, pal, 0.55);
    if (!read) return;
    if (f.w / u < 600) label(ctx, read, f.x + m, f.y + m + 22 * u, u, pal, 0.4);
    else label(ctx, read, f.x + f.w - m, f.y + m + 6 * u, u, pal, 0.55, "right");
  }
  function base(ctx, W, H, pal) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = pal.plate;
    ctx.fillRect(0, 0, W, H);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }

  /* =========================================================
     1. AI  — attention 가중치 호. 방(room)에서는 ViT, NPU, 분류 장면도.
     ========================================================= */
  var TOK = ["The", "animal", "didn't", "cross", "the", "street", "because", "it", "was", "too", "tired"];
  var ATT = (function () {
    var n = TOK.length, r = rng(7), A = [], B = [];
    for (var i = 0; i < n; i++) {
      var row = [], rowb = [];
      for (var j = 0; j < n; j++) {
        var s = Math.exp(-Math.abs(i - j) / 2.5) * 1.1 + r() * 1.2;
        if (i === j) s += 0.6;
        row.push(s);
        rowb.push(j === i - 1 ? 3.2 : j === i ? 1.2 : r() * 0.5);
      }
      A.push(row); B.push(rowb);
    }
    A[7][1] += 4.2; A[7][5] += 2.4; A[10][1] += 3.4; A[8][7] += 2.6; A[2][1] += 2.0;
    A[5][3] += 2.0; A[3][1] += 1.6; A[9][10] += 2.2; A[6][7] += 1.4; A[0][1] += 1.8;
    function sm(m) { return m.map(function (row) {
      var mx = Math.max.apply(null, row), e = row.map(function (v) { return Math.exp((v - mx) * 1.35); });
      var s = e.reduce(function (a, b) { return a + b; }, 0);
      return e.map(function (v) { return v / s; });
    }); }
    return { A: sm(A), B: sm(B) };
  })();

  function tokenLayout(ctx, f, u) {
    var fs = clamp(f.w / 52, 11 * u, 22 * u);
    ctx.font = "500 " + fs + "px 'Pretendard Variable', Pretendard, sans-serif";
    var gap = fs * 0.95, ws = TOK.map(function (s) { return ctx.measureText(s).width; });
    var total = ws.reduce(function (a, b) { return a + b; }, 0) + gap * (TOK.length - 1);
    var sc = Math.min(1, (f.w * 0.86) / total);
    if (sc < 1) { fs *= sc; gap *= sc; ws = ws.map(function (w) { return w * sc; }); total *= sc; }
    var x = f.x + (f.w - total) / 2, xs = [];
    for (var i = 0; i < TOK.length; i++) { xs.push(x + ws[i] / 2); x += ws[i] + gap; }
    return { fs: fs, xs: xs, ws: ws };
  }

  function drawAttn(ctx, f, t, ptr, pal, st, u, alpha) {
    var L = tokenLayout(ctx, f, u), n = TOK.length;
    var by = f.y + f.h * 0.64;
    var q = (7 + Math.floor(t / 5.5)) % n;
    if (ptr.on) {
      var px = f.x + ptr.x * f.w, best = 0, bd = 1e9;
      for (var i = 0; i < n; i++) { var d = Math.abs(L.xs[i] - px); if (d < bd) { bd = d; best = i; } }
      q = best;
    }
    if (!st.cur) { st.cur = ATT.A[q].slice(); st.curB = ATT.B[q].slice(); st.q = q; }
    for (var j = 0; j < n; j++) {
      st.cur[j] += (ATT.A[q][j] - st.cur[j]) * 0.07;
      st.curB[j] += (ATT.B[q][j] - st.curB[j]) * 0.07;
    }
    st.q = q;
    var xq = L.xs[q], maxw = 0, maxj = 0;
    for (j = 0; j < n; j++) if (j !== q && st.cur[j] > maxw) { maxw = st.cur[j]; maxj = j; }

    // 기준선
    ctx.strokeStyle = rgba(pal.I, 0.25 * alpha);
    ctx.lineWidth = u;
    ctx.beginPath(); ctx.moveTo(f.x + f.w * 0.06, by); ctx.lineTo(f.x + f.w * 0.94, by); ctx.stroke();

    // 위쪽: head 1 (의미)
    for (j = 0; j < n; j++) {
      if (j === q) continue;
      var w = st.cur[j], x1 = L.xs[j];
      var span = Math.abs(x1 - xq), hgt = Math.min(f.h * 0.36, span * 0.55 + f.h * 0.04); // 꼭대기 숫자가 위쪽 설명 글자에 닿지 않는 높이
      var top = j === maxj;
      ctx.strokeStyle = top ? rgba(pal.A, (0.35 + 0.65 * smooth(w * 2)) * alpha) : rgba(pal.I, (0.12 + 0.88 * w) * alpha);
      ctx.lineWidth = u * (0.8 + w * 16);
      ctx.beginPath();
      ctx.moveTo(xq, by - L.fs * 1.1);
      ctx.bezierCurveTo(xq, by - L.fs * 1.1 - hgt * 1.33, x1, by - L.fs * 1.1 - hgt * 1.33, x1, by - L.fs * 1.1);
      ctx.stroke();
      // 흐르는 점
      var k = (t * (0.18 + w * 0.5) + j * 0.137) % 1, a = 1 - k;
      var bx = a * a * a * xq + 3 * a * a * k * xq + 3 * a * k * k * x1 + k * k * k * x1;
      var yy0 = by - L.fs * 1.1, yy1 = yy0 - hgt * 1.33;
      var byy = a * a * a * yy0 + 3 * a * a * k * yy1 + 3 * a * k * k * yy1 + k * k * k * yy0;
      ctx.fillStyle = rgba(top ? pal.A : pal.I, (0.3 + w) * alpha);
      ctx.beginPath(); ctx.arc(bx, byy, u * (1.2 + w * 3), 0, TAU); ctx.fill();
      if (w > 0.12) {
        label(ctx, Math.round(w * 100) + "%", (xq + x1) / 2, yy0 - hgt + -6 * u, u, pal, 0.8 * alpha, "center");
      }
    }
    // 아래쪽: head 2 (위치)
    for (j = 0; j < n; j++) {
      if (j === q) continue;
      var w2 = st.curB[j], x2 = L.xs[j], sp = Math.abs(x2 - xq), h2 = Math.min(f.h * 0.22, sp * 0.35 + 6 * u);
      ctx.strokeStyle = rgba(pal.I, (0.06 + 0.5 * w2) * alpha);
      ctx.lineWidth = u * (0.6 + w2 * 5);
      ctx.beginPath();
      ctx.moveTo(xq, by + L.fs * 0.9);
      ctx.bezierCurveTo(xq, by + L.fs * 0.9 + h2 * 1.33, x2, by + L.fs * 0.9 + h2 * 1.33, x2, by + L.fs * 0.9);
      ctx.stroke();
    }
    // 토큰
    ctx.font = "500 " + L.fs + "px 'Pretendard Variable', Pretendard, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (j = 0; j < n; j++) {
      ctx.fillStyle = j === q ? rgba(pal.A, alpha) : rgba(pal.I, (0.45 + 0.55 * Math.min(1, st.cur[j] * 3)) * alpha);
      ctx.fillText(TOK[j], L.xs[j], by);
    }
    ctx.textBaseline = "alphabetic";
    return { name: "ATTENTION   HEAD 1 ABOVE, HEAD 2 BELOW", read: "QUERY  " + TOK[q].toUpperCase() + "   TOP  " + TOK[maxj].toUpperCase() + " " + Math.round(maxw * 100) + "%" };
  }

  // ViT: 이미지를 patch로 나눠 한 줄로 펼친다
  function sceneLuma(x, y) { // 0..1 합성 장면: 해, 수평선, 산
    var sun = Math.exp(-((x - 0.66) * (x - 0.66) + (y - 0.32) * (y - 0.32)) * 28);
    var hill = y > 0.62 + 0.08 * Math.sin(x * 7.0) + 0.04 * Math.sin(x * 17 + 1) ? 0.18 : 0;
    var sky = 0.45 + 0.4 * (1 - y);
    return clamp((hill ? hill + 0.12 * (1 - y) : sky) + sun * 0.7, 0, 1);
  }
  function drawVit(ctx, f, t, ptr, pal, st, u, alpha) {
    var G = 8, side = Math.min(f.h * 0.6, f.w * 0.32), cell = side / G;
    var gx = f.x + f.w * 0.1, gy = f.y + (f.h - side) / 2 - f.h * 0.02;
    var p = ((t - (st.since || 0)) * 0.075 + 0.02) % 1;
    var move = smooth((p - 0.18) / 0.5);
    var seqY = f.y + f.h * 0.78, seqX0 = gx + side + f.w * 0.06, seqW = f.x + f.w * 0.92 - seqX0;
    var sc = seqW / (G * G + 1), sz = Math.min(sc * 0.82, cell * 0.8);
    for (var gi = 0; gi < G * G; gi++) { // 원래 그림 자리
      var lum0 = sceneLuma((gi % G + 0.5) / G, (Math.floor(gi / G) + 0.5) / G);
      ctx.fillStyle = rgba(pal.I, 0.03 + lum0 * 0.09 * alpha);
      ctx.fillRect(gx + (gi % G) * cell + 1, gy + Math.floor(gi / G) * cell + 1, cell - 2, cell - 2);
    }
    var hi = ptr.on ? Math.floor(clamp(ptr.x, 0, 0.999) * G * G) : Math.floor(t * 4) % (G * G);
    // CLS
    var cx0 = seqX0, cy0 = seqY;
    ctx.strokeStyle = rgba(pal.A, alpha); ctx.lineWidth = u * 1.2;
    ctx.strokeRect(cx0 - sz / 2, cy0 - sz / 2, sz, sz);
    label(ctx, "CLS", cx0, cy0 + sz + 12 * u, u, pal, 0.7 * alpha, "center");
    for (var i = 0; i < G * G; i++) {
      var r = Math.floor(i / G), c = i % G;
      var lum = sceneLuma((c + 0.5) / G, (r + 0.5) / G);
      var sx = gx + c * cell + cell / 2, sy = gy + r * cell + cell / 2;
      var tx = seqX0 + (i + 1) * sc, ty = seqY;
      var d = clamp(move * 1.4 - (i / (G * G)) * 0.4, 0, 1), e = smooth(d);
      var x = lerp(sx, tx, e), y = lerp(sy, ty, e) - Math.sin(e * Math.PI) * f.h * 0.18;
      var s = lerp(cell * 0.9, sz, e);
      ctx.fillStyle = rgba(pal.I, (0.08 + lum * 0.72) * alpha);
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
      if (i === hi) { ctx.strokeStyle = rgba(pal.A, alpha); ctx.lineWidth = 1.4 * u; ctx.strokeRect(x - s / 2 - 2 * u, y - s / 2 - 2 * u, s + 4 * u, s + 4 * u); }
    }
    // 격자선
    ctx.strokeStyle = rgba(pal.I, 0.25 * alpha * (1 - move)); ctx.lineWidth = u;
    for (i = 0; i <= G; i++) {
      ctx.beginPath(); ctx.moveTo(gx + i * cell, gy); ctx.lineTo(gx + i * cell, gy + side); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(gx, gy + i * cell); ctx.lineTo(gx + side, gy + i * cell); ctx.stroke();
    }
    // 위치 번호 눈금
    ctx.strokeStyle = rgba(pal.I, 0.25 * alpha);
    ctx.beginPath(); ctx.moveTo(seqX0 - sc * 0.5, seqY + sz * 0.9); ctx.lineTo(seqX0 + (G * G + 0.5) * sc, seqY + sz * 0.9); ctx.stroke();
    for (i = 0; i <= G * G; i += 8) label(ctx, String(i), seqX0 + i * sc, seqY + sz + 12 * u, u, pal, 0.45 * alpha, "center");
    return { name: "VISION TRANSFORMER   64 PATCHES + CLS", read: "PATCH " + hi + "   ROW " + Math.floor(hi / G) + "  COL " + (hi % G) };
  }
  // NPU: systolic array 위로 데이터가 대각선으로 흐른다
  function drawNpu(ctx, f, t, ptr, pal, st, u, alpha) {
    var N = 8, side = Math.min(f.h * 0.64, f.w * 0.5), cell = side / N;
    var gx = f.x + (f.w - side) / 2 + f.w * 0.04, gy = f.y + (f.h - side) / 2 + f.h * 0.03;
    var ph = (t * 3.2) % (N * 2 + 6) - 2;
    for (var i = 0; i < N; i++) for (var j = 0; j < N; j++) {
      var a = Math.max(0, 1 - Math.abs(i + j - ph) / 1.6);
      var x = gx + j * cell, y = gy + i * cell;
      ctx.fillStyle = rgba(pal.I, (0.06 + a * 0.6) * alpha);
      ctx.fillRect(x + cell * 0.12, y + cell * 0.12, cell * 0.76, cell * 0.76);
      if (a > 0.92) { ctx.strokeStyle = rgba(pal.A, alpha); ctx.lineWidth = 1.2 * u; ctx.strokeRect(x + cell * 0.08, y + cell * 0.08, cell * 0.84, cell * 0.84); }
    }
    // 왼쪽에서 들어오는 activation, 위에서 들어오는 weight
    ctx.strokeStyle = rgba(pal.I, 0.25 * alpha); ctx.lineWidth = u;
    for (i = 0; i < N; i++) {
      var yy = gy + i * cell + cell / 2, xx = gx + j * 0 + i * cell + cell / 2;
      ctx.beginPath(); ctx.moveTo(gx - f.w * 0.12, yy); ctx.lineTo(gx, yy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(xx, gy - f.h * 0.1); ctx.lineTo(xx, gy); ctx.stroke();
      var k = ((t * 0.6 + i * 0.11) % 1);
      ctx.fillStyle = rgba(pal.I, 0.7 * alpha);
      ctx.beginPath(); ctx.arc(gx - f.w * 0.12 + k * f.w * 0.12, yy, 1.8 * u, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(xx, gy - f.h * 0.1 + k * f.h * 0.1, 1.8 * u, 0, TAU); ctx.fill();
    }
    return { name: "SYSTOLIC ARRAY 8 x 8   MULTIPLY-ACCUMULATE", read: "WAVEFRONT  " + Math.max(0, Math.min(14, Math.round(ph))) + " / 14" };
  }
  // 분류: 두 무리의 점과 경계선
  var MLPTS = (function () {
    var r = rng(21), pts = [];
    for (var i = 0; i < 140; i++) {
      var c = i % 2, ang = r() * TAU, rad = Math.sqrt(r()) * 0.22;
      pts.push({ x: (c ? 0.62 : 0.38) + Math.cos(ang) * rad * 1.3, y: (c ? 0.4 : 0.6) + Math.sin(ang) * rad, c: c });
    }
    return pts;
  })();
  function drawMl(ctx, f, t, ptr, pal, st, u, alpha) {
    var ang = 0.95 + 0.25 * Math.sin(t * 0.3), off = 0.03 * Math.sin(t * 0.21);
    var nx = Math.cos(ang), ny = Math.sin(ang);
    var bx = f.x + f.w * 0.15, bw = f.w * 0.7, byy = f.y + f.h * 0.08, bh = f.h * 0.84;
    var err = 0;
    MLPTS.forEach(function (p) {
      var side = (p.x - 0.5) * nx - (p.y - 0.5) * ny + off > 0 ? 1 : 0;
      var x = bx + p.x * bw, y = byy + p.y * bh, wrong = side !== p.c;
      if (wrong) err++;
      ctx.lineWidth = u;
      if (wrong) { ctx.strokeStyle = rgba(pal.A, alpha); ctx.beginPath(); ctx.arc(x, y, 3.4 * u, 0, TAU); ctx.stroke(); }
      else if (p.c) { ctx.fillStyle = rgba(pal.I, 0.75 * alpha); ctx.beginPath(); ctx.arc(x, y, 2.4 * u, 0, TAU); ctx.fill(); }
      else { ctx.strokeStyle = rgba(pal.I, 0.6 * alpha); ctx.beginPath(); ctx.arc(x, y, 2.6 * u, 0, TAU); ctx.stroke(); }
    });
    var cx = bx + (0.5 - off * nx) * bw, cy = byy + (0.5 + off * ny) * bh, L = Math.max(bw, bh);
    ctx.strokeStyle = rgba(pal.I, 0.55 * alpha); ctx.lineWidth = 1.2 * u;
    ctx.beginPath(); ctx.moveTo(cx - ny * L * 0.6 * (bw / L), cy - nx * L * 0.6 * (bh / L)); ctx.lineTo(cx + ny * L * 0.6 * (bw / L), cy + nx * L * 0.6 * (bh / L)); ctx.stroke();
    return { name: "LINEAR CLASSIFIER   140 POINTS, 2 CLASSES", read: "MISCLASSIFIED  " + err };
  }

  var AI_MODES = { attn: drawAttn, vit: drawVit, npu: drawNpu, ml: drawMl };
  function drawAI(ctx, W, H, f, t, ptr, pal, st, u) {
    base(ctx, W, H, pal);
    var mode = st.mode || "attn";
    if (st.shown == null) { st.shown = mode; st.prev = mode; st.mix = 1; }
    if (st.shown !== mode) { st.prev = st.shown || mode; st.shown = mode; st.mix = 0; (st.sub || (st.sub = {})).since = t; }
    st.mix = Math.min(1, (st.mix || 0) + 0.05);
    var lab;
    if (st.mix < 1 && st.prev !== mode) {
      AI_MODES[st.prev](ctx, f, t, ptr, pal, st.sub || (st.sub = {}), u, 1 - smooth(st.mix));
    }
    lab = AI_MODES[mode](ctx, f, t, ptr, pal, st.sub || (st.sub = {}), u, smooth(st.mix));
    frameLabels(ctx, f, u, pal, lab.name, lab.read);
  }
  function miniAI(ctx, W, H, t, pal, st, u) {
    base(ctx, W, H, pal);
    var n = TOK.length, pad = 12 * u, cell = Math.min((W - pad * 2) / n, (H - pad * 2 - 12 * u) / n);
    var q = st.q != null ? st.q : 7, ox = (W - cell * n) / 2, oy = pad + 12 * u;
    label(ctx, "WEIGHTS 11 x 11", pad, pad + 4 * u, u, pal, 0.55);
    for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) {
      var w = ATT.A[i][j];
      ctx.fillStyle = rgba(i === q ? pal.A : pal.I, i === q ? 0.25 + w * 1.6 : 0.05 + w * 1.4);
      ctx.fillRect(ox + j * cell + 0.5 * u, oy + i * cell + 0.5 * u, cell - u, cell - u);
    }
  }

  /* =========================================================
     2. 비행 — 조종 입력으로 계산한 FPV 궤적
     ========================================================= */
  var FLIGHT = (function () {
    var N = 1700, dt = 0.03, P = [], R = [], S = [];
    var x = 0, y = 0, z = 0, yaw = 0, prevUp = [0, 1, 0];
    for (var i = 0; i < N; i++) {
      var t = i * dt;
      var thr = 0.55 + 0.22 * Math.sin(t * 0.31) + 0.08 * Math.sin(t * 1.7 + 2);
      var yr = 0.85 * Math.sin(t * 0.21) + 0.3 * Math.sin(t * 0.47 + 1.3);
      var pit = 0.62 + 0.25 * Math.sin(t * 0.23 + 0.4);
      var roll = clamp(yr * 0.85 + 0.15 * Math.sin(t * 2.1), -1, 1);
      var climb = (thr - 0.55) * 2.4 - y * 0.25;
      var dsd = Math.hypot(x, z), want = Math.atan2(-z, -x), df = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw));
      yr += df * clamp((dsd - 1.2) * 0.9, 0, 1.4);
      var loopA = 0, inLoop = false;
      [[17, 2.4], [38, 2.2]].forEach(function (L) {
        if (t > L[0] && t < L[0] + L[1]) { inLoop = true; loopA = TAU * (t - L[0]) / L[1]; }
      });
      var sp = 0.9 + pit * 0.8;
      if (inLoop) { climb = Math.sin(loopA) * 2.2; sp *= Math.cos(loopA) * 1.0; yr *= 0.2; }
      yaw += yr * dt * 1.25;
      var fx = Math.cos(yaw) * sp, fz = Math.sin(yaw) * sp, fy = climb;
      x += fx * dt; y += fy * dt; z += fz * dt;
      var fl = Math.hypot(fx, fy, fz) || 1, F = [fx / fl, fy / fl, fz / fl];
      var Rt = [F[1] * prevUp[2] - F[2] * prevUp[1], F[2] * prevUp[0] - F[0] * prevUp[2], F[0] * prevUp[1] - F[1] * prevUp[0]];
      var rl = Math.hypot(Rt[0], Rt[1], Rt[2]) || 1; Rt = [Rt[0] / rl, Rt[1] / rl, Rt[2] / rl];
      var Up = [Rt[1] * F[2] - Rt[2] * F[1], Rt[2] * F[0] - Rt[0] * F[2], Rt[0] * F[1] - Rt[1] * F[0]];
      prevUp = inLoop ? Up : [0, 1, 0];
      var cr = Math.cos(roll * 0.9), sr = Math.sin(roll * 0.9);
      R.push([Rt[0] * cr + Up[0] * sr, Rt[1] * cr + Up[1] * sr, Rt[2] * cr + Up[2] * sr]);
      P.push([x, y, z]);
      S.push({ thr: thr, yaw: clamp(yr, -1, 1), pit: pit, roll: roll });
    }
    var mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    P.forEach(function (p) { for (var k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k]); mx[k] = Math.max(mx[k], p[k]); } });
    var c = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
    var sc = 2 / Math.max(mx[0] - mn[0], mx[2] - mn[2]);
    P = P.map(function (p) { return [(p[0] - c[0]) * sc, (p[1] - c[1]) * sc * 1.15, (p[2] - c[2]) * sc]; });
    var floor = (mn[1] - c[1]) * sc * 1.15 - 0.1;
    return { P: P, R: R, S: S, N: N, floor: floor, altScale: 60 / ((mx[1] - mn[1]) * sc * 1.15) };
  })();

  function drawFlight(ctx, W, H, f, t, ptr, pal, st, u) {
    base(ctx, W, H, pal);
    var F = FLIGHT, N = F.N;
    var tgtA = t * 0.07 + (ptr.on ? (ptr.x - 0.5) * 1.6 : 0), tgtE = 0.42 + (ptr.on ? (ptr.y - 0.5) * 0.5 : 0);
    st.a = st.a == null ? tgtA : st.a + (tgtA - st.a) * 0.06;
    st.e = st.e == null ? tgtE : st.e + (tgtE - st.e) * 0.06;
    var ca = Math.cos(st.a), sa = Math.sin(st.a), ce = Math.cos(st.e), se = Math.sin(st.e);
    var cx = f.x + f.w * 0.5, cy = f.y + f.h * 0.5, foc = Math.min(f.w * 0.78, f.h * 1.3), dist = 3.5;
    function pr(p) {
      var x = p[0] * ca - p[2] * sa, z = p[0] * sa + p[2] * ca, y = p[1];
      var y2 = y * ce - z * se, z2 = y * se + z * ce + dist;
      var s = foc / z2;
      return [cx + x * s, cy - y2 * s, z2];
    }
    // 바닥 격자 (점)
    ctx.fillStyle = rgba(pal.I, 0.22);
    for (var gx = -1.2; gx <= 1.21; gx += 0.12) for (var gz = -1.2; gz <= 1.21; gz += 0.12) {
      if (gx * gx + gz * gz > 1.44) continue;
      var g = pr([gx, F.floor, gz]); if (g[2] < 1.8) continue; var r = clamp(1.6 * u * (3.5 / g[2]), 0.5 * u, 2 * u);
      ctx.fillRect(g[0] - r / 2, g[1] - r / 2, r, r);
    }
    var head = ((Math.floor(t * 30) % N) + N) % N, trail = 420, w = 0.06; // 음수 시간에도 0..N-1
    // 전체 궤적: 리본 가장자리 두 줄
    var Lp = [], Rp = [];
    for (var i = 0; i < N; i += 2) {
      var p = F.P[i], d = F.R[i];
      Lp.push(pr([p[0] - d[0] * w, p[1] - d[1] * w, p[2] - d[2] * w]));
      Rp.push(pr([p[0] + d[0] * w, p[1] + d[1] * w, p[2] + d[2] * w]));
    }
    var hk = head >> 1, tk = trail >> 1, M = Lp.length;
    // 리본 면
    for (i = 0; i < M - 1; i++) {
      var age = (hk - i + M) % M, rec = age < tk ? 1 - age / tk : 0;
      var depth = clamp((4.6 - Lp[i][2]) / 2.2, 0.3, 1);
      ctx.fillStyle = rgba(pal.I, (0.035 + rec * 0.16) * depth);
      ctx.beginPath(); ctx.moveTo(Lp[i][0], Lp[i][1]); ctx.lineTo(Rp[i][0], Rp[i][1]); ctx.lineTo(Rp[i + 1][0], Rp[i + 1][1]); ctx.lineTo(Lp[i + 1][0], Lp[i + 1][1]); ctx.closePath(); ctx.fill();
    }
    ctx.lineWidth = u;
    [Lp, Rp].forEach(function (E) {
      for (var i = 0; i < M - 1; i++) {
        var age = (hk - i + M) % M, rec = age < tk ? 1 - age / tk : 0;
        var depth = clamp((4.6 - E[i][2]) / 2.2, 0.3, 1);
        ctx.strokeStyle = rgba(pal.I, (0.14 + rec * 0.7) * depth);
        ctx.beginPath(); ctx.moveTo(E[i][0], E[i][1]); ctx.lineTo(E[i + 1][0], E[i + 1][1]); ctx.stroke();
      }
    });
    // 현재 위치
    var hp = F.P[head], h = pr(hp), gnd = pr([hp[0], F.floor, hp[2]]);
    ctx.setLineDash([2 * u, 4 * u]); ctx.strokeStyle = rgba(pal.I, 0.45);
    ctx.beginPath(); ctx.moveTo(h[0], h[1]); ctx.lineTo(gnd[0], gnd[1]); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.arc(h[0], h[1], 3.2 * u, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba(pal.A, 0.5); ctx.beginPath(); ctx.arc(h[0], h[1], 9 * u, 0, TAU); ctx.stroke();
    ctx.strokeStyle = rgba(pal.I, 0.5); ctx.beginPath(); ctx.arc(gnd[0], gnd[1], 3 * u, 0, TAU); ctx.stroke();
    st.s = F.S[head];
    var alt = Math.round((hp[1] - F.floor) * F.altScale);
    frameLabels(ctx, f, u, pal, "FPV TRACK   GENERATED FROM STICK INPUT", "ALT " + alt + " M   THR " + Math.round(F.S[head].thr * 100) + "%   T+" + (head * 0.03).toFixed(1) + " S");
  }
  function miniFlight(ctx, W, H, t, pal, st, u) {
    base(ctx, W, H, pal);
    var s = st.s || { thr: 0.5, yaw: 0, pit: 0.5, roll: 0 };
    var pad = 12 * u, side = Math.min((W - pad * 3) / 2, H - pad * 2 - 14 * u);
    label(ctx, "STICKS  MODE 2", pad, pad + 4 * u, u, pal, 0.55);
    [[s.yaw, -(s.thr - 0.55) * 2.2], [s.roll, -(s.pit - 0.62) * 3]].forEach(function (v, i) {
      var x = (W - side * 2 - pad) / 2 + i * (side + pad), y = H - pad - side;
      ctx.strokeStyle = rgba(pal.I, 0.25); ctx.lineWidth = u;
      ctx.strokeRect(x, y, side, side);
      ctx.beginPath(); ctx.moveTo(x + side / 2, y); ctx.lineTo(x + side / 2, y + side); ctx.moveTo(x, y + side / 2); ctx.lineTo(x + side, y + side / 2); ctx.stroke();
      var px = x + side / 2 + clamp(v[0], -1, 1) * side * 0.42, py = y + side / 2 + clamp(v[1], -1, 1) * side * 0.42;
      ctx.strokeStyle = rgba(pal.I, 0.55); ctx.beginPath(); ctx.moveTo(x + side / 2, y + side / 2); ctx.lineTo(px, py); ctx.stroke();
      ctx.fillStyle = i ? rgba(pal.I, 0.9) : pal.accent; ctx.beginPath(); ctx.arc(px, py, 3 * u, 0, TAU); ctx.fill();
    });
  }

  /* =========================================================
     3. 영상 — 컷 길이와 박자
     ========================================================= */
  var CUT = (function () {
    var r = rng(5), pick = [1, 1, 2, 2, 2, 3, 4, 0.5, 0.5, 1.5, 2, 1], clips = [], b = 0, broll = [];
    while (b < 96) { var d = pick[Math.floor(r() * pick.length)]; clips.push({ s: b, d: d, tone: r() }); b += d; }
    var total = b, bb = 2;
    while (bb < total - 4) { var d2 = 2 + Math.floor(r() * 3); broll.push({ s: bb, d: d2, tone: r() }); bb += d2 + 3 + Math.floor(r() * 6); }
    return { clips: clips, broll: broll, total: total, bpm: 96 };
  })();
  function drawFootage(ctx, W, H, f, t, ptr, pal, st, u) {
    base(ctx, W, H, pal);
    var C = CUT, spb = 60 / C.bpm, pxb = f.w / 22; // 화면에 22박
    var now = t * 1.1 / spb; // 박 단위
    var phx = f.x + f.w * (ptr.on ? clamp(ptr.x, 0.08, 0.92) : 0.38);
    var x0 = f.x + f.w * 0.06, x1 = f.x + f.w * 0.94;
    function bx(beat) { return phx + (beat - now) * pxb; }
    var rulerY = f.y + f.h * 0.22, v2y = f.y + f.h * 0.3, v1y = f.y + f.h * 0.43, th = f.h * 0.2, ay = f.y + f.h * 0.78;
    ctx.save(); ctx.beginPath(); ctx.rect(x0, f.y, x1 - x0, f.h); ctx.clip();
    var b0 = Math.floor(now - (phx - x0) / pxb) - 1, b1 = Math.ceil(now + (x1 - phx) / pxb) + 1;
    // 눈금
    ctx.lineWidth = u;
    for (var b = b0; b <= b1; b++) {
      var x = bx(b), bar = ((b % 4) + 4) % 4 === 0;
      ctx.strokeStyle = rgba(pal.I, bar ? 0.55 : 0.25);
      ctx.beginPath(); ctx.moveTo(x, rulerY - (bar ? 10 : 5) * u); ctx.lineTo(x, rulerY); ctx.stroke();
      if (bar) {
        var sec = b * spb, mm = Math.floor(((sec % 3600) + 3600) % 3600 / 60), ss = Math.floor(((sec % 60) + 60) % 60);
        label(ctx, (mm < 10 ? "0" : "") + mm + ":" + (ss < 10 ? "0" : "") + ss, x + 4 * u, rulerY - 12 * u, u, pal, 0.45);
      }
      // 박자 세로선
      ctx.strokeStyle = rgba(pal.I, bar ? 0.1 : 0.05);
      ctx.beginPath(); ctx.moveTo(x, rulerY + 4 * u); ctx.lineTo(x, ay + th * 0.5); ctx.stroke();
    }
    ctx.strokeStyle = rgba(pal.I, 0.25);
    ctx.beginPath(); ctx.moveTo(x0, rulerY); ctx.lineTo(x1, rulerY); ctx.stroke();
    var loops0 = Math.floor(b0 / C.total) - 1, loops1 = Math.floor(b1 / C.total) + 1, under = null;
    for (var L = loops0; L <= loops1; L++) {
      var off = L * C.total;
      C.clips.forEach(function (c, ci) {
        var xa = bx(c.s + off), xb = bx(c.s + c.d + off);
        if (xb < x0 || xa > x1) return;
        var gap = 1.5 * u, cw = xb - xa - gap;
        var bands = Math.max(2, Math.round(cw / (14 * u)));
        for (var k = 0; k < bands; k++) {
          var tone = 0.1 + 0.32 * (0.5 + 0.5 * Math.sin(c.tone * 40 + k * (0.6 + c.tone)));
          ctx.fillStyle = rgba(pal.I, tone);
          ctx.fillRect(xa + cw * k / bands, v1y, cw / bands + 0.5, th);
        }
        var isU = phx >= xa && phx < xb;
        if (isU) under = c;
        ctx.strokeStyle = isU ? pal.accent : rgba(pal.I, 0.4); ctx.lineWidth = isU ? 1.6 * u : u;
        ctx.strokeRect(xa, v1y, cw, th);
        // 컷 위치 표시 (박자에 맞음)
        ctx.strokeStyle = rgba(pal.A, 0.8); ctx.lineWidth = 1.2 * u;
        ctx.beginPath(); ctx.moveTo(xa, rulerY + 2 * u); ctx.lineTo(xa, rulerY + 7 * u); ctx.stroke();
      });
      C.broll.forEach(function (c) {
        var xa = bx(c.s + off), xb = bx(c.s + c.d + off);
        if (xb < x0 || xa > x1) return;
        ctx.fillStyle = rgba(pal.I, 0.1 + c.tone * 0.12); ctx.fillRect(xa, v2y, xb - xa - 1.5 * u, th * 0.42);
        ctx.strokeStyle = rgba(pal.I, 0.3); ctx.lineWidth = u; ctx.strokeRect(xa, v2y, xb - xa - 1.5 * u, th * 0.42);
      });
    }
    // 소리 파형
    var step = 2 * u;
    ctx.strokeStyle = rgba(pal.I, 0.55); ctx.lineWidth = u;
    ctx.beginPath();
    for (var xx = x0; xx < x1; xx += step) {
      var bt = now + (xx - phx) / pxb, ph = ((bt % 1) + 1) % 1;
      var kick = Math.exp(-ph * 7), hat = Math.exp(-(((bt * 2) % 1 + 1) % 1) * 14) * 0.35;
      var n = 0.18 + 0.12 * Math.sin(bt * 13.7) * Math.sin(bt * 3.1);
      var a = (kick * 0.85 + hat + n) * th * 0.42 * (0.7 + 0.3 * Math.sin(bt * 0.41));
      ctx.moveTo(xx, ay - a); ctx.lineTo(xx, ay + a);
    }
    ctx.stroke();
    ctx.restore();
    // 트랙 이름
    label(ctx, "V2", f.x + f.w * 0.035, v2y + th * 0.28, u, pal, 0.45, "center");
    label(ctx, "V1", f.x + f.w * 0.035, v1y + th * 0.56, u, pal, 0.45, "center");
    label(ctx, "A1", f.x + f.w * 0.035, ay + 4 * u, u, pal, 0.45, "center");
    // 재생 위치
    ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.2 * u;
    ctx.beginPath(); ctx.moveTo(phx, rulerY - 16 * u); ctx.lineTo(phx, ay + th * 0.55); ctx.stroke();
    ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.moveTo(phx - 5 * u, rulerY - 22 * u); ctx.lineTo(phx + 5 * u, rulerY - 22 * u); ctx.lineTo(phx, rulerY - 15 * u); ctx.fill();
    st.under = under;
    frameLabels(ctx, f, u, pal, "EDIT TIMELINE   96 BPM   CUTS ON BEAT", under ? "CLIP " + (under.d * spb).toFixed(2) + " S   " + under.d + " BEAT" + (under.d === 1 ? "" : "S") : "");
  }
  function miniFootage(ctx, W, H, t, pal, st, u) {
    base(ctx, W, H, pal);
    var pad = 12 * u, keys = [0.5, 1, 1.5, 2, 3, 4], cnt = keys.map(function (k) { return CUT.clips.filter(function (c) { return c.d === k; }).length; });
    var mx = Math.max.apply(null, cnt), bw = (W - pad * 2) / keys.length, base0 = H - pad - 12 * u, top = pad + 16 * u;
    label(ctx, "CUT LENGTH, BEATS", pad, pad + 4 * u, u, pal, 0.55);
    keys.forEach(function (k, i) {
      var h = (base0 - top) * cnt[i] / mx, on = st.under && st.under.d === k;
      ctx.fillStyle = on ? pal.accent : rgba(pal.I, 0.5);
      ctx.fillRect(pad + i * bw + bw * 0.22, base0 - h, bw * 0.56, h);
      label(ctx, String(k), pad + i * bw + bw / 2, H - pad + 1 * u, u, pal, 0.45, "center");
    });
  }

  /* =========================================================
     4. 사진 — 조리개 날과 노출 값
     ========================================================= */
  var FSTOPS = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16], SHUT = [8000, 4000, 2000, 1000, 500, 250, 125, 60, 30, 15];
  var GRAIN = (function () { var r = rng(3), a = []; for (var i = 0; i < 900; i++) a.push([r(), r(), r()]); return a; })();
  function drawStills(ctx, W, H, f, t, ptr, pal, st, u) {
    base(ctx, W, H, pal);
    var cx = f.x + f.w * 0.5, cy = f.y + f.h * 0.5, R = Math.min(f.w, f.h) * 0.36;
    var tgt;
    if (ptr.on) {
      var dx = (ptr.x - 0.5) * f.w, dy = (ptr.y - 0.5) * f.h, d = Math.hypot(dx, dy) / (R * 1.2);
      tgt = clamp(d, 0, 1) * 7;
    } else tgt = 3.5 - 3.5 * Math.cos(t * 0.21);
    st.fi = st.fi == null ? tgt : st.fi + (tgt - st.fi) * 0.06;
    var fi = st.fi, fl = Math.floor(fi), fnum = FSTOPS[fl] * Math.pow(FSTOPS[Math.min(7, fl + 1)] / FSTOPS[fl], fi - fl);
    var r = R * 0.86 * Math.pow(1.4 / fnum, 0.62);
    var NB = 9, rot = t * 0.03 + (1 - r / R) * 0.9;
    // 빛 알갱이 (조리개를 통과한 빛)
    var pts = [];
    for (var k = 0; k < NB; k++) pts.push([cx + Math.cos(rot + TAU * k / NB) * r, cy + Math.sin(rot + TAU * k / NB) * r]);
    ctx.save(); ctx.beginPath(); pts.forEach(function (p, i) { i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }); ctx.closePath(); ctx.clip();
    ctx.fillStyle = rgba(pal.I, 0.06); ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    GRAIN.forEach(function (g, i) {
      var a = g[0] * TAU + t * (0.05 + g[2] * 0.1), rr = Math.sqrt(g[1]) * r * 1.05;
      ctx.fillStyle = i % 41 === 0 ? rgba(pal.A, 0.9) : rgba(pal.I, 0.25 + g[2] * 0.5);
      ctx.fillRect(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 1.3 * u, 1.3 * u);
    });
    ctx.restore();
    // 날 가장자리
    ctx.strokeStyle = rgba(pal.I, 0.8); ctx.lineWidth = u;
    for (k = 0; k < NB; k++) {
      var a0 = pts[k], a1 = pts[(k + 1) % NB], ddx = a1[0] - a0[0], ddy = a1[1] - a0[1], ll = Math.hypot(ddx, ddy);
      ddx /= ll; ddy /= ll;
      // 원 R과 만나는 곳까지 연장
      var ox = a0[0] - cx, oy = a0[1] - cy, b = ox * ddx + oy * ddy, c = ox * ox + oy * oy - R * R, s = -b + Math.sqrt(b * b - c);
      ctx.beginPath(); ctx.moveTo(a0[0], a0[1]); ctx.lineTo(a0[0] + ddx * s, a0[1] + ddy * s); ctx.stroke();
    }
    ctx.strokeStyle = rgba(pal.I, 0.55);
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    // 링 눈금
    var R2 = R * 1.12;
    ctx.strokeStyle = rgba(pal.I, 0.25);
    ctx.beginPath(); ctx.arc(cx, cy, R2, 0, TAU); ctx.stroke();
    for (k = 0; k < 120; k++) {
      var aa = TAU * k / 120 - Math.PI / 2, big = k % 10 === 0;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(aa) * R2, cy + Math.sin(aa) * R2); ctx.lineTo(cx + Math.cos(aa) * (R2 + (big ? 8 : 3.5) * u), cy + Math.sin(aa) * (R2 + (big ? 8 : 3.5) * u)); ctx.stroke();
    }
    var span = Math.PI * 0.9, a00 = -Math.PI / 2 - span / 2;
    FSTOPS.forEach(function (fs, i) {
      var aa = a00 + span * i / 7, on = Math.abs(fi - i) < 0.5, rx = R2 + 22 * u;
      label(ctx, String(fs), cx + Math.cos(aa) * rx, cy + Math.sin(aa) * rx + 4 * u, u, pal, on ? 1 : 0.4, "center");
      if (on) { ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.arc(cx + Math.cos(aa) * (R2 + 11 * u), cy + Math.sin(aa) * (R2 + 11 * u), 2.2 * u, 0, TAU); ctx.fill(); }
    });
    // 같은 노출을 유지하는 셔터
    var ev = 2 * Math.log2(fnum / 2.8), si = clamp(Math.round(5 - ev), 0, SHUT.length - 1);
    st.fnum = fnum;
    frameLabels(ctx, f, u, pal, "APERTURE   9 BLADES   EQUAL EXPOSURE", "F/" + fnum.toFixed(1) + "   1/" + SHUT[si] + " S   ISO 400");
  }
  function miniStills(ctx, W, H, t, pal, st, u) {
    base(ctx, W, H, pal);
    var pad = 12 * u, fnum = st.fnum || 2.8;
    label(ctx, "DEPTH OF FIELD, 3 M", pad, pad + 4 * u, u, pal, 0.55);
    var y = H * 0.62, x0 = pad, x1 = W - pad, subj = lerp(x0, x1, 0.4);
    var near = 3 - 3 * 3 / (3 + 0.9 * fnum), far = Math.min(12, 3 + 3 * 3 / Math.max(0.6, 3 - 0.3 * fnum));
    function X(m) { return lerp(x0, x1, clamp(m / 7.5, 0, 1)); }
    ctx.strokeStyle = rgba(pal.I, 0.25); ctx.lineWidth = u;
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
    ctx.fillStyle = rgba(pal.I, 0.3); ctx.fillRect(X(near), y - 6 * u, Math.min(X(far), x1) - X(near), 12 * u);
    ctx.fillStyle = pal.accent; ctx.fillRect(X(3) - u, y - 11 * u, 2 * u, 22 * u);
    [0, 2, 4, 6].forEach(function (m) { label(ctx, m + "", X(m), H - pad + u, u, pal, 0.45, "center"); });
  }

  /* =========================================================
     5. 음악 — 스펙트럼을 시간 순으로 쌓은 지형
     ========================================================= */
  var CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G
  var CHN = ["A MIN", "F MAJ", "C MAJ", "G MAJ"];
  var K = 110, FMIN = 40, FMAX = 8000;
  function binOf(fr) { return (K - 1) * Math.log(fr / FMIN) / Math.log(FMAX / FMIN); }
  function freqOf(k) { return FMIN * Math.pow(FMAX / FMIN, k / (K - 1)); }
  function hash(n) { var x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); }
  function spec(k, tau) {
    var ci = ((Math.floor(tau / 4) % 4) + 4) % 4, ch = CHORDS[ci], ph = ((tau % 1) + 1) % 1;
    var env = Math.exp(-ph * 2.4) * 0.6 + 0.4, v = 0;
    var notes = ch.concat([ch[0] - 12]);
    for (var n = 0; n < notes.length; n++) {
      var fr = 440 * Math.pow(2, (notes[n] - 69) / 12);
      for (var h = 1; h <= 6; h++) {
        var b = binOf(fr * h); if (b > K) break;
        var dd = (k - b) / 1.25; v += env * (n === 3 ? 0.9 : 0.6) / Math.pow(h, 0.9) * Math.exp(-dd * dd);
      }
    }
    v += Math.exp(-ph * 9) * Math.exp(-k / 5) * 1.3;
    var hp = ((tau * 2) % 1 + 1) % 1;
    if (k > 80) v += Math.exp(-hp * 12) * 0.32 * hash(k * 3.1 + Math.floor(tau * 8));
    v += 0.035 * hash(k * 1.7 + Math.floor(tau * 16) * 9.1);
    return v;
  }
  function drawMusic(ctx, W, H, f, t, ptr, pal, st, u) {
    base(ctx, W, H, pal);
    var M = 46, d = 0.25, tau = t * 96 / 60 * 0.55;
    var fr = (tau / d) % 1, newest = Math.floor(tau / d);
    var tilt = ptr.on ? (ptr.y - 0.5) * 0.25 : 0;
    var cx = f.x + f.w * 0.5, backY = f.y + f.h * (0.27 - tilt), frontY = f.y + f.h * 0.9, Wd = f.w * 0.86, amp = f.h * 0.3;
    var hk = ptr.on ? Math.round(clamp(ptr.x, 0, 1) * (K - 1)) : -1;
    for (var m = 0; m < M; m++) {
      var age = M - 1 - m, zz = 1 - (age + fr) / M, s = lerp(0.48, 1, Math.pow(zz, 1.4)), yb = lerp(backY, frontY, Math.pow(zz, 1.25));
      var rowTau = (newest - age) * d, xs = [], ys = [];
      for (var k = 0; k < K; k++) {
        var x = cx + (k / (K - 1) - 0.5) * Wd * s, v = spec(k, rowTau);
        xs.push(x); ys.push(yb - Math.min(v, 1.6) * amp * s);
      }
      ctx.beginPath(); ctx.moveTo(xs[0], yb + 2 * u);
      for (k = 0; k < K; k++) ctx.lineTo(xs[k], ys[k]);
      ctx.lineTo(xs[K - 1], yb + 2 * u); ctx.closePath();
      ctx.fillStyle = pal.plate; ctx.fill();
      var fade = age === M - 1 ? 1 - fr : 1;
      ctx.strokeStyle = age === 0 ? rgba(pal.A, 0.95) : rgba(pal.I, (0.1 + 0.75 * Math.pow(zz, 1.6)) * fade);
      ctx.lineWidth = u * (age === 0 ? 1.4 : 1);
      ctx.beginPath();
      for (k = 0; k < K; k++) k ? ctx.lineTo(xs[k], ys[k]) : ctx.moveTo(xs[k], ys[k]);
      ctx.stroke();
      if (hk >= 0 && m % 3 === 0) {
        ctx.fillStyle = rgba(pal.A, 0.35 + 0.6 * zz); ctx.fillRect(xs[hk] - u, ys[hk] - u, 2.2 * u, 2.2 * u);
      }
    }
    var ci = ((Math.floor(newest * d / 4) % 4) + 4) % 4;
    st.chord = ci; st.tau = tau;
    var read = "CHORD " + CHN[ci] + "   BEAT " + (Math.floor(newest * d) % 4 + 1) + " / 4";
    if (hk >= 0) { var fq = freqOf(hk); read = Math.round(fq) + " HZ   " + read; }
    frameLabels(ctx, f, u, pal, "SPECTRUM OVER TIME   40 HZ TO 8 KHZ, LOG", read);
  }
  function miniMusic(ctx, W, H, t, pal, st, u) {
    base(ctx, W, H, pal);
    var pad = 12 * u, ch = CHORDS[st.chord || 0], keysW = 14, kw = (W - pad * 2) / keysW, y = pad + 18 * u, kh = H - y - pad;
    label(ctx, "CHORD  " + CHN[st.chord || 0], pad, pad + 4 * u, u, pal, 0.55);
    var white = [0, 2, 4, 5, 7, 9, 11], wi = 0, lit = ch.map(function (n) { return n % 12; });
    for (var oc = 0; oc < 2; oc++) white.forEach(function (s) {
      var on = lit.indexOf(s) >= 0 && oc === (s >= 9 ? 0 : 1) || (lit.indexOf(s) >= 0 && oc === 0 && s >= 9);
      ctx.strokeStyle = rgba(pal.I, 0.4); ctx.lineWidth = u; ctx.strokeRect(pad + wi * kw, y, kw, kh);
      if (lit.indexOf(s) >= 0 && oc === 0) { ctx.fillStyle = pal.accent; ctx.fillRect(pad + wi * kw + 2 * u, y + kh - 10 * u, kw - 4 * u, 7 * u); }
      wi++;
    });
    wi = 0;
    for (oc = 0; oc < 2; oc++) white.forEach(function (s) {
      if ([0, 2, 5, 7, 9].indexOf(s) >= 0) { ctx.fillStyle = rgba(pal.I, 0.75); ctx.fillRect(pad + (wi + 1) * kw - kw * 0.3, y, kw * 0.6, kh * 0.58); }
      wi++;
    });
  }

  /* =========================================================
     6. 여행 — 점으로 된 지구, 서울에서 나가는 경로
     ========================================================= */
  // 위도 5도 띠마다 육지가 있는 경도 칸(5도 단위, 0 = 180W). 대략의 윤곽.
  var LAND = {
    1: [[18, 23], [24, 31], [55, 56]],
    2: [[12, 20], [22, 31], [39, 40], [47, 48], [55, 58]],
    3: [[3, 7], [11, 21], [25, 31], [40, 41], [48, 71]],
    4: [[3, 7], [8, 18], [20, 23], [25, 30], [31, 32], [38, 41], [42, 71]],
    5: [[3, 7], [8, 22], [26, 27], [37, 41], [42, 68]],
    6: [[4, 9], [10, 23], [35, 35], [37, 41], [42, 63], [67, 68]],
    7: [[10, 24], [34, 36], [36, 43], [44, 63], [64, 64]],
    8: [[11, 24], [35, 43], [44, 62], [64, 64]],
    9: [[11, 21], [34, 35], [36, 41], [43, 45], [46, 61], [64, 64]],
    10: [[11, 21], [34, 35], [38, 40], [41, 44], [45, 59], [61, 61], [63, 64]],
    11: [[12, 19], [34, 41], [42, 47], [48, 60], [62, 62]],
    12: [[13, 16], [19, 19], [33, 42], [43, 47], [48, 60]],
    13: [[14, 16], [19, 21], [33, 43], [44, 47], [50, 53], [54, 57]],
    14: [[15, 18], [33, 43], [44, 46], [50, 52], [55, 57], [60, 60]],
    15: [[18, 19], [21, 24], [33, 44], [51, 51], [55, 57], [60, 60]],
    16: [[20, 25], [34, 45], [52, 52], [56, 56], [60, 60]],
    17: [[20, 26], [37, 44], [55, 59]],
    18: [[20, 29], [38, 43], [56, 59], [62, 65]],
    19: [[20, 29], [38, 43], [57, 58], [64, 65]],
    20: [[20, 28], [38, 43], [45, 45], [62, 64]],
    21: [[21, 28], [38, 43], [44, 45], [60, 65]],
    22: [[22, 28], [38, 42], [44, 44], [58, 66]],
    23: [[22, 26], [39, 42], [58, 66]],
    24: [[21, 25], [39, 41], [59, 65]],
    25: [[21, 24], [64, 65], [70, 71]],
    26: [[21, 23], [65, 65], [69, 71]],
    27: [[21, 22], [69, 69]],
    28: [[21, 22]],
    29: [[22, 22]],
    30: [[23, 24]],
    31: [[5, 66]], 32: [[0, 71]], 33: [[0, 71]], 34: [[0, 71]], 35: [[0, 71]]
  };
  var GLOBE = (function () {
    var N = 16000, pts = [], ga = Math.PI * (3 - Math.sqrt(5));
    for (var i = 0; i < N; i++) {
      var y = 1 - (i + 0.5) / N * 2, rr = Math.sqrt(1 - y * y), th = ga * i;
      var lat = Math.asin(y) * 180 / Math.PI, lon = ((th * 180 / Math.PI) % 360 + 540) % 360 - 180;
      var row = Math.floor((90 - lat) / 5), col = Math.floor((lon + 180) / 5), on = false;
      (LAND[row] || []).forEach(function (rg) { if (col >= rg[0] && col <= rg[1]) on = true; });
      if (on && lat > -62) pts.push([lat, lon]);
    }
    return pts;
  })();
  var CITIES = [
    ["SEOUL", 37.57, 126.98], ["JEJU", 33.5, 126.53], ["OSAKA", 34.69, 135.5], ["TOKYO", 35.68, 139.69],
    ["TAIPEI", 25.03, 121.57], ["DA NANG", 16.05, 108.2], ["BANGKOK", 13.75, 100.5], ["PARIS", 48.86, 2.35],
    ["SAN FRANCISCO", 37.77, -122.42], ["SYDNEY", -33.87, 151.21]
  ];
  function v3(lat, lon) { var a = lat * Math.PI / 180, b = lon * Math.PI / 180; return [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)]; }
  function km(a, b) { var A = v3(a[1], a[2]), B = v3(b[1], b[2]); return Math.round(6371 * Math.acos(clamp(A[0] * B[0] + A[1] * B[1] + A[2] * B[2], -1, 1))); }
  function drawTravel(ctx, W, H, f, t, ptr, pal, st, u) {
    base(ctx, W, H, pal);
    var tgtL = 127 + Math.sin(t * 0.05) * 38 + (ptr.on ? (ptr.x - 0.5) * 120 : 0), tgtT = 26 + (ptr.on ? (ptr.y - 0.5) * -40 : 0);
    st.L = st.L == null ? tgtL : st.L + (tgtL - st.L) * 0.05;
    st.T = st.T == null ? tgtT : st.T + (tgtT - st.T) * 0.05;
    var Lr = st.L * Math.PI / 180, Tr = st.T * Math.PI / 180, cL = Math.cos(Lr), sL = Math.sin(Lr), cT = Math.cos(Tr), sT = Math.sin(Tr);
    var R = Math.min(f.w * 0.36, f.h * 0.42), cx = f.x + f.w * 0.5, cy = f.y + f.h * 0.53;
    function pr(v) {
      var x = v[0] * cL - v[2] * sL, z = v[2] * cL + v[0] * sL, y = v[1];
      var y2 = y * cT - z * sT, z2 = y * sT + z * cT;
      return [cx + x * R, cy - y2 * R, z2];
    }
    ctx.strokeStyle = rgba(pal.I, 0.25); ctx.lineWidth = u;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    ctx.strokeStyle = rgba(pal.I, 0.1);
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.08, 0, TAU); ctx.stroke();
    var sz = 1.5 * u;
    for (var i = 0; i < GLOBE.length; i++) {
      var p = pr(v3(GLOBE[i][0], GLOBE[i][1]));
      if (p[2] < 0.02) continue;
      ctx.fillStyle = rgba(pal.I, 0.15 + 0.6 * p[2]);
      ctx.fillRect(p[0] - sz / 2, p[1] - sz / 2, sz, sz);
    }
    // 위도 선 (점선)
    ctx.fillStyle = rgba(pal.I, 0.16);
    [-60, -30, 0, 30, 60].forEach(function (la) {
      for (var lo = -180; lo < 180; lo += 3) { var q = pr(v3(la, lo)); if (q[2] > 0) ctx.fillRect(q[0] - u / 2, q[1] - u / 2, u, u); }
    });
    var home = CITIES[0], H0 = v3(home[1], home[2]);
    var dists = [];
    for (var c = 1; c < CITIES.length; c++) {
      var B = v3(CITIES[c][1], CITIES[c][2]), dot = clamp(H0[0] * B[0] + H0[1] * B[1] + H0[2] * B[2], -1, 1), om = Math.acos(dot);
      var lift = 0.04 + om * 0.16, seg = 72, prev = null;
      var head = ((t * 0.09 + c * 0.173) % 1.4);
      for (var s = 0; s <= seg; s++) {
        var k = s / seg, a = Math.sin((1 - k) * om) / Math.sin(om), b = Math.sin(k * om) / Math.sin(om), hh = 1 + lift * Math.sin(Math.PI * k);
        var v = [(H0[0] * a + B[0] * b) * hh, (H0[1] * a + B[1] * b) * hh, (H0[2] * a + B[2] * b) * hh];
        var q2 = pr(v), rr = Math.hypot(q2[0] - cx, q2[1] - cy), vis = q2[2] > 0 || rr > R;
        if (prev && vis && prev[3]) {
          var near = Math.abs(k - head) < 0.06 && head <= 1;
          ctx.strokeStyle = near ? rgba(pal.A, 1) : rgba(pal.I, 0.5);
          ctx.lineWidth = near ? 1.8 * u : u;
          ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(q2[0], q2[1]); ctx.stroke();
        }
        prev = [q2[0], q2[1], q2[2], vis];
      }
      var cp = pr(B);
      if (cp[2] > 0) {
        ctx.strokeStyle = rgba(pal.I, 0.8); ctx.lineWidth = u; ctx.beginPath(); ctx.arc(cp[0], cp[1], 2.6 * u, 0, TAU); ctx.stroke();
        if (cp[2] > 0.35 && ["JEJU", "OSAKA", "DA NANG"].indexOf(CITIES[c][0]) < 0) label(ctx, CITIES[c][0], cp[0] + 6 * u, cp[1] + 3.5 * u, u, pal, 0.5);
      }
      dists.push([CITIES[c][0], km(home, CITIES[c])]);
    }
    var hp = pr(H0);
    if (hp[2] > 0) {
      ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.arc(hp[0], hp[1], 3.4 * u, 0, TAU); ctx.fill();
      label(ctx, "SEOUL", hp[0] - 7 * u, hp[1] - 7 * u, u, pal, 0.9, "right");
    }
    st.dists = dists;
    var tot = dists.reduce(function (a, d) { return a + d[1] * 2; }, 0);
    frameLabels(ctx, f, u, pal, "ROUTES FROM SEOUL   9 DESTINATIONS", "ROUND TRIPS  " + tot.toLocaleString("en-US") + " KM");
  }
  function miniTravel(ctx, W, H, t, pal, st, u) {
    base(ctx, W, H, pal);
    var pad = 12 * u, d = (st.dists || []).slice().sort(function (a, b) { return a[1] - b[1]; });
    label(ctx, "DISTANCE FROM SEOUL", pad, pad + 4 * u, u, pal, 0.55);
    if (!d.length) return;
    var mx = d[d.length - 1][1], rowH = (H - pad * 2 - 14 * u) / d.length, y0 = pad + 14 * u;
    d.forEach(function (r, i) {
      var w = (W - pad * 2) * r[1] / mx;
      ctx.fillStyle = i === d.length - 1 ? pal.accent : rgba(pal.I, 0.5);
      ctx.fillRect(pad, y0 + i * rowH + rowH * 0.3, w, Math.max(u, rowH * 0.4));
    });
  }

  /* =========================================================
     7. 영화 — 프레임 평균색을 시간 순으로 세운 띠
     ========================================================= */
  var FILM = (function () {
    var r = rng(11), cols = [], scenes = [], n = 720;
    var looks = [[214, 140, 82], [64, 92, 128], [52, 110, 112], [208, 200, 180], [150, 58, 48], [86, 110, 70], [30, 36, 52], [228, 176, 120]];
    var i = 0;
    while (i < n) {
      var len = 6 + Math.floor(r() * 40), lk = looks[Math.floor(r() * looks.length)], night = r() < 0.25;
      scenes.push(i);
      for (var j = 0; j < len && i < n; j++, i++) {
        var v = 0.75 + 0.25 * Math.sin(j * 0.7 + r() * 0.8) + (r() - 0.5) * 0.1, k = night ? 0.35 : 1;
        cols.push([lk[0] * v * k, lk[1] * v * k, lk[2] * v * k].map(function (c) { return clamp(c + (r() - 0.5) * 18, 0, 255); }));
      }
    }
    return { cols: cols, scenes: scenes, n: n, minutes: 124 };
  })();
  function drawCinema(ctx, W, H, f, t, ptr, pal, st, u) {
    base(ctx, W, H, pal);
    var F = FILM, bx = f.x + f.w * 0.07, bw = f.w * 0.86, by = f.y + f.h * 0.35, bh = f.h * 0.31, cw = bw / F.n;
    var dark = (pal.P[0] + pal.P[1] + pal.P[2]) < 300;
    var keep = dark ? 0.62 : 0.72; // 판 색과 섞어 일곱 그림의 색 온도를 맞춘다
    var shown = st.revealAt == null ? F.n : Math.floor(F.n * smooth((t - st.revealAt) / 2.4));
    for (var i = 0; i < F.n; i++) {
      var c = F.cols[i], m = i < shown ? keep : 0;
      ctx.fillStyle = "rgb(" + Math.round(lerp(pal.P[0], c[0], m)) + "," + Math.round(lerp(pal.P[1], c[1], m)) + "," + Math.round(lerp(pal.P[2], c[2], m)) + ")";
      ctx.fillRect(bx + i * cw, by, cw + 0.6, bh);
    }
    // 밝기 곡선
    ctx.strokeStyle = rgba(pal.I, 0.55); ctx.lineWidth = u; ctx.beginPath();
    for (i = 0; i < shown; i += 2) {
      var cc = F.cols[i], lum = (0.2126 * cc[0] + 0.7152 * cc[1] + 0.0722 * cc[2]) / 255;
      var y = by + bh + 22 * u + (1 - lum) * f.h * 0.1; i ? ctx.lineTo(bx + i * cw, y) : ctx.moveTo(bx + i * cw, y);
    }
    ctx.stroke();
    // 장면 경계 눈금
    ctx.strokeStyle = rgba(pal.I, 0.35);
    F.scenes.forEach(function (s) { if (s < shown) { ctx.beginPath(); ctx.moveTo(bx + s * cw, by - 11 * u); ctx.lineTo(bx + s * cw, by - 6 * u); ctx.stroke(); } });
    // 확대 창
    var pos = ptr.on ? clamp((ptr.x * f.w + f.x - bx) / bw, 0, 0.999) : (t * 0.018) % 1;
    pos = Math.min(pos, Math.max(0, shown - 1) / F.n);
    st.pos = st.pos == null ? pos : st.pos + (pos - st.pos) * 0.12;
    var pi = Math.floor(st.pos * F.n), win = 18, lx = bx + pi * cw;
    var lw = Math.min(f.w * 0.24, 220 * u), lh = Math.min(bh * 0.6, f.h * 0.15), lxx = clamp(lx - lw / 2, f.x + f.w * 0.03, f.x + f.w * 0.97 - lw), lyy = by - 30 * u - lh;
    if (shown > win) for (i = 0; i < win; i++) {
      var ci = clamp(pi - win / 2 + i, 0, F.n - 1), c2 = F.cols[ci];
      ctx.fillStyle = "rgb(" + Math.round(lerp(pal.P[0], c2[0], keep)) + "," + Math.round(lerp(pal.P[1], c2[1], keep)) + "," + Math.round(lerp(pal.P[2], c2[2], keep)) + ")";
      ctx.fillRect(lxx + i * lw / win, lyy, lw / win + 0.6, lh);
    }
    ctx.strokeStyle = rgba(pal.I, 0.55); ctx.strokeRect(lxx, lyy, lw, lh);
    ctx.strokeStyle = rgba(pal.I, 0.25);
    ctx.beginPath(); ctx.moveTo(lx - cw * win / 2, by); ctx.lineTo(lxx, lyy + lh); ctx.moveTo(lx + cw * win / 2, by); ctx.lineTo(lxx + lw, lyy + lh); ctx.stroke();
    ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.4 * u;
    ctx.beginPath(); ctx.moveTo(lx, by - 4 * u); ctx.lineTo(lx, by + bh + 4 * u); ctx.stroke();
    var sec = Math.floor(st.pos * F.minutes * 60), hh = Math.floor(sec / 3600), mm = Math.floor(sec % 3600 / 60), ss = sec % 60;
    var tc = hh + ":" + (mm < 10 ? "0" : "") + mm + ":" + (ss < 10 ? "0" : "") + ss;
    st.colIdx = pi;
    frameLabels(ctx, f, u, pal, "ONE FILM, 720 FRAMES   AVERAGE COLOR PER FRAME", "TIME " + tc + " / 2:04:00   SCENE " + (F.scenes.filter(function (s) { return s <= pi; }).length));
  }
  function miniCinema(ctx, W, H, t, pal, st, u) {
    base(ctx, W, H, pal);
    var pad = 12 * u, cx = W / 2, cy = (H + 14 * u) / 2, R = Math.min(W, H - 14 * u) / 2 - pad;
    label(ctx, "HUE AND SATURATION", pad, pad + 4 * u, u, pal, 0.55);
    ctx.strokeStyle = rgba(pal.I, 0.25); ctx.lineWidth = u; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
    for (var i = 0; i < FILM.n; i += 3) {
      var c = FILM.cols[i], mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]), d = mx - mn, h = 0;
      if (d > 0) h = mx === c[0] ? ((c[1] - c[2]) / d) % 6 : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
      var sat = mx ? d / mx : 0, a = h / 6 * TAU, near = Math.abs(i - (st.colIdx || 0)) < 9;
      ctx.fillStyle = near ? pal.accent : rgba(pal.I, 0.45);
      var r = (near ? 2.6 : 1.3) * u;
      ctx.fillRect(cx + Math.cos(a) * sat * R - r / 2, cy + Math.sin(a) * sat * R - r / 2, r, r);
    }
  }

  /* ---------- 목록 ---------- */
  var ROOMS = [
    { key: "ai", draw: drawAI, mini: miniAI },
    { key: "flight", draw: drawFlight, mini: miniFlight },
    { key: "footage", draw: drawFootage, mini: miniFootage },
    { key: "stills", draw: drawStills, mini: miniStills },
    { key: "music", draw: drawMusic, mini: miniMusic },
    { key: "travel", draw: drawTravel, mini: miniTravel },
    { key: "cinema", draw: drawCinema, mini: miniCinema }
  ];

  G.DArt = { ROOMS: ROOMS, THEMES: THEMES, palette: palette, mixHex: mixHex, hex: hex };
})(window);
