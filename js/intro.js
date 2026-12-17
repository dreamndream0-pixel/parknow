// 富格停車 — 導入頁互動：進場動畫、光暈跟著手指／滑鼠、背景視差、往上滑或按「進入官網」像柵欄升起一樣進站
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root.classList.contains('show-intro')) return;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var leaving = false;

  function seen() { try { sessionStorage.setItem('fugoIntroSeen', '1'); } catch (e) { /* 忽略 */ } }

  function enter() {
    if (leaving) return;
    leaving = true;
    seen();
    var intro = document.getElementById('intro');
    var done = function () {
      root.classList.remove('show-intro', 'intro-ready');
      if (intro) intro.classList.remove('leaving');
      if (/[?&]intro=1/.test(location.search)) history.replaceState(null, '', location.pathname);
    };
    if (!intro || reduce) return done();
    intro.classList.add('leaving');
    setTimeout(done, 900);
  }

  // 按鈕可能比這支程式晚出現，所以綁在整份文件上
  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    if (e.target.closest('#intro-enter')) { e.preventDefault(); enter(); }
    else if (e.target.closest('#intro a')) seen();
  });
  document.addEventListener('keydown', function (e) {
    if (root.classList.contains('show-intro') && (e.key === 'Escape')) enter();
  });

  // 光暈與背景視差：跟著手指或滑鼠
  var raf = 0, px = 0.5, py = 0.4;
  function paint() {
    raf = 0;
    var intro = document.getElementById('intro');
    if (!intro) return;
    intro.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
    intro.style.setProperty('--my', (py * 100).toFixed(1) + '%');
    intro.style.setProperty('--tx', ((0.5 - px) * 22).toFixed(1) + 'px');
    intro.style.setProperty('--ty', ((0.5 - py) * 16).toFixed(1) + 'px');
  }
  function move(x, y) {
    if (reduce || leaving) return;
    px = Math.min(1, Math.max(0, x / window.innerWidth));
    py = Math.min(1, Math.max(0, y / window.innerHeight));
    if (!raf) raf = requestAnimationFrame(paint);
  }
  document.addEventListener('pointermove', function (e) {
    if (root.classList.contains('show-intro')) move(e.clientX, e.clientY);
  }, { passive: true });

  // 往上滑進入官網
  var startY = null;
  document.addEventListener('touchstart', function (e) {
    startY = root.classList.contains('show-intro') && e.touches.length === 1 ? e.touches[0].clientY : null;
  }, { passive: true });
  document.addEventListener('touchend', function (e) {
    if (startY === null) return;
    var endY = e.changedTouches[0].clientY;
    if (startY - endY > 90) enter();
    startY = null;
  }, { passive: true });
  document.addEventListener('wheel', function (e) {
    if (root.classList.contains('show-intro') && e.deltaY > 40) enter();
  }, { passive: true });

  // 進場動畫：等畫面有了再開始
  function ready() { root.classList.add('intro-ready'); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
