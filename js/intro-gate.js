// 富格停車 — 導入頁開關：這個瀏覽分頁第一次開首頁才顯示導入頁（放在 <head>，畫面出現前就決定，避免閃一下）
(function () {
  'use strict';
  var show = false;
  try {
    if (/[?&]intro=1(&|$)/.test(location.search)) show = true;                 // 預覽用：index.html?intro=1
    else if (!location.hash && !sessionStorage.getItem('fugoIntroSeen')) show = true;
  } catch (e) { show = false; }
  if (show) document.documentElement.classList.add('show-intro');
})();
