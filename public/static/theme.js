/* 모든 페이지의 head에서 먼저 돈다.
   확인용 쿼리: ?theme=dark|light 로 색을 고정한다. ?gl=0 은 WebGL 없는 화면, ?motion=0 은 움직임 줄인 화면.
   이 세 쿼리는 사이트 안 링크에 그대로 붙여 다른 페이지에서도 유지한다. */
(function () {
  var q = new URLSearchParams(location.search), t = q.get("theme");
  var d = document.documentElement;
  var dark = t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  d.setAttribute("data-theme", dark ? "dark" : "light");

  // 전시실에 첫 화면에서 들어왔을 때: 그림이 화면 전체에서 제자리로 줄어드는 전환을 잇는다.
  if (d.hasAttribute("data-arrive")) {
    var e = null;
    try { e = JSON.parse(sessionStorage.getItem("d-enter") || "null"); sessionStorage.removeItem("d-enter"); } catch (x) {}
    if (e && Date.now() - e.at < 8000) { d.classList.add("arriving"); window.__enter = e; }
  }

  var keep = new URLSearchParams();
  ["theme", "gl", "motion"].forEach(function (k) { if (q.has(k)) keep.set(k, q.get(k)); });
  var extra = keep.toString();
  window.__keepQuery = extra ? "?" + extra : "";
  if (!extra) return;
  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll('a[href^="/"]').forEach(function (a) {
      var h = a.getAttribute("href"), i = h.indexOf("#");
      if (h.indexOf("?") >= 0) return;
      a.setAttribute("href", i < 0 ? h + "?" + extra : h.slice(0, i) + "?" + extra + h.slice(i));
    });
  });
})();
