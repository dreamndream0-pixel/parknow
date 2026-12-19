// 富格停車 — 會員中心
(function () {
  'use strict';
  const { $, el } = Fugo;
  const msg = $('#msg');
  const viaLine = (u) => Boolean(u && u.app_metadata && /line/i.test(String(u.app_metadata.provider || '')));
  const accountLabel = (u) => u.email || u.phone || (viaLine(u) ? 'LINE 帳號' : '');

  // 綁定事件時，元素不存在就略過（瀏覽器偶爾會拿到舊版頁面配新版程式，不能因此整頁卡在「載入中」）
  const on = (sel, ev, fn) => { const node = $(sel); if (node) node.addEventListener(ev, fn); };
  // 從上一頁／下一頁回來時，瀏覽器可能直接顯示舊畫面，重新載入以確認登入狀態
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

  const APP_STATUS = {
    pending: ['待處理', 'b-warn'],
    contacted: ['已聯絡', 'b-blue'],
    approved: ['已成立', 'b-ok'],
    rejected: ['未成立', 'b-bad'],
    cancelled: ['已取消', 'b-mute'],
  };
  const PAY_STATUS = { paid: ['已繳費', 'b-ok'], unpaid: ['未繳費', 'b-warn'], overdue: ['逾期', 'b-bad'] };

  let user = null;
  let lots = [];

  on('#btn-logout', 'click', () => Fugo.signOut());

  async function init() {
    if (!Fugo.ready) {
      $('#loading').classList.add('hidden');
      Fugo.requireReady(msg);
      return;
    }
    const session = await Fugo.getSession();
    if (!session) { location.replace('login.html'); return; }
    user = session.user;
    $('#who').textContent = accountLabel(user);

    try {
      const [profile, admin] = await Promise.all([Fugo.getProfile(user.id), Fugo.isAdmin()]);
      if (admin) $('#admin-link').classList.remove('hidden');
      fillProfile(profile);
      $('#loading').classList.add('hidden');
      $('#content').classList.remove('hidden');
      Fugo.idleLogout(60);
      if (isComplete(profile)) await openMemberArea();
      else {
        $('#profile-sub').textContent = '第一次登入，請先填寫真實的中文姓名與手機（必填），填完才能申請月租。資料送出後會鎖定，無法自行修改。';
        $('#pf-name').focus();
      }
    } catch (err) {
      $('#loading').classList.add('hidden');
      Fugo.showMsg(msg, 'err', Fugo.errText(err));
    }
  }

  const isComplete = (p) => Boolean(p && p.full_name && p.phone);

  // 姓名規則：一般填中文姓名；勾選「外籍人士」可以填英文姓名
  const CN_NAME = /^[\u4e00-\u9fff\u3400-\u4dbf·‧]{2,20}$/;
  const EN_NAME = /^[A-Za-z][A-Za-z .,'\-]{1,49}$/;
  function setForeign(yes) {
    if (!$('#pf-foreign')) return;
    $('#pf-foreign').checked = yes;
    $('#pf-name-label').textContent = yes ? '英文姓名' : '中文姓名';
    $('#pf-name').placeholder = yes ? '例：John Smith（與證件相同）' : '例：王小明';
  }
  on('#pf-foreign', 'change', (e) => setForeign(e.target.checked));

  // 姓名與手機都存過之後就鎖定：欄位不能改、儲存按鈕收起來（資料庫也會擋）
  function lockProfile() {
    ['#pf-name', '#pf-phone', '#pf-foreign'].forEach((sel) => { const n = $(sel); if (n) n.disabled = true; });
    const btn = $('#form-profile button[type="submit"]');
    if (btn) btn.classList.add('hidden');
    const chk = $('#pf-foreign');
    if (chk && chk.closest('.inline-check')) chk.closest('.inline-check').classList.add('hidden');
    $('#profile-sub').textContent = '會員資料已確認並鎖定，無法自行修改。如需更正請聯絡客服。';
  }

  function fillProfile(p) {
    $('#pf-name').value = (p && p.full_name) || (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || '';
    setForeign(false);   // 每次都要本人勾選，避免暱稱或自動帶入的英文名被當成外籍人士
    let phone = (p && p.phone) || '';
    if (!phone && user.phone && /^886\d{9}$/.test(user.phone)) phone = '0' + user.phone.slice(3);
    $('#pf-phone').value = phone;
    $('#pf-email').value = (p && p.email) || user.email || (user.phone ? '手機 ' + phone : (viaLine(user) ? 'LINE 帳號' : ''));
    if (isComplete(p)) lockProfile();
  }

  on('#form-profile', 'submit', async (e) => {
    e.preventDefault();
    const full_name = $('#pf-name').value.trim();
    const phone = Fugo.normalizePhone($('#pf-phone').value);
    const foreign = Boolean($('#pf-foreign') && $('#pf-foreign').checked);
    if (!full_name) return Fugo.showMsg(msg, 'err', foreign ? '請填寫英文姓名' : '請填寫中文姓名');
    if (foreign) {
      if (!EN_NAME.test(full_name)) return Fugo.showMsg(msg, 'err', '請填寫英文姓名（例：John Smith），只能用英文字母');
    } else if (!CN_NAME.test(full_name)) {
      return Fugo.showMsg(msg, 'err', '請填寫中文姓名（例：王小明）。外籍人士請勾選「外籍人士」後填英文姓名');
    }
    if (!Fugo.isTwMobile(phone)) return Fugo.showMsg(msg, 'err', '請填寫正確的手機號碼（例：0912345678）');
    Fugo.hideMsg(msg);
    const dlg = $('#dlg-profile');
    if (!dlg) return location.reload();   // 頁面是舊版，重新載入
    pendingProfile = { full_name, phone };
    const row = (k, v) => [el('dt', { text: k }), el('dd', { text: v })];
    $('#pc-info').replaceChildren(
      ...row(foreign ? '英文姓名' : '中文姓名', full_name),
      ...row('手機', phone),
      ...row('登入帳號', $('#pf-email').value || ''));
    $('#pc-agree').checked = false;
    $('#pc-submit').disabled = true;
    Fugo.hideMsg($('#pc-msg'));
    dlg.showModal();
  });

  let pendingProfile = null;
  on('#pc-agree', 'change', (e) => { $('#pc-submit').disabled = !e.target.checked; });
  on('#pc-back', 'click', () => $('#dlg-profile').close());
  on('#form-profile-confirm', 'submit', async (e) => {
    e.preventDefault();
    if (!pendingProfile || !$('#pc-agree').checked) return;
    const btn = $('#pc-submit');
    btn.disabled = true;
    const { data, error } = await Fugo.client.from('fugo_profiles').update(pendingProfile).eq('id', user.id).select('id');
    if (error) {
      btn.disabled = false;
      // 用 LINE 新開的帳號填到已註冊過的手機：引導改用原帳號登入再綁定 LINE
      if (/phone_duplicate/i.test(error.message || '') && !user.email && viaLine(user) && $('#dlg-dup')) {
        $('#dup-phone').textContent = pendingProfile.phone;
        Fugo.hideMsg($('#dup-msg'));
        $('#dlg-profile').close();
        $('#dlg-dup').showModal();
        return;
      }
      return Fugo.showMsg($('#pc-msg'), 'err', Fugo.errText(error));
    }
    if (!data || !data.length) {
      btn.disabled = false;
      return Fugo.showMsg($('#pc-msg'), 'err', '找不到會員資料，請登出後重新登入');
    }
    pendingProfile = null;
    $('#dlg-profile').close();
    Fugo.toast('會員資料已儲存');
    lockProfile();
    if ($('#member-area').classList.contains('hidden')) { await openMemberArea(); setTab('apply'); }
  });

  on('#dup-back', 'click', () => $('#dlg-dup').close());
  on('#dup-switch', 'click', async (e) => {
    e.target.disabled = true;
    // 刪掉這個剛用 LINE 開出來的空帳號（否則這個 LINE 會被佔住，之後綁定不了），再回登入頁
    const { data, error } = await Fugo.client.rpc('fugo_delete_my_empty_account');
    if (error || data !== true) {
      e.target.disabled = false;
      return Fugo.showMsg($('#dup-msg'), 'err', '無法切換帳號，請聯絡客服協助。');
    }
    try { await Promise.race([Fugo.client.auth.signOut({ scope: 'local' }), new Promise((r) => setTimeout(r, 3000))]); } catch (err) { /* 帳號已刪除，忽略 */ }
    location.replace('login.html?relink=1');
  });

  // ── LINE 綁定 ──
  const hasLine = (u) => viaLine(u) || ((u && u.identities) || []).some((i) => /line/i.test(String(i.provider || '')));
  function showLineBind(linked) {
    const box = $('#line-bind');
    if (!box || !Fugo.cfg.LINE_LOGIN_ENABLED) return;
    box.classList.remove('hidden');
    $('#lb-text').textContent = linked ? '已綁定 LINE，之後可以用 LINE 登入這個帳號。' : '綁定 LINE 後，可以直接用 LINE 登入這個帳號。';
    $('#lb-btn').classList.toggle('hidden', linked);
    // 解除綁定：帳號必須還有其他登入方式（Google 或 Email），否則解除後就登不進來了
    const others = ((user && user.identities) || []).filter((i) => !/line/i.test(String(i.provider || ''))).length;
    const canUnlink = linked && others > 0;
    if ($('#lb-unlink')) $('#lb-unlink').classList.toggle('hidden', !canUnlink);
    if (linked && !canUnlink) $('#lb-text').textContent = '這個帳號是用 LINE 登入的，LINE 是唯一的登入方式，無法解除綁定。';
  }
  on('#lb-unlink', 'click', async (e) => {
    if (!confirm('確定要解除 LINE 綁定嗎？解除後就不能用 LINE 登入這個帳號，要改用原本的 Google 或 Email 登入。')) return;
    e.target.disabled = true;
    try {
      const { data, error } = await Fugo.client.auth.getUserIdentities();
      if (error) throw error;
      const list = (data && data.identities) || [];
      const line = list.find((i) => /line/i.test(String(i.provider || '')));
      if (!line) throw new Error('not_linked');
      if (list.length < 2) throw new Error('only_identity');
      const res = await Fugo.client.auth.unlinkIdentity(line);
      if (res.error) throw res.error;
      const fresh = await Fugo.client.auth.getUser();
      if (fresh.data && fresh.data.user) user = fresh.data.user;
      Fugo.toast('已解除 LINE 綁定');
      showLineBind(hasLine(user));
    } catch (err) {
      const m = String((err && err.message) || '');
      Fugo.showMsg(msg, 'err', /only_identity|single_identity|at least/i.test(m) ? 'LINE 是這個帳號唯一的登入方式，無法解除綁定。'
        : /manual linking/i.test(m) ? '解除綁定功能尚未開放，請稍後再試。' : '解除綁定沒有成功，請再試一次。');
    }
    e.target.disabled = false;
  });
  async function initLineBind() {
    if (!$('#line-bind') || !Fugo.cfg.LINE_LOGIN_ENABLED) return;
    // 從 LINE 授權頁回來時，網址會帶結果
    const back = new URLSearchParams(location.search);
    const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
    const errCode = back.get('error_code') || hash.get('error_code') || '';
    const errDesc = back.get('error_description') || hash.get('error_description') || '';
    const wasLinking = back.get('linked') === '1';
    if (errCode || errDesc || wasLinking) history.replaceState(null, '', location.pathname);
    let linked = hasLine(user);
    if (wasLinking && !errCode && !errDesc) {
      try {
        const { data } = await Fugo.client.auth.getUser();
        if (data && data.user) { user = data.user; linked = hasLine(user); }
      } catch (err) { /* 用現有資料判斷 */ }
      if (linked) Fugo.toast('LINE 綁定成功');
    }
    showLineBind(linked);
    if (errCode || errDesc) {
      const text = /identity_already_exists|already linked|already exists/i.test(errCode + ' ' + errDesc)
        ? '這個 LINE 已經綁定在另一個會員帳號，無法重複綁定。如需協助請聯絡客服。'
        : '綁定 LINE 沒有成功，請再試一次。';
      Fugo.showMsg(msg, 'err', text);
    }
  }
  on('#lb-btn', 'click', async (e) => {
    e.target.disabled = true;
    const { error } = await Fugo.client.auth.linkIdentity({ provider: 'custom:line', options: { redirectTo: location.origin + location.pathname + '?linked=1' } });
    if (error) {
      e.target.disabled = false;
      const m = String(error.message || '');
      Fugo.showMsg(msg, 'err', /manual linking/i.test(m) ? '綁定功能尚未開放，請稍後再試。' : Fugo.errText(error));
      msg.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });

  // ── 分頁：會員中心／申請月租車位／我的申請／我的月租車位 ──
  const TABS = ['home', 'apply', 'lottery', 'rentals'];
  function setTab(name) {
    const toApps = name === 'apps';   // 「我的申請」和申請表單在同一頁
    if (toApps) name = 'apply';
    if (!TABS.includes(name)) name = 'home';
    document.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== name));
    document.querySelectorAll('#member-tabs [data-tab]').forEach((b) => {
      const on = b.dataset.tab === name;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
      if (on && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'center' });
    });
    if (toApps && $('#apps')) $('#apps').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  document.querySelectorAll('#member-tabs [data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  // 側邊選單（樣式和網站其他頁面的選單一樣）
  const drawer = $('#drawer'), scrim = $('#scrim'), drBtn = $('#dr-open');
  function openDrawer() {
    scrim.hidden = false;
    drawer.setAttribute('aria-hidden', 'false');
    document.body.classList.add('lock');
    void drawer.offsetWidth;
    drawer.classList.add('open'); scrim.classList.add('on');
    drBtn.setAttribute('aria-expanded', 'true');
    drawer.querySelector('.dr-close').focus();
  }
  function closeDrawer() {
    if (!drawer.classList.contains('open')) return;
    drawer.classList.remove('open'); scrim.classList.remove('on');
    drawer.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('lock');
    drBtn.setAttribute('aria-expanded', 'false');
    setTimeout(() => { if (!scrim.classList.contains('on')) scrim.hidden = true; }, 260);
  }
  if (drawer && scrim && drBtn) {
    drBtn.addEventListener('click', openDrawer);
    drawer.querySelector('.dr-close').addEventListener('click', closeDrawer);
    scrim.addEventListener('click', closeDrawer);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
    drawer.querySelectorAll('.dr-group > .dr-row').forEach((b) => b.addEventListener('click', () => {
      const o = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', String(o));
      document.getElementById(b.getAttribute('aria-controls')).hidden = !o;
    }));
    drawer.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (!a) return;
      closeDrawer();
      // 「月租申請／進度查詢」是同一頁的分頁：直接切過去
      const h = a.getAttribute('href');
      if (h.charAt(0) === '#') { e.preventDefault(); setTab(h.slice(1)); }
    });
  }

  async function openMemberArea() {
    $('#member-area').classList.remove('hidden');
    if ($('#member-tabs')) $('#member-tabs').classList.remove('hidden');
    setTab(['#apply', '#apps', '#lottery', '#rentals'].includes(location.hash) ? location.hash.slice(1) : 'home');
    initLineBind();
    await Promise.all([loadLots(), loadApps(), loadRentals(), loadLottery()]);
  }

  // 停車場全部列出：免抽籤的可以直接申請；要抽籤的帶去抽籤登記
  async function loadLots() {
    const [lotRes, lotteryRes] = await Promise.all([
      Fugo.client.from('fugo_lots').select('id, name, city, district, allow_monthly').eq('active', true).order('sort_order'),
      Fugo.client.from('fugo_lotteries').select('id, lot_id, reg_start, reg_end').eq('published', true),
    ]);
    if (lotRes.error) return Fugo.showMsg(msg, 'err', Fugo.errText(lotRes.error));
    const now = Date.now();
    const openLottery = {};   // 停車場 → 正在開放登記的抽籤活動
    (lotteryRes.data || []).forEach((y) => {
      if (y.lot_id && new Date(y.reg_start).getTime() <= now && now <= new Date(y.reg_end).getTime()) openLottery[y.lot_id] = y.id;
    });
    lots = (lotRes.data || []).map((l) => ({
      ...l,
      direct: l.allow_monthly !== false,
      lotteryId: l.allow_monthly !== false ? null : openLottery[l.id] || null,
    }));
    fillArea();
    fillLots();
  }
  // 縣市／地區篩選：預設「全部」
  const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort((x, y) => x.localeCompare(y, 'zh-Hant'));
  function setOptions(node, first, items, keep) {
    node.replaceChildren(el('option', { value: '', text: first }), ...items.map((t) => el('option', { value: t, text: t })));
    node.value = items.includes(keep) ? keep : '';
  }
  function fillArea() {
    const city = $('#ap-city'), dist = $('#ap-dist');
    setOptions(city, '全部縣市', uniq(lots.map((l) => l.city)), city.value);
    setOptions(dist, '全部地區', uniq(lots.filter((l) => !city.value || l.city === city.value).map((l) => l.district)), dist.value);
  }
  function fillLots() {
    const city = $('#ap-city').value, dist = $('#ap-dist').value, keep = $('#ap-lot').value;
    const shown = lots.filter((l) => (!city || l.city === city) && (!dist || l.district === dist));
    $('#ap-lot').replaceChildren(
      el('option', { value: '', text: shown.length ? '請選擇停車場' : '這個地區目前沒有停車場' }),
      ...shown.map((l) => el('option', { value: l.id,
        text: l.name + (l.direct ? '（免抽籤可直接月租）' : l.lotteryId ? '（開放登記抽籤中）' : '（需抽籤，目前未開放登記）') })));
    $('#ap-lot').value = shown.some((l) => String(l.id) === keep) ? keep : '';
    lotHint();
  }
  // 選到要抽籤的停車場：顯示說明與前往抽籤的按鈕，不能直接送出申請
  function lotHint() {
    const box = $('#ap-lot-hint');
    const l = lots.find((x) => String(x.id) === $('#ap-lot').value);
    const blocked = Boolean(l && !l.direct);
    const btn = $('#form-apply').querySelector('[type=submit]');
    if (btn) { btn.disabled = blocked; btn.classList.toggle('hidden', blocked); }
    // 要抽籤的停車場：車種、車牌、起租日、備註都收起來，只留說明和前往抽籤的按鈕
    ['#ap-type', '#ap-plate', '#ap-start', '#ap-note'].forEach((sel) => { const f = $(sel).closest('.field'); if (f) f.classList.toggle('hidden', blocked); });
    if (!box) return;
    box.classList.toggle('hidden', !blocked);
    if (!blocked) return box.replaceChildren();
    box.replaceChildren(
      el('p', { text: l.lotteryId ? '「' + l.name + '」的月租車位採抽籤，目前開放登記中，請到抽籤頁登記。' : '「' + l.name + '」的月租車位採抽籤，目前沒有開放登記，請留意最新消息。' }),
      el('a', { class: 'btn btn-orange btn-sm', href: l.lotteryId ? 'lottery.html?id=' + l.lotteryId + '&reg=1' : 'lottery.html', text: l.lotteryId ? '前往抽籤登記' : '查看抽籤活動' }));
  }
  on('#ap-lot', 'change', lotHint);
  on('#ap-city', 'change', () => { $('#ap-dist').value = ''; fillArea(); fillLots(); });
  on('#ap-dist', 'change', fillLots);

  let pending = null;

  on('#form-apply', 'submit', (e) => {
    e.preventDefault();
    const lot_id = Number($('#ap-lot').value);
    const plate = Fugo.normalizePlate($('#ap-plate').value);
    const start_date = $('#ap-start').value || null;
    const note = $('#ap-note').value.trim() || null;
    const car_type = $('#ap-type').value;
    if (!lot_id) return Fugo.showMsg(msg, 'err', '請選擇停車場');
    const picked = lots.find((x) => x.id === lot_id);
    if (picked && !picked.direct) return Fugo.showMsg(msg, 'err', '這個停車場的月租採抽籤，請到抽籤頁登記');
    if (!Fugo.isPlate(plate)) return Fugo.showMsg(msg, 'err', '車牌格式錯誤（例：ABC-1234）');
    if (start_date && start_date < Fugo.today()) return Fugo.showMsg(msg, 'err', '起租日不能早於今天');
    Fugo.hideMsg(msg);
    if (!dlgConfirm) return location.reload();   // 頁面是舊版，重新載入
    pending = { lot_id, plate, car_type, start_date, note };
    const lot = lots.find((l) => Number(l.id) === lot_id);
    const row = (k, v) => [el('dt', { text: k }), el('dd', { text: v })];
    $('#cf-info').replaceChildren(
      ...row('停車場', lot ? lot.name : ''),
      ...row('車種', car_type),
      ...row('車牌', plate),
      ...row('希望起租日', start_date ? Fugo.fmtDate(start_date) : '未填寫'),
      ...row('備註', note || '無'));
    $('#cf-agree').checked = false;
    $('#cf-submit').disabled = true;
    Fugo.hideMsg(cfMsg);
    dlgConfirm.showModal();
  });

  on('#cf-agree', 'change', (e) => { $('#cf-submit').disabled = !e.target.checked; });
  on('#cf-back', 'click', () => dlgConfirm.close());

  on('#form-confirm', 'submit', async (e) => {
    e.preventDefault();
    if (!pending || !$('#cf-agree').checked) return;
    const btn = $('#cf-submit');
    btn.disabled = true;
    const { error } = await Fugo.client.from('fugo_applications').insert(pending);
    if (error) {
      btn.disabled = false;
      return Fugo.showMsg(cfMsg, 'err', Fugo.errText(error));
    }
    pending = null;
    dlgConfirm.close();
    $('#form-apply').reset();
    fillArea();
    fillLots();
    Fugo.toast('申請已送出，客服會盡快與您聯絡');
    setTab('apps');
    loadApps();
  });

  async function loadApps() {
    const box = $('#my-apps');
    const { data, error } = await Fugo.client.from('fugo_applications')
      .select('id, plate, car_type, start_date, note, status, admin_note, created_at, fugo_lots(name)')
      .eq('user_id', user.id).order('created_at', { ascending: false });
    if (error) return box.replaceChildren(el('p', { class: 'empty', text: Fugo.errText(error) }));
    if (!data.length) return box.replaceChildren(el('p', { class: 'empty', text: '還沒有申請紀錄' }));
    box.replaceChildren(...data.map((a) => {
      const [label, cls] = APP_STATUS[a.status] || [a.status, 'b-mute'];
      return el('div', { class: 'list-item' },
        el('div', null,
          el('h4', null, (a.fugo_lots && a.fugo_lots.name) || '停車場', ' ', el('span', { class: 'badge ' + cls, text: label })),
          el('p', { text: `${a.car_type} ${a.plate}｜希望起租：${Fugo.fmtDate(a.start_date)}｜申請時間：${Fugo.fmtDateTime(a.created_at)}` }),
          a.admin_note ? el('p', { text: '客服回覆：' + a.admin_note }) : null),
        a.status === 'pending' ? el('button', { class: 'btn btn-danger btn-sm', type: 'button', text: '取消申請', onclick: () => cancelApp(a.id) }) : null);
    }));
  }

  async function cancelApp(id) {
    if (!confirm('確定要取消這筆申請嗎？')) return;
    const { error } = await Fugo.client.rpc('fugo_cancel_application', { app_id: id });
    if (error) return Fugo.showMsg(msg, 'err', Fugo.errText(error));
    Fugo.toast('已取消申請');
    loadApps();
  }

  // 我的抽籤：自己登記過的抽籤活動
  const LOT_STATUS = { registered: ['已登記，等待抽籤', 'b-blue'], won: ['中籤（正取）', 'b-ok'], waitlist: ['備取', 'b-warn'], lost: ['未中籤', 'b-mute'] };
  const LOT_TICKET = { resident: '居民票', general: '一般票' };
  async function loadLottery() {
    const box = $('#my-lottery');
    if (!box) return;
    const { data, error } = await Fugo.client.from('fugo_lottery_entries')
      .select('id, no, plate, ticket, status, created_at, fugo_lotteries(id, title, place, reg_end, draw_info)')
      .eq('user_id', user.id).order('created_at', { ascending: false });
    if (error) return box.replaceChildren(el('p', { class: 'empty', text: Fugo.errText(error) }));
    if (!data.length) {
      return box.replaceChildren(el('p', { class: 'empty', text: '還沒有登記過抽籤' }),
        el('p', null, el('a', { class: 'btn btn-orange', href: 'lottery.html', text: '前往抽籤登記' })));
    }
    box.replaceChildren(...data.map((e) => {
      const l = e.fugo_lotteries || {};
      const [label, cls] = LOT_STATUS[e.status] || [e.status, 'b-mute'];
      return el('div', { class: 'list-item' },
        el('div', null,
          el('h4', null, l.title || l.place || '抽籤活動', ' ', el('span', { class: 'badge ' + cls, text: label })),
          el('p', { text: `籤號 ${String(e.no).padStart(4, '0')}號｜${LOT_TICKET[e.ticket] || e.ticket}｜車牌 ${e.plate}｜登記時間：${Fugo.fmtDateTime(e.created_at)}` }),
          l.draw_info ? el('p', { text: '抽籤日期：' + l.draw_info.split('\n')[0] }) : null),
        el('div', { class: 'list-actions' },
          l.id ? el('a', { class: 'btn btn-line btn-sm', href: 'lottery.html?id=' + l.id, text: '查看活動' }) : null,
          // 登記期間內、還沒抽籤才能取消
          e.status === 'registered' && l.reg_end && new Date(l.reg_end).getTime() > Date.now()
            ? el('button', { class: 'btn btn-danger btn-sm', type: 'button', text: '取消登記', onclick: () => cancelLottery(e.id) }) : null));
    }));
  }

  async function cancelLottery(id) {
    if (!confirm('確定要取消這場抽籤的登記？取消後若要再參加，需在登記期間內重新登記，籤號也會重新編。')) return;
    const { data, error } = await Fugo.client.from('fugo_lottery_entries').delete().eq('id', id).select('id');
    if (error) return Fugo.showMsg(msg, 'err', Fugo.errText(error));
    if (!data || !data.length) return Fugo.showMsg(msg, 'err', '無法取消：登記期間已結束或已抽籤，請聯絡客服。');
    Fugo.toast('已取消登記');
    loadLottery();
  }

  async function loadRentals() {
    const box = $('#my-rentals');
    // 用 fugo_my_rentals() 讀（不含後台內部備註）；資料庫還沒更新到這個函式時，退回直接讀資料表
    let { data, error } = await Fugo.client.rpc('fugo_my_rentals');
    if (error && (error.code === 'PGRST202' || /fugo_my_rentals/.test(error.message || ''))) {
      const old = await Fugo.client.from('fugo_rentals')
        .select('id, plate, space_no, monthly_fee, start_date, end_date, paid_until, payment_status, status, fugo_lots(name)')
        .eq('user_id', user.id).order('end_date', { ascending: false });
      error = old.error;
      data = (old.data || []).map((r) => ({ ...r, lot_name: r.fugo_lots && r.fugo_lots.name }));
    }
    if (error) return box.replaceChildren(el('p', { class: 'empty', text: Fugo.errText(error) }));
    if (!data.length) return box.replaceChildren(el('p', { class: 'empty', text: '目前沒有月租車位' }));
    box.replaceChildren(...data.map((r) => {
      const [label, cls] = PAY_STATUS[r.payment_status] || [r.payment_status, 'b-mute'];
      return el('div', { class: 'list-item' },
        el('div', null,
          el('h4', null, r.lot_name || '停車場', r.space_no ? `（車位 ${r.space_no}）` : '', ' ',
            el('span', { class: 'badge ' + cls, text: label }),
            r.status === 'ended' ? el('span', { class: 'badge b-mute', text: '已結束' }) : null),
          el('p', { text: `車牌 ${r.plate}｜月租 ${Fugo.fmtMoney(r.monthly_fee)}｜租期 ${Fugo.fmtDate(r.start_date)} ～ ${Fugo.fmtDate(r.end_date)}${r.paid_until ? '｜已繳至 ' + Fugo.fmtDate(r.paid_until) : ''}` })),
        // 還沒繳費：合約建好前顯示「資料建立中」，後台開放後才出現繳費連結
        r.status !== 'ended' && r.payment_status !== 'paid'
          ? (/^https:\/\//.test(r.pay_url || '')
            ? el('a', { class: 'btn btn-pay btn-sm', href: r.pay_url, target: '_blank', rel: 'noopener noreferrer', text: '前往繳費' })
            : el('span', { class: 'pay-wait', text: '資料建立中…' }))
          : null);
    }));
  }

  init();
})();
