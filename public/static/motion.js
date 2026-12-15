// 글 안의 움직이는 그림. 좁은 화면에서는 "크게 보기"로 화면 전체에 가로로 띄운다.
(function () {
  for (const f of document.querySelectorAll("figure.motion")) {
    const frame = f.querySelector(".motion-frame");
    const open = f.querySelector(".motion-open"), close = f.querySelector(".motion-close");
    if (!frame || !open || !close) continue;
    open.onclick = () => { frame.classList.add("big"); document.documentElement.style.overflow = "hidden"; };
    close.onclick = () => { frame.classList.remove("big"); document.documentElement.style.overflow = ""; };
  }
})();
