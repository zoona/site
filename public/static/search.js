/* 검색 페이지. /search.json(빌드 때 만든 글 목록)을 받아 입력할 때마다 찾는다.
   찾기, 점수, 발췌는 아래 순수 함수로 나눠 두었다(site/tests/search.test.mjs가 node에서 돌린다).
   화면에 넣는 글자는 모두 텍스트 노드로 만들고 찾은 글자만 <mark> 요소로 감싼다. innerHTML은 쓰지 않는다. */
(function (root) {
  "use strict";

  // 어디서 찾았는지에 따른 점수. 제목 > 절 제목 > 설명과 종류 > 본문.
  var W = { title: 8, heads: 5, meta: 3, text: 1 };
  var FIELDS = ["title", "heads", "meta", "text"];

  function nfc(s) { s = String(s == null ? "" : s); return s.normalize ? s.normalize("NFC") : s; }
  function norm(s) { return nfc(s).toLowerCase(); }

  // 질의를 공백으로 나눈 낱말 목록. 같은 낱말은 한 번만.
  function terms(q) {
    var seen = {}, out = [];
    norm(q).split(/\s+/).forEach(function (t) { if (t && !seen[t]) { seen[t] = 1; out.push(t); } });
    return out;
  }

  // 찾기용으로 바꾼 문자열. c는 소문자로 바꾸고 공백을 뺀 문자열, map은 c의 글자마다 원래 문자열의 위치.
  // 공백을 빼고 찾으므로 "머신 러닝"과 "머신러닝"이 서로 맞는다.
  function prep(s) {
    s = nfc(s);
    var c = "", map = [];
    for (var i = 0; i < s.length;) {
      var cp = s.codePointAt(i), ch = String.fromCodePoint(cp);
      if (!/\s/.test(ch)) {
        var lc = ch.toLowerCase();
        for (var k = 0; k < lc.length; k++) { c += lc[k]; map.push(i); }
      }
      i += ch.length;
    }
    return { raw: s, c: c, map: map };
  }

  // c 안의 [a, b)를 원래 문자열의 [시작, 끝)으로 바꾼다.
  function span(p, a, b) {
    var s = p.map[a], e = p.map[b - 1];
    return [s, e + (p.raw.codePointAt(e) > 0xffff ? 2 : 1)];
  }

  // 낱말 t가 나오는 곳 목록(원래 문자열 기준). 최대 limit개.
  function ranges(p, t, limit) {
    var out = [], i = 0, k;
    if (!t) return out;
    while (out.length < (limit || 1e9) && (k = p.c.indexOf(t, i)) >= 0) { out.push(span(p, k, k + t.length)); i = k + 1; }
    return out;
  }

  // 글 하나를 찾기용으로 준비한다.
  function prepare(post) {
    var r = post.room || {};
    return {
      post: post,
      title: prep(post.title),
      heads: prep((post.heads || []).join("\n")),
      meta: prep([post.desc, post.kind, r.en, r.ko].filter(Boolean).join("\n")),
      text: prep(post.text)
    };
  }

  // 점수. 낱말마다 가장 무거운 자리의 점수를 더한다. 한 낱말이라도 없으면 0.
  // 낱말이 둘 이상이고 붙여 쓴 질의 전체가 한자리에 나오면 그 자리 점수를 한 번 더 더한다.
  function score(d, ts) {
    var total = 0;
    for (var i = 0; i < ts.length; i++) {
      var best = 0;
      for (var f = 0; f < FIELDS.length; f++) if (d[FIELDS[f]].c.indexOf(ts[i]) >= 0) best = Math.max(best, W[FIELDS[f]]);
      if (!best) return 0;
      total += best;
    }
    if (ts.length > 1) {
      var ph = ts.join("");
      for (var g = 0; g < FIELDS.length; g++) if (d[FIELDS[g]].c.indexOf(ph) >= 0) { total += W[FIELDS[g]]; break; }
    }
    return total;
  }

  function newer(a, b) {
    var x = a.post.date || "", y = b.post.date || "";
    return x < y ? 1 : x > y ? -1 : String(a.post.title).localeCompare(String(b.post.title));
  }

  // 준비한 글 목록에서 찾는다. [{ d, score }] 점수 순, 같으면 최신순. 빈 질의면 전체를 최신순으로.
  function search(docs, q) {
    var ts = terms(q), out = [];
    docs.forEach(function (d) {
      var s = ts.length ? score(d, ts) : 0;
      if (!ts.length || s > 0) out.push({ d: d, score: s });
    });
    out.sort(function (a, b) { return b.score - a.score || newer(a.d, b.d); });
    return out;
  }

  // 문자열 s에서 낱말들을 찾아 [{ t: 글자, m: 찾은 글자인지 }] 조각으로 나눈다.
  function highlight(s, ts) {
    var p = prep(s), rs = [];
    ts.forEach(function (t) { rs = rs.concat(ranges(p, t, 200)); });
    rs.sort(function (a, b) { return a[0] - b[0] || b[1] - a[1]; });
    var merged = [];
    rs.forEach(function (r) {
      var last = merged[merged.length - 1];
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
      else merged.push([r[0], r[1]]);
    });
    var segs = [], at = 0;
    merged.forEach(function (r) {
      if (r[0] > at) segs.push({ t: p.raw.slice(at, r[0]), m: false });
      segs.push({ t: p.raw.slice(r[0], r[1]), m: true });
      at = r[1];
    });
    if (at < p.raw.length) segs.push({ t: p.raw.slice(at), m: false });
    return segs;
  }

  // 찾은 곳 앞뒤 한 줄. p는 prep 결과, 줄은 "\n"으로 나뉜다. 없으면 null.
  // { segs, cutL, cutR }: 잘린 쪽은 화면에서 …를 붙인다.
  function excerpt(p, ts, before, after) {
    before = before == null ? 40 : before; after = after == null ? 90 : after;
    // 낱말을 붙여 쓴 질의 전체가 나오는 곳, 없으면 첫 낱말이 처음 나오는 곳, 그것도 없으면 아무 낱말이나 가장 앞에 나오는 곳
    var hit = ts.length > 1 ? ranges(p, ts.join(""), 1)[0] : null;
    if (!hit) hit = ranges(p, ts[0], 1)[0] || null;
    if (!hit) {
      ts.forEach(function (t) {
        var r = ranges(p, t, 1)[0];
        if (r && (!hit || r[0] < hit[0])) hit = r;
      });
    }
    if (!hit) return null;
    var raw = p.raw, ls = raw.lastIndexOf("\n", hit[0] - 1) + 1, le = raw.indexOf("\n", hit[1]);
    if (le < 0) le = raw.length;
    var s = Math.max(ls, hit[0] - before), e = Math.min(le, hit[1] + after);
    // 낱말 중간에서 자르지 않도록 가까운 공백까지 옮긴다
    if (s > ls) { var sp = raw.indexOf(" ", s); if (sp >= 0 && sp < hit[0] && sp - s < 12) s = sp + 1; }
    if (e < le) { var ep = raw.lastIndexOf(" ", e); if (ep > hit[1] && e - ep < 12) e = ep; }
    if (s > 0 && raw.charCodeAt(s) >= 0xdc00 && raw.charCodeAt(s) <= 0xdfff) s++;
    if (e < raw.length && raw.charCodeAt(e) >= 0xdc00 && raw.charCodeAt(e) <= 0xdfff) e++;
    return { segs: highlight(raw.slice(s, e), ts), cutL: s > ls, cutR: e < le };
  }

  // 결과 한 줄에 보일 발췌. 본문에서 먼저 찾고, 본문에 없으면 절 제목에서.
  function snippet(d, ts) {
    if (!ts.length) return null;
    var x = excerpt(d.text, ts);
    if (x) return x;
    x = excerpt(d.heads, ts, 1000, 1000);
    if (x) x.sec = true;
    return x;
  }

  var api = { norm: norm, terms: terms, prep: prep, ranges: ranges, prepare: prepare, score: score,
              search: search, highlight: highlight, excerpt: excerpt, snippet: snippet, W: W };
  root.ZoonaSearch = api;

  /* ---------- 화면 ---------- */
  var D = root.document;
  if (!D || !D.getElementById || !D.getElementById("q")) return;
  var input = D.getElementById("q"), list = D.getElementById("results"), status = D.getElementById("status");
  var form = D.querySelector("form.box");
  var KEEP = root.__keepQuery || "";
  var docs = null;

  function el(tag, cls, text) {
    var e = D.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.appendChild(D.createTextNode(text));
    return e;
  }
  function fillSegs(node, segs) {
    segs.forEach(function (g) {
      if (g.m) node.appendChild(el("mark", "", g.t));
      else node.appendChild(D.createTextNode(g.t));
    });
    return node;
  }
  function dot(d) { return String(d || "").replace(/-/g, "."); }

  function row(r, j, ts) {
    var p = r.d.post, li = el("li"), a = el("a");
    a.href = p.url + KEEP;
    a.appendChild(el("span", "n num", (j + 1 < 10 ? "0" : "") + (j + 1)));
    var time = el("time", "num", dot(p.date));
    time.setAttribute("datetime", p.date || "");
    a.appendChild(time);
    var body = el("span", "body");
    body.appendChild(fillSegs(el("span", "title"), highlight(p.title, ts)));
    body.appendChild(fillSegs(el("span", "desc"), highlight(p.desc || "", ts)));
    var x = snippet(r.d, ts);
    if (x) {
      var hit = el("span", "hit");
      if (x.sec) hit.appendChild(el("span", "sec", "절"));
      if (x.cutL) hit.appendChild(D.createTextNode("… "));
      fillSegs(hit, x.segs);
      if (x.cutR) hit.appendChild(D.createTextNode(" …"));
      body.appendChild(hit);
    }
    a.appendChild(body);
    a.appendChild(fillSegs(el("span", "kind"), highlight(p.kind || "", ts)));
    li.appendChild(a);
    return li;
  }

  function sync(q) {
    if (!root.history || !history.replaceState) return;
    var u = new URLSearchParams(location.search);
    if (q) u.set("q", q); else u.delete("q");
    var s = u.toString();
    history.replaceState(null, "", location.pathname + (s ? "?" + s : "") + location.hash);
  }

  function run() {
    var q = input.value;
    sync(q.trim() ? q : "");
    if (!docs) return;
    var ts = terms(q), rs = search(docs, q);
    while (list.firstChild) list.removeChild(list.firstChild);
    rs.forEach(function (r, j) { list.appendChild(row(r, j, ts)); });
    if (!ts.length) status.textContent = "전체 글 " + rs.length + "편, 최신순";
    else if (!rs.length) status.textContent = "맞는 글이 없습니다.";
    else status.textContent = rs.length + "편";
  }

  form.hidden = false;
  form.addEventListener("submit", function (e) { e.preventDefault(); run(); });
  var q0 = new URLSearchParams(location.search).get("q");
  if (q0) input.value = q0;
  input.addEventListener("input", run);
  input.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && input.value) { e.preventDefault(); input.value = ""; run(); }
  });
  // 입력칸 밖에서 / 를 누르면 입력칸으로 간다(다른 페이지에서는 theme.js가 이 페이지로 보낸다)
  D.addEventListener("keydown", function (e) {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    var t = e.target, tag = t && t.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
    e.preventDefault(); input.focus(); input.select();
  });
  if (root.matchMedia && matchMedia("(pointer: fine)").matches) {
    input.focus();
    try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) {}
  }

  status.textContent = "글 목록을 받는 중입니다.";
  fetch(D.body.getAttribute("data-index"), { credentials: "same-origin" })
    .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .then(function (data) { docs = (data.posts || []).map(prepare); run(); })
    .catch(function () { status.textContent = "글 목록을 받지 못했습니다. 페이지를 다시 열어 주세요."; });
})(typeof window !== "undefined" ? window : this);
