// 富格停車 — 網路慢時，選單程式還沒載完就先記住使用者按了漢堡選單，載完後立刻打開
(function () {
  'use strict';
  document.addEventListener('click', function (e) {
    if (window.__fugoDrawerReady) return;
    var btn = e.target && e.target.closest ? e.target.closest('#menu-open') : null;
    if (!btn) return;
    window.__fugoMenuWanted = true;
    btn.classList.add('is-waiting');
  });
})();
