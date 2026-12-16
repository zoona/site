// 글 안의 움직이는 그림. 좁은 화면에서는 "크게 보기"로 화면 전체에 가로로 띄운다.
(function () {
  // ?theme=dark|light로 사이트 색을 고정해 볼 때는 덱에도 같은 값을 넘긴다. 쿼리가 없으면 둘 다 OS 설정을 따른다.
  const t = new URLSearchParams(location.search).get("theme");
  if (t === "dark" || t === "light") {
    for (const f of document.querySelectorAll(".motion-frame iframe")) {
      const u = new URL(f.getAttribute("src"), location.href);
      if (!u.searchParams.has("theme")) { u.searchParams.set("theme", t); f.src = u.pathname + u.search; }
    }
  }
  for (const f of document.querySelectorAll("figure.motion")) {
    const frame = f.querySelector(".motion-frame");
    const open = f.querySelector(".motion-open"), close = f.querySelector(".motion-close");
    if (!frame || !open || !close) continue;
    open.onclick = () => { frame.classList.add("big"); document.documentElement.style.overflow = "hidden"; };
    close.onclick = () => { frame.classList.remove("big"); document.documentElement.style.overflow = ""; };
  }
})();
