/* 글 페이지: 읽다가 위로 조금 올리면 맨 위 줄(Zoona, 검색, 전시실로 돌아가기)이 화면 위에 붙어 나타난다.
   아래로 읽어 내려가는 동안은 숨겨 글을 가리지 않는다. */
(function () {
  "use strict";
  var top = document.querySelector(".top");
  if (!top) return;
  var last = scrollY, ticking = false;
  function update() {
    ticking = false;
    var y = scrollY, past = y > 240;
    top.classList.toggle("float", past);
    if (!past) top.classList.remove("show");
    else if (y < last - 4) top.classList.add("show");
    else if (y > last + 4) top.classList.remove("show");
    last = y;
  }
  addEventListener("scroll", function () { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  update();
})();
