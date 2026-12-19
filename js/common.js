// 富格停車 — 共用工具
(function () {
  'use strict';
  const cfg = window.FUGO_CONFIG || {};

  const Fugo = {
    cfg,
    client: null,
    ready: Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_KEY && window.supabase),
  };

  if (Fugo.ready) {
    Fugo.client = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
    });
  }

  // 建立元素（一律用 textContent，避免把使用者輸入當成 HTML 執行）
  Fugo.el = function (tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  };

  Fugo.$ = (sel, root) => (root || document).querySelector(sel);
  Fugo.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  let toastTimer;
  Fugo.toast = function (text) {
    let t = document.getElementById('toast');
    if (!t) {
      t = Fugo.el('div', { id: 'toast', class: 'toast', role: 'status' });
      document.body.append(t);
    }
    t.textContent = text;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 3200);
  };

  Fugo.showMsg = function (box, kind, text) {
    if (!box) return;
    box.className = 'msg ' + kind;
    box.textContent = text;
    box.classList.remove('hidden');
    // 頁面層級的通知（data-float）固定顯示在畫面底部中間：點一下關閉，錯誤／成功訊息 7 秒後自動消失
    if (box.hasAttribute('data-float')) {
      clearTimeout(box._floatTimer);
      if (!box._floatBound) { box._floatBound = true; box.addEventListener('click', () => Fugo.hideMsg(box)); }
      if (kind !== 'info') box._floatTimer = setTimeout(() => Fugo.hideMsg(box), 7000);
    }
  };
  Fugo.hideMsg = (box) => { if (box) { clearTimeout(box._floatTimer); box.classList.add('hidden'); } };

  Fugo.mapUrl = (q) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);

  // 台灣手機：09xxxxxxxx
  Fugo.normalizePhone = (v) => String(v || '').replace(/[\s-]/g, '');
  Fugo.isTwMobile = (v) => /^09\d{8}$/.test(Fugo.normalizePhone(v));
  Fugo.toE164 = (v) => '+886' + Fugo.normalizePhone(v).slice(1);
  // 車牌：大寫、統一用 -
  Fugo.normalizePlate = (v) => {
    let s = String(v || '').toUpperCase().replace(/\s/g, '').replace(/[－—_]/g, '-');
    if (!s.includes('-')) {
      const m = s.match(/^([A-Z]+)(\d+)$/) || s.match(/^(\d+)([A-Z]+)$/);
      if (m) s = m[1] + '-' + m[2];
    }
    return s;
  };
  Fugo.isPlate = (v) => /^[A-Z0-9]{2,4}-[A-Z0-9]{2,4}$/.test(Fugo.normalizePlate(v));

  Fugo.fmtDate = (d) => (d ? String(d).slice(0, 10) : '—');
  Fugo.fmtDateTime = (d) => {
    if (!d) return '—';
    const x = new Date(d);
    return x.toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  };
  Fugo.fmtMoney = (n) => 'NT$ ' + Number(n || 0).toLocaleString('zh-TW');
  Fugo.today = () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };

  // 把 Supabase 錯誤轉成白話
  Fugo.errText = function (err) {
    const m = String((err && (err.message || err.error_description)) || err || '');
    if (/Invalid login credentials/i.test(m)) return 'Email 或密碼錯誤';
    if (/Email not confirmed/i.test(m)) return '這個 Email 還沒完成驗證，請先到信箱點驗證連結';
    if (/User already registered/i.test(m)) return '這個 Email 已經註冊過，請直接登入';
    if (/Password should be/i.test(m)) return '密碼至少要 8 個字元，而且要同時包含英文字母和數字';
    if (/rate limit|too many/i.test(m)) return '操作太頻繁，請稍等幾分鐘再試';
    if (/provider is not enabled|Unsupported provider/i.test(m)) return '這個登入方式還沒開通';
    if (/Token has expired|invalid.*otp|Invalid OTP/i.test(m)) return '驗證碼錯誤或已過期';
    if (/row-level security|permission denied/i.test(m)) return '沒有權限執行這個動作';
    if (/profile_locked/i.test(m)) return '會員資料已鎖定，無法自行修改。如需更正請聯絡客服';
    if (/phone_duplicate/i.test(m)) return '這個手機號碼已經被其他會員使用，請改用別的號碼，或用原本的帳號登入';
    if (/fugo_profiles_phone_check|phone_check/i.test(m)) return '手機號碼格式錯誤（例：0912345678）';
    if (/plate_duplicate_application/i.test(m)) return '這個車牌在這座停車場已經有申請在處理中，不能重複申請';
    if (/plate_duplicate_rental/i.test(m)) return '這個車牌在這座停車場已經有月租，不能重複申請';
    if (/plate_check/i.test(m)) return '車牌格式錯誤（例：ABC-1234）';
    if (/captcha/i.test(m)) return '「我不是機器人」驗證失敗，請重新勾選後再試一次';
    if (/Failed to fetch|NetworkError/i.test(m)) return '網路連線失敗，請稍後再試';
    return m || '發生錯誤，請稍後再試';
  };

  Fugo.requireReady = function (box) {
    if (Fugo.ready) return true;
    Fugo.showMsg(box, 'info', '會員系統正在設定中，即將開放。如需月租服務請來電 0800-899-969。');
    return false;
  };

  Fugo.getSession = async function () {
    if (!Fugo.ready) return null;
    const { data } = await Fugo.client.auth.getSession();
    return data.session || null;
  };

  Fugo.getProfile = async function (uid) {
    const { data, error } = await Fugo.client.from('fugo_profiles').select('id, full_name, phone, email, created_at').eq('id', uid).maybeSingle();
    if (error) throw error;
    return data;
  };

  Fugo.isAdmin = async function () {
    const { data, error } = await Fugo.client.rpc('fugo_is_admin');
    if (error) return false;
    return data === true;
  };

  Fugo.signOut = async function () {
    // 登出最多等 4 秒；就算網路有問題也一定會離開頁面
    try {
      if (Fugo.ready) await Promise.race([Fugo.client.auth.signOut(), new Promise((r) => setTimeout(r, 4000))]);
    } catch (e) { /* 忽略，照樣離開 */ }
    location.href = 'login.html';
  };

  // 防止網站被別人用 iframe 嵌進假網站騙登入（GitHub Pages 無法設定 X-Frame-Options，改用程式擋）
  if (window.top !== window.self) {
    document.documentElement.classList.add('hidden');
    try { window.top.location.replace(window.self.location.href); } catch (e) { /* 跨網域無法跳轉時保持隱藏 */ }
  }

  // 閒置自動登出：後台 15 分鐘、會員中心 60 分鐘沒有操作就登出，避免共用電腦外洩資料
  Fugo.idleLogout = function (minutes) {
    let last = Date.now();
    const bump = () => { last = Date.now(); };
    ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => window.addEventListener(ev, bump, { passive: true }));
    setInterval(async () => {
      if (Date.now() - last > minutes * 60000) {
        if (Fugo.ready) await Fugo.client.auth.signOut();
        location.replace('login.html?timeout=1');
      }
    }, 30000);
  };

  // 右下角 LINE 客服（後台不顯示）
  function mountLine() {
    const url = cfg.LINE_URL;
    if (!url || !/^https:\/\/lin\.ee\//.test(url) || document.body.dataset.noLine !== undefined) return;
    const box = Fugo.el('div', { class: 'line-support' },
      Fugo.el('input', { class: 'line-support-check', type: 'checkbox', id: 'line-support-toggle' }),
      Fugo.el('label', { class: 'line-support-toggle', for: 'line-support-toggle' },
        Fugo.el('span', { class: 'line-support-open' }, Fugo.el('span', { 'aria-hidden': 'true', text: '×' }), Fugo.el('span', { class: 'line-support-sr', text: '收起客服按鈕' })),
        Fugo.el('span', { class: 'line-support-tag', text: 'LINE客服' })),
      Fugo.el('a', { class: 'line-support-link', href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'LINE 客服 @fugo' },
        Fugo.el('span', { class: 'line-support-bubble', 'aria-hidden': 'true' }),
        Fugo.el('span', { class: 'line-support-label', text: 'LINE 客服' })));
    document.body.append(box);
  }

  // 手機選單
  document.addEventListener('DOMContentLoaded', () => {
    mountLine();
    const btn = document.getElementById('menu-btn');
    const nav = document.getElementById('nav');
    if (btn && nav) {
      btn.addEventListener('click', () => {
        const open = nav.classList.toggle('open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      nav.addEventListener('click', (e) => { if (e.target.tagName === 'A') nav.classList.remove('open'); });
    }
    const y = document.getElementById('year');
    if (y) y.textContent = String(new Date().getFullYear());
  });

  // 會員中心／管理後台／登入頁右上角的漢堡選單
  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('app-menu-btn');
    const menu = document.getElementById('app-menu');
    if (!btn || !menu) return;
    const set = (open) => {
      menu.classList.toggle('hidden', !open);
      btn.setAttribute('aria-expanded', String(open));
      btn.setAttribute('aria-label', open ? '關閉選單' : '開啟選單');
    };
    btn.addEventListener('click', (e) => { e.stopPropagation(); set(menu.classList.contains('hidden')); });
    document.addEventListener('click', (e) => { if (!menu.contains(e.target)) set(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.classList.contains('hidden')) { set(false); btn.focus(); } });
  });

  window.Fugo = Fugo;
})();

// 把手機「實際看得到的高度」記到 --app-h，懸浮視窗用它決定最高高度（舊手機不認得 dvh 時也準）
(function () {
  var set = function () {
    var h = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    if (h) document.documentElement.style.setProperty('--app-h', Math.round(h) + 'px');
  };
  set();
  window.addEventListener('resize', set);
  window.addEventListener('orientationchange', set);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', set);
})();
