// 富格停車 — 管理後台
// 注意：這頁的隱藏只是方便使用；真正的權限由資料庫 RLS 把關，非管理員就算打開這頁也讀不到任何資料。
(function () {
  'use strict';
  const { $, $$, el } = Fugo;
  const msg = $('#msg');
  const db = () => Fugo.client;

  const APP_STATUS = {
    pending: ['待處理', 'b-warn'], contacted: ['已聯絡', 'b-blue'], approved: ['已成立', 'b-ok'],
    rejected: ['未成立', 'b-bad'], cancelled: ['已取消', 'b-mute'],
  };
  const PAY = { paid: ['已繳費', 'b-ok'], unpaid: ['未繳費', 'b-warn'], overdue: ['逾期', 'b-bad'] };

  let lots = [], rentals = [], apps = [], members = [];
  let editingRental = null, editingApp = null, editingLot = null;

  $('#btn-logout').addEventListener('click', () => Fugo.signOut());

  // ── 分頁 ──
  $$('.admin-tabs button').forEach((b) => b.addEventListener('click', () => {
    $$('.admin-tabs button').forEach((x) => x.classList.toggle('on', x === b));
    if (b.dataset.tab === 'audit') loadAudit();
    if (b.dataset.tab === 'news') loadNews();
    if (b.dataset.tab === 'lottery') loadLotteries();
    if (b.dataset.tab === 'inquiries') loadInquiries();
    ['rentals', 'apps', 'members', 'inquiries', 'lots', 'lottery', 'news', 'audit'].forEach((t) => $('#tab-' + t).classList.toggle('hidden', t !== b.dataset.tab));
  }));

  async function init() {
    if (!Fugo.ready) { $('#loading').classList.add('hidden'); Fugo.requireReady(msg); return; }
    const s = await Fugo.getSession();
    if (!s) { location.replace('login.html'); return; }
    $('#who').textContent = s.user.email || s.user.phone || '';
    if (!(await Fugo.isAdmin())) {
      $('#loading').classList.add('hidden');
      Fugo.showMsg(msg, 'err', '您沒有管理後台的權限。');
      return;
    }
    $('#loading').classList.add('hidden');
    $('#content').classList.remove('hidden');
    Fugo.idleLogout(15);
    await reloadAll();
  }

  async function reloadAll() {
    try {
      await Promise.all([loadLots(), loadMembers()]);
      await Promise.all([loadRentals(), loadApps()]);
      renderStats();
    } catch (err) {
      Fugo.showMsg(msg, 'err', Fugo.errText(err));
    }
  }

  // 資料 API 一次最多回 1000 筆，分批讀完，避免資料多了以後被悄悄截斷
  async function fetchAll(build) {
    const size = 1000;
    const all = [];
    for (let from = 0; ; from += size) {
      const { data, error } = await build().range(from, from + size - 1);
      if (error) throw error;
      all.push(...data);
      if (data.length < size) return all;
    }
  }

  const lotName = (id) => (lots.find((l) => l.id === id) || {}).name || '—';
  const memberById = (id) => members.find((m) => m.id === id);
  const daysUntil = (d) => Math.round((new Date(d + 'T00:00:00') - new Date(Fugo.today() + 'T00:00:00')) / 86400000);

  // ── 資料讀取 ──
  async function loadLots() {
    const { data, error } = await db().from('fugo_lots').select('*').order('sort_order').order('id');
    if (error) throw error;
    lots = data;
    const opts = lots.map((l) => el('option', { value: l.id, text: l.name + (l.active ? '' : '（暫停）') }));
    $('#rt-lot').replaceChildren(el('option', { value: '', text: '全部停車場' }), ...opts.map((o) => o.cloneNode(true)));
    $('#rf-lot').replaceChildren(...opts);
    renderLots();
  }
  async function loadMembers() {
    members = await fetchAll(() => db().from('fugo_profiles').select('id, full_name, phone, email, created_at').order('created_at', { ascending: false }).order('id'));
    $('#rf-member').replaceChildren(el('option', { value: '', text: '不綁定' }),
      ...members.filter((m) => m.full_name).map((m) => el('option', { value: m.id, text: `${m.full_name}（${m.phone || m.email || ''}）` })));
    renderMembers();
  }
  async function loadRentals() {
    rentals = await fetchAll(() => db().from('fugo_rentals').select('*').order('end_date').order('id'));
    renderRentals();
  }
  async function loadApps() {
    apps = await fetchAll(() => db().from('fugo_applications').select('*').order('created_at', { ascending: false }).order('id'));
    renderApps();
  }

  function renderStats() {
    const active = rentals.filter((r) => r.status === 'active');
    $('#st-active').textContent = active.length;
    $('#st-pending').textContent = apps.filter((a) => a.status === 'pending').length;
    $('#st-expiring').textContent = active.filter((r) => daysUntil(r.end_date) <= 14).length;
    $('#st-unpaid').textContent = active.filter((r) => r.payment_status !== 'paid').length;
    $('#st-income').textContent = Fugo.fmtMoney(active.reduce((s, r) => s + (r.monthly_fee || 0), 0));
    $('#st-members').textContent = members.length;
  }

  // ── 月租資料 ──
  function filteredRentals() {
    const q = $('#rt-search').value.trim().toLowerCase();
    const lot = $('#rt-lot').value;
    const f = $('#rt-filter').value;
    return rentals.filter((r) => {
      if (lot && String(r.lot_id) !== lot) return false;
      if (f === 'active' && r.status !== 'active') return false;
      if (f === 'ended' && r.status !== 'ended') return false;
      if (f === 'expiring' && !(r.status === 'active' && daysUntil(r.end_date) <= 14)) return false;
      if (f === 'unpaid' && !(r.status === 'active' && r.payment_status !== 'paid')) return false;
      if (q) {
        const hay = [r.tenant_name, r.phone, r.plate, r.space_no, r.note].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }
  function renderRentals() {
    const rows = filteredRentals();
    const body = $('#rt-body');
    if (!rows.length) return body.replaceChildren(el('tr', null, el('td', { colspan: 9, class: 'empty', text: '沒有符合的月租資料' })));
    body.replaceChildren(...rows.map((r) => {
      const [pl, pc] = PAY[r.payment_status] || [r.payment_status, 'b-mute'];
      const left = daysUntil(r.end_date);
      const due = r.status === 'ended' ? el('span', { class: 'badge b-mute', text: '已結束' })
        : left < 0 ? el('span', { class: 'badge b-bad', text: `已過期 ${-left} 天` })
        : left <= 14 ? el('span', { class: 'badge b-warn', text: `剩 ${left} 天` }) : null;
      const m = r.user_id ? memberById(r.user_id) : null;
      return el('tr', null,
        el('td', { text: lotName(r.lot_id) }),
        el('td', { text: r.space_no || '—' }),
        el('td', null, r.tenant_name, m ? el('div', null, el('span', { class: 'badge b-blue', text: '已綁會員' })) : null),
        el('td', null, el('a', { href: 'tel:' + r.phone.replace(/[^\d+]/g, ''), text: r.phone })),
        el('td', { text: r.plate }),
        el('td', { text: Fugo.fmtMoney(r.monthly_fee) }),
        el('td', null, `${Fugo.fmtDate(r.start_date)} ～ ${Fugo.fmtDate(r.end_date)}`, due ? el('div', null, due) : null),
        el('td', null, el('span', { class: 'badge ' + pc, text: pl }), r.paid_until ? el('div', { class: 'hint', text: '繳至 ' + Fugo.fmtDate(r.paid_until) }) : null),
        el('td', null, el('div', { class: 'row-actions' },
          el('button', { class: 'btn btn-line btn-sm', type: 'button', text: '編輯', onclick: () => openRental(r) }),
          r.user_id && r.pay_url && r.payment_status !== 'paid' && r.status === 'active'
            ? el('button', { class: 'btn btn-line btn-sm', type: 'button', text: '通知繳費', onclick: () => notifyPay(r) }) : null,
          el('button', { class: 'btn btn-danger btn-sm', type: 'button', text: '刪除', onclick: () => deleteRental(r) }))));
    }));
  }
  ['#rt-search', '#rt-lot', '#rt-filter'].forEach((s) => $(s).addEventListener('input', renderRentals));

  // LINE 通知會員（中籤／繳費）。收件人和內容由伺服器決定，這裡只送出「哪一場／哪一筆」。
  async function notifyMembers(body) {
    const { data, error } = await db().functions.invoke('fugo-member-notify', { body });
    if (error || !data || !data.ok) {
      const why = data && data.reason === 'line_not_configured' ? 'LINE 還沒設定好' : data && data.reason === 'forbidden' ? '只有管理員可以發通知' : '請稍後再試';
      return { ok: false, text: '通知沒有發出：' + why };
    }
    if (!data.total) return { ok: false, text: body.kind === 'won' ? '這場活動還沒有標成「中籤」的人。' : '這筆月租不能通知：要先綁定會員、開放繳費，而且還沒繳費。' };
    const parts = [];
    if (data.sent) parts.push('已發送 ' + data.sent + ' 位');
    if (data.skipped) parts.push('之前通知過、這次略過 ' + data.skipped + ' 位');
    if (data.no_line) parts.push('沒綁定 LINE ' + data.no_line + ' 位');
    if (data.failed) parts.push('發送失敗 ' + data.failed + ' 位（多半是沒加官方帳號好友或已封鎖）');
    return { ok: !data.no_line && !data.failed, text: parts.join('；') + '。' + (data.no_line || data.failed ? '沒收到的人請改用電話聯絡。' : '') };
  }
  async function notifyPay(r) {
    if (!confirm('要發 LINE 通知「' + r.tenant_name + '」可以繳費了嗎？')) return;
    let res = await notifyMembers({ kind: 'pay', rental_id: r.id });
    if (res.text.startsWith('之前通知過') && confirm('這筆之前已經通知過，要再發一次嗎？')) res = await notifyMembers({ kind: 'pay', rental_id: r.id, resend: true });
    alert(res.text);
  }
  const PAY_URL = 'https://monthlyrental.utaggo.com.tw/search';   // 預設的繳費平台連結
  function openRental(r, prefill) {
    editingRental = r || null;
    const d = r || prefill || {};
    $('#rt-title').textContent = r ? '編輯月租' : '新增月租';
    $('#rf-lot').value = d.lot_id || (lots[0] && lots[0].id) || '';
    $('#rf-space').value = d.space_no || '';
    $('#rf-name').value = d.tenant_name || '';
    $('#rf-phone').value = d.phone || '';
    $('#rf-plate').value = d.plate || '';
    $('#rf-fee').value = d.monthly_fee != null ? d.monthly_fee : '';
    $('#rf-start').value = d.start_date || Fugo.today();
    $('#rf-end').value = d.end_date || '';
    $('#rf-paid').value = d.paid_until || '';
    $('#rf-pay').value = d.payment_status || 'unpaid';
    $('#rf-status').value = d.status || 'active';
    $('#rf-member').value = d.user_id || '';
    $('#rf-note').value = d.note || '';
    $('#rf-payopen').value = d.pay_url ? '1' : '0';
    $('#rf-payurl').value = d.pay_url || PAY_URL;
    Fugo.hideMsg($('#rt-msg'));
    $('#dlg-rental').showModal();
  }
  $('#rt-add').addEventListener('click', () => openRental(null));
  $('#rt-cancel').addEventListener('click', () => $('#dlg-rental').close());

  $('#form-rental').addEventListener('submit', async (e) => {
    e.preventDefault();
    const box = $('#rt-msg');
    const rec = {
      lot_id: Number($('#rf-lot').value),
      space_no: $('#rf-space').value.trim() || null,
      tenant_name: $('#rf-name').value.trim(),
      phone: $('#rf-phone').value.trim(),
      plate: Fugo.normalizePlate($('#rf-plate').value),
      monthly_fee: Number($('#rf-fee').value),
      start_date: $('#rf-start').value,
      end_date: $('#rf-end').value,
      paid_until: $('#rf-paid').value || null,
      payment_status: $('#rf-pay').value,
      status: $('#rf-status').value,
      user_id: $('#rf-member').value || null,
      note: $('#rf-note').value.trim() || null,
      pay_url: $('#rf-payopen').value === '1' ? $('#rf-payurl').value.trim() : null,
    };
    if ($('#rf-payopen').value === '1' && !/^https:\/\/\S+$/.test(rec.pay_url || '')) return Fugo.showMsg(box, 'err', '開放繳費時，繳費連結要填 https:// 開頭的網址');
    if (!rec.lot_id) return Fugo.showMsg(box, 'err', '請選擇停車場');
    if (!rec.tenant_name || !rec.phone || !rec.plate) return Fugo.showMsg(box, 'err', '租戶姓名、電話、車牌都要填');
    if (!Number.isInteger(rec.monthly_fee) || rec.monthly_fee < 0) return Fugo.showMsg(box, 'err', '月租金請填整數金額');
    if (!rec.start_date || !rec.end_date) return Fugo.showMsg(box, 'err', '請填起租日和到期日');
    if (rec.end_date < rec.start_date) return Fugo.showMsg(box, 'err', '到期日不能早於起租日');
    const btn = e.submitter || e.target.querySelector('[type=submit]');
    btn.disabled = true;
    const q = editingRental ? db().from('fugo_rentals').update(rec).eq('id', editingRental.id) : db().from('fugo_rentals').insert(rec);
    const { error } = await q;
    btn.disabled = false;
    if (error) return Fugo.showMsg(box, 'err', Fugo.errText(error));
    $('#dlg-rental').close();
    Fugo.toast('月租資料已儲存');
    await loadRentals();
    renderStats();
  });

  async function deleteRental(r) {
    if (!confirm(`確定要刪除「${r.tenant_name} ${r.plate}」這筆月租資料嗎？刪除後無法復原。\n（租約結束建議改成「已結束」保留紀錄）`)) return;
    const { error } = await db().from('fugo_rentals').delete().eq('id', r.id);
    if (error) return Fugo.showMsg(msg, 'err', Fugo.errText(error));
    Fugo.toast('已刪除');
    await loadRentals();
    renderStats();
  }

  // ── 月租申請 ──
  function renderApps() {
    const f = $('#ap-filter').value;
    const rows = apps.filter((a) => (f === 'open' ? ['pending', 'contacted'].includes(a.status) : !f || a.status === f));
    const body = $('#ap-body');
    if (!rows.length) return body.replaceChildren(el('tr', null, el('td', { colspan: 9, class: 'empty', text: '沒有申請' })));
    body.replaceChildren(...rows.map((a) => {
      const m = memberById(a.user_id) || {};
      const [sl, sc] = APP_STATUS[a.status] || [a.status, 'b-mute'];
      return el('tr', null,
        el('td', { text: Fugo.fmtDateTime(a.created_at) }),
        el('td', { text: lotName(a.lot_id) }),
        el('td', { text: m.full_name || '—' }),
        el('td', null, m.phone ? el('a', { href: 'tel:' + m.phone, text: m.phone }) : '—'),
        el('td', { text: `${a.car_type} ${a.plate}` }),
        el('td', { text: Fugo.fmtDate(a.start_date) }),
        el('td', { text: a.note || '' }),
        el('td', null, el('span', { class: 'badge ' + sc, text: sl })),
        el('td', null, el('div', { class: 'row-actions' },
          a.status !== 'cancelled' ? el('button', { class: 'btn btn-line btn-sm', type: 'button', text: '處理', onclick: () => openApp(a) }) : null,
          a.status !== 'cancelled' ? el('button', { class: 'btn btn-blue btn-sm', type: 'button', text: '建立月租', onclick: () => appToRental(a) }) : null)));
    }));
  }
  $('#ap-filter').addEventListener('input', renderApps);

  function openApp(a) {
    editingApp = a;
    const m = memberById(a.user_id) || {};
    $('#ap-info').textContent = `${m.full_name || ''} ${m.phone || ''}｜${a.car_type} ${a.plate}`;
    $('#af-lot').replaceChildren(...lots.map((l) => el('option', { value: l.id, text: l.name + (l.active ? (l.allow_monthly === false ? '（月租走抽籤）' : '') : '（暫停）') })));
    $('#af-lot').value = a.lot_id;
    Fugo.hideMsg($('#af-msg'));
    $('#af-status').value = a.status === 'cancelled' ? 'pending' : a.status;
    $('#af-note').value = a.admin_note || '';
    $('#dlg-app').showModal();
  }
  $('#af-cancel').addEventListener('click', () => $('#dlg-app').close());
  $('#form-app').addEventListener('submit', async (e) => {
    e.preventDefault();
    const rec = { status: $('#af-status').value, admin_note: $('#af-note').value.trim() || null };
    const lot_id = Number($('#af-lot').value);
    if (lot_id && lot_id !== editingApp.lot_id) rec.lot_id = lot_id;   // 有改才送
    const { error } = await db().from('fugo_applications').update(rec).eq('id', editingApp.id);
    if (error) return Fugo.showMsg($('#af-msg'), 'err', Fugo.errText(error));
    $('#dlg-app').close();
    Fugo.toast('申請已更新');
    await loadApps();
    renderStats();
  });

  function appToRental(a) {
    const m = memberById(a.user_id) || {};
    const start = a.start_date && a.start_date > Fugo.today() ? a.start_date : Fugo.today();
    const end = new Date(start + 'T00:00:00');
    end.setMonth(end.getMonth() + 1);
    end.setDate(end.getDate() - 1);
    openRental(null, {
      lot_id: a.lot_id, tenant_name: m.full_name || '', phone: m.phone || '', plate: a.plate,
      start_date: start, end_date: end.toISOString().slice(0, 10), user_id: m.full_name ? a.user_id : '',
      note: a.note || '',
    });
  }

  // ── 會員 ──
  function renderMembers() {
    const q = $('#mb-search').value.trim().toLowerCase();
    const rows = members.filter((m) => !q || [m.full_name, m.phone, m.email].join(' ').toLowerCase().includes(q));
    const body = $('#mb-body');
    if (!rows.length) return body.replaceChildren(el('tr', null, el('td', { colspan: 6, class: 'empty', text: '沒有會員' })));
    body.replaceChildren(...rows.map((m) => el('tr', null,
      el('td', { text: m.full_name || '—' }),
      el('td', null, m.phone ? el('a', { href: 'tel:' + m.phone, text: m.phone }) : '—'),
      el('td', { text: m.email || '—' }),
      el('td', null, el('span', { class: 'badge ' + (m.full_name && m.phone ? 'b-ok' : 'b-warn'), text: m.full_name && m.phone ? '已填完整' : '未填完' })),
      el('td', { text: Fugo.fmtDateTime(m.created_at) }),
      el('td', null, el('button', { class: 'btn btn-line btn-sm', type: 'button', text: '編輯', onclick: () => openMember(m) })))));
  }
  $('#mb-search').addEventListener('input', renderMembers);

  // 編輯會員姓名與手機（會員自己填完後就鎖定，只有管理員能更正）
  let editingMember = null;
  function openMember(m) {
    editingMember = m;
    const row = (k, v) => [el('dt', { text: k }), el('dd', { text: v || '—' })];
    $('#mf-info').replaceChildren(...row('Email', m.email), ...row('加入時間', Fugo.fmtDateTime(m.created_at)));
    $('#mf-name').value = m.full_name || '';
    $('#mf-phone').value = m.phone || '';
    Fugo.hideMsg($('#mf-msg'));
    $('#dlg-member').showModal();
  }
  $('#mf-cancel').addEventListener('click', () => $('#dlg-member').close());
  $('#form-member').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!editingMember) return;
    const box = $('#mf-msg');
    const full_name = $('#mf-name').value.trim();
    const phone = Fugo.normalizePhone($('#mf-phone').value);
    if (!full_name) return Fugo.showMsg(box, 'err', '請填寫姓名');
    if (!Fugo.isTwMobile(phone)) return Fugo.showMsg(box, 'err', '請填寫正確的手機號碼（例：0912345678）');
    if (full_name === (editingMember.full_name || '') && phone === (editingMember.phone || '')) return $('#dlg-member').close();
    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = true;
    const { data, error } = await db().from('fugo_profiles').update({ full_name, phone }).eq('id', editingMember.id).select('id');
    btn.disabled = false;
    if (error) return Fugo.showMsg(box, 'err', Fugo.errText(error));
    if (!data || !data.length) return Fugo.showMsg(box, 'err', '沒有修改成功，請重新整理後再試');
    $('#dlg-member').close();
    Fugo.toast('會員資料已更新');
    await loadMembers();
    renderMembers();
  });

  // ── 停車場 ──
  function renderLots() {
    const body = $('#lt-body');
    if (!lots.length) return body.replaceChildren(el('tr', null, el('td', { colspan: 7, class: 'empty', text: '還沒有停車場' })));
    const svc = (l) => [l.allow_temp !== false && '臨停', '月租', l.allow_car !== false && '汽車', l.allow_moto && '機車'].filter(Boolean).join('・');
    body.replaceChildren(...lots.map((l) => el('tr', null,
      el('td', { text: l.name }),
      el('td', { text: (l.city || '') + (l.district || '') || '—' }),
      el('td', { text: l.address || '—' }),
      el('td', null, svc(l) || '—', l.active && l.allow_monthly === false ? el('div', null, el('span', { class: 'badge b-mute', text: '月租走抽籤' })) : null),
      el('td', null, l.lat != null && l.lng != null
        ? el('a', { href: Fugo.mapUrl(l.lat + ',' + l.lng), target: '_blank', rel: 'noopener noreferrer', text: '查看位置' })
        : el('span', { class: 'badge b-warn', text: '未設定' })),
      el('td', null, el('span', { class: 'badge ' + (l.active ? 'b-ok' : 'b-mute'), text: l.active ? '顯示中' : '暫停' })),
      el('td', null, el('button', { class: 'btn btn-line btn-sm', type: 'button', text: '編輯', onclick: () => openLot(l) })))));
  }
  function openLot(l) {
    editingLot = l || null;
    $('#lt-title').textContent = l ? '編輯停車場' : '新增停車場';
    $('#lf-name').value = l ? l.name : '';
    $('#lf-city').value = l ? l.city || '' : '台中市';
    $('#lf-district').value = l ? l.district || '' : '';
    $('#lf-addr').value = l ? l.address || '' : '';
    relocate = false;
    showWhere(l && l.lat != null && l.lng != null ? { lat: l.lat, lng: l.lng } : null, '目前地圖位置');
    $('#lf-map').value = l ? l.map_query || '' : '';
    $('#lf-hours').value = l ? l.hours || '' : '24 小時';
    $('#lf-rate').value = l ? l.rate || '' : '依現場公告';
    $('#lf-temp').checked = !l || l.allow_temp !== false;
    $('#lf-monthly').checked = !l || l.allow_monthly !== false;
    $('#lf-car').checked = !l || l.allow_car !== false;
    $('#lf-moto').checked = Boolean(l && l.allow_moto);
    $('#lf-feat').value = l ? l.features || '' : '';
    $('#lf-sort').value = l ? l.sort_order : lots.length + 1;
    $('#lf-active').value = !l || l.active ? '1' : '0';
    Fugo.hideMsg($('#lf-msg'));
    $('#dlg-lot').showModal();
  }
  let relocate = false;
  // 後台只填地址：儲存時自動換算成地圖位置（js/map.js 的 Fugo.geocode）
  function showWhere(pos, label) {
    const box = $('#lf-where');
    if (!pos) { box.classList.add('hidden'); box.replaceChildren(); return; }
    box.replaceChildren(el('span', { text: label + '：' }),
      el('a', { href: Fugo.mapUrl(pos.lat + ',' + pos.lng), target: '_blank', rel: 'noopener noreferrer', text: '在 Google 地圖上查看' }),
      el('button', { type: 'button', class: 'btn btn-line btn-sm relocate', text: '位置不對？儲存時依地址重新定位',
        onclick(e) { relocate = true; e.currentTarget.disabled = true; e.currentTarget.textContent = '儲存時會依地址重新定位'; } }));
    box.classList.remove('hidden');
  }
  // 從地址帶出城市、行政區，例：台中市西區英才路600號 → 台中市／西區
  function parseArea(addr) {
    const m = String(addr).replace(/^\d{3,6}\s*/, '').replace(/^臺/, '台').match(/^(\S{2,3}?[市縣])(\S{1,3}?[區鄉鎮市])/);
    return m ? { city: m[1], district: m[2] } : null;
  }
  $('#lf-addr').addEventListener('change', () => {
    const a = parseArea($('#lf-addr').value.trim());
    if (!a) return;
    $('#lf-city').value = a.city;
    $('#lf-district').value = a.district;
  });
  async function locate(addr) {
    const tries = [addr];
    if (/台/.test(addr)) tries.push(addr.replace(/台/g, '臺'));
    for (const q of tries) {
      const r = await Fugo.geocode(q);
      if (r) return r;
    }
    return null;
  }
  $('#lt-add').addEventListener('click', () => openLot(null));
  $('#lf-cancel').addEventListener('click', () => $('#dlg-lot').close());
  $('#form-lot').addEventListener('submit', async (e) => {
    e.preventDefault();
    const box = $('#lf-msg');
    const btn = e.submitter || $('#form-lot button[type=submit]');
    const rec = {
      name: $('#lf-name').value.trim(),
      city: $('#lf-city').value.trim(),
      district: $('#lf-district').value.trim(),
      address: $('#lf-addr').value.trim() || null,
      map_query: $('#lf-map').value.trim() || null,
      hours: $('#lf-hours').value.trim() || '24 小時',
      rate: $('#lf-rate').value.trim() || '依現場公告',
      allow_temp: $('#lf-temp').checked,
      allow_monthly: $('#lf-monthly').checked,
      allow_car: $('#lf-car').checked,
      allow_moto: $('#lf-moto').checked,
      features: $('#lf-feat').value.trim(),
      sort_order: parseInt($('#lf-sort').value, 10) || 0,
      active: $('#lf-active').value === '1',
    };
    if (!rec.name) return Fugo.showMsg(box, 'err', '請填停車場名稱');
    if (!rec.city || !rec.district) return Fugo.showMsg(box, 'err', '請填城市和行政區（網站用來分區搜尋）');
    if (!rec.address) return Fugo.showMsg(box, 'err', '請填停車場地址，網站會用地址找出地圖位置');
    if (!rec.allow_car && !rec.allow_moto) return Fugo.showMsg(box, 'err', '汽車、機車至少要勾一個');
    // 地址沒改且已有位置就沿用，否則重新找位置
    let found = null;
    if (editingLot && !relocate && editingLot.address === rec.address && editingLot.lat != null) {
      rec.lat = editingLot.lat; rec.lng = editingLot.lng;
    } else {
      Fugo.hideMsg(box);
      if (btn) { btn.disabled = true; btn.dataset.t = btn.textContent; btn.textContent = '找位置中…'; }
      found = await locate(rec.address);
      if (btn) { btn.disabled = false; btn.textContent = btn.dataset.t; }
      if (!found) return Fugo.showMsg(box, 'err', '找不到這個地址的位置，請確認有寫縣市、區、路名和門牌號碼，例：台中市西區英才路600號');
      rec.lat = Math.round(found.lat * 1e6) / 1e6;
      rec.lng = Math.round(found.lng * 1e6) / 1e6;
    }
    const q = editingLot ? db().from('fugo_lots').update(rec).eq('id', editingLot.id) : db().from('fugo_lots').insert(rec);
    const { error } = await q;
    if (error) return Fugo.showMsg(box, 'err', Fugo.errText(error));
    $('#dlg-lot').close();
    Fugo.toast(found ? '已儲存，地圖位置：' + found.label + '（可在列表點位置確認）' : '停車場已儲存，網站地圖會馬上更新');
    await loadLots();
    renderRentals();
    renderApps();
  });

  // ── 最新消息 ──
  const NEWS_CAT = { notice: '官方公告', guide: '服務指南', lottery: '抽籤公告' };
  let news = [];
  let editingNews = null;
  async function loadNews() {
    const { data, error } = await db().from('fugo_news').select('*').order('publish_date', { ascending: false }).order('id', { ascending: false });
    if (error) return Fugo.toast(Fugo.errText(error));
    news = data;
    renderNews();
  }
  function renderNews() {
    const body = $('#nw-body');
    if (!news.length) return body.replaceChildren(el('tr', null, el('td', { colspan: 5, class: 'empty', text: '還沒有消息' })));
    body.replaceChildren(...news.map((n) => el('tr', null,
      el('td', { text: n.publish_date }),
      el('td', null, el('span', { class: 'badge ' + (n.cat === 'lottery' ? 'b-bad' : n.cat === 'guide' ? 'b-warn' : 'b-blue'), text: NEWS_CAT[n.cat] || n.cat })),
      el('td', { text: n.title }),
      el('td', null, el('span', { class: 'badge ' + (n.published ? 'b-ok' : 'b-mute'), text: n.published ? '已發布' : '已下架' })),
      el('td', null, el('button', { class: 'btn btn-line btn-sm', type: 'button', text: '編輯', onclick: () => openNews(n) })))));
  }
  function openNews(n) {
    editingNews = n || null;
    $('#nw-title').textContent = n ? '編輯消息' : '新增消息';
    $('#nf-cat').value = n ? n.cat : 'notice';
    $('#nf-date').value = n ? n.publish_date : Fugo.today();
    $('#nf-head').value = n ? n.title : '';
    $('#nf-body').value = n ? n.body : '';
    $('#nf-pub').value = !n || n.published ? '1' : '0';
    $('#nf-del').classList.toggle('hidden', !n);
    Fugo.hideMsg($('#nf-msg'));
    $('#dlg-news').showModal();
  }
  $('#nw-add').addEventListener('click', () => openNews(null));
  $('#nf-cancel').addEventListener('click', () => $('#dlg-news').close());
  $('#nf-del').addEventListener('click', async () => {
    if (!editingNews || !confirm('確定要刪除「' + editingNews.title + '」？刪除後無法復原（只想暫時不顯示可改成「下架」）。')) return;
    const { error } = await db().from('fugo_news').delete().eq('id', editingNews.id);
    if (error) return Fugo.showMsg($('#nf-msg'), 'err', Fugo.errText(error));
    $('#dlg-news').close();
    Fugo.toast('消息已刪除');
    loadNews();
  });
  $('#form-news').addEventListener('submit', async (e) => {
    e.preventDefault();
    const box = $('#nf-msg');
    const rec = {
      cat: $('#nf-cat').value,
      publish_date: $('#nf-date').value,
      title: $('#nf-head').value.trim(),
      body: $('#nf-body').value.replace(/\r/g, '').trim(),
      published: $('#nf-pub').value === '1',
    };
    if (!NEWS_CAT[rec.cat]) return Fugo.showMsg(box, 'err', '請選分類');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.publish_date)) return Fugo.showMsg(box, 'err', '請選發布日期');
    if (!rec.title) return Fugo.showMsg(box, 'err', '請填標題');
    if (!rec.body) return Fugo.showMsg(box, 'err', '請填內容');
    const q = editingNews ? db().from('fugo_news').update(rec).eq('id', editingNews.id) : db().from('fugo_news').insert(rec);
    const { error } = await q;
    if (error) return Fugo.showMsg(box, 'err', Fugo.errText(error));
    $('#dlg-news').close();
    Fugo.toast(rec.published ? '消息已發布，網站馬上看得到' : '已存成下架狀態，網站不會顯示');
    loadNews();
  });

  // ── 抽籤活動 ──
  const ENTRY_STATUS = { registered: '已登記', won: '中籤', waitlist: '備取', lost: '未中籤' };
  const TICKET = { resident: '居民票', general: '一般票' };
  const lotNo = (id) => String(id).padStart(4, '0');
  // 居民票範圍圖
  const imgUrl = (path) => Fugo.cfg.SUPABASE_URL + '/storage/v1/object/public/fugo-lottery/' + path;
  const IMG_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  let imgPath = null, imgBlobUrl = null;
  function showImg(src) {
    $('#yf-img-box').classList.toggle('hidden', !src);
    if (src) $('#yf-img-prev').src = src; else $('#yf-img-prev').removeAttribute('src');
  }
  $('#yf-img').addEventListener('change', () => {
    const f = $('#yf-img').files[0];
    if (imgBlobUrl) { URL.revokeObjectURL(imgBlobUrl); imgBlobUrl = null; }
    if (!f) return showImg(imgPath ? imgUrl(imgPath) : '');
    if (!IMG_EXT[f.type]) { $('#yf-img').value = ''; return Fugo.showMsg($('#yf-msg'), 'err', '圖片請用 JPG、PNG 或 WebP 格式'); }
    if (f.size > 5 * 1024 * 1024) { $('#yf-img').value = ''; return Fugo.showMsg($('#yf-msg'), 'err', '圖片請小於 5MB'); }
    imgBlobUrl = URL.createObjectURL(f);
    showImg(imgBlobUrl);
  });
  $('#yf-img-del').addEventListener('click', () => { $('#yf-img').value = ''; imgPath = null; showImg(''); });
  // 抽籤辦法 PDF：路徑是 assets/… 表示放在網站裡，其他是上傳到儲存空間的檔案
  const pdfUrl = (path) => (/^assets\//.test(path) ? path : imgUrl(path));
  let pdfPath = null;
  function showPdf() {
    $('#yf-pdf-box').classList.toggle('hidden', !pdfPath);
    if (pdfPath) $('#yf-pdf-link').href = pdfUrl(pdfPath); else $('#yf-pdf-link').removeAttribute('href');
  }
  $('#yf-pdf').addEventListener('change', () => {
    const f = $('#yf-pdf').files[0];
    if (!f) return;
    if (f.type !== 'application/pdf') { $('#yf-pdf').value = ''; return Fugo.showMsg($('#yf-msg'), 'err', '抽籤辦法請上傳 PDF 檔'); }
    if (f.size > 10 * 1024 * 1024) { $('#yf-pdf').value = ''; return Fugo.showMsg($('#yf-msg'), 'err', 'PDF 請小於 10MB'); }
  });
  $('#yf-pdf-del').addEventListener('click', () => { $('#yf-pdf').value = ''; pdfPath = null; showPdf(); });
  let lotteries = [], lotteryCounts = {}, editingLottery = null, entriesOf = null, entries = [];
  // 後台輸入的時間一律當作台灣時間
  const toLocalInput = (iso) => {
    if (!iso) return '';
    const p = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(iso)).forEach((x) => { p[x.type] = x.value; });
    return `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
  };
  const fromLocalInput = (v) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) ? v.slice(0, 16) + ':00+08:00' : null);
  const twTime = (iso) => new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const lotteryPhase = (l) => {
    if (!l.published) return ['已下架', 'b-mute'];
    const now = Date.now();
    if (now < new Date(l.reg_start).getTime()) return ['即將開始', 'b-blue'];
    if (now > new Date(l.reg_end).getTime()) return ['已截止', 'b-warn'];
    return ['登記中', 'b-ok'];
  };
  async function loadLotteries() {
    const [res, cnt] = await Promise.all([
      db().from('fugo_lotteries').select('*').order('reg_end', { ascending: false }).order('id', { ascending: false }),
      db().from('fugo_lottery_entries').select('lottery_id'),
    ]);
    if (res.error) return Fugo.toast(Fugo.errText(res.error));
    lotteries = res.data;
    lotteryCounts = {};
    (cnt.data || []).forEach((e) => { lotteryCounts[e.lottery_id] = (lotteryCounts[e.lottery_id] || 0) + 1; });
    renderLotteries();
  }
  function renderLotteries() {
    const body = $('#ly-body');
    if (!lotteries.length) return body.replaceChildren(el('tr', null, el('td', { colspan: 7, class: 'empty', text: '還沒有抽籤活動' })));
    body.replaceChildren(...lotteries.map((l) => {
      const ph = lotteryPhase(l);
      return el('tr', null,
        el('td', null, twTime(l.reg_start), el('br'), '～ ' + twTime(l.reg_end)),
        el('td', { text: l.place }),
        el('td', { text: l.title }),
        el('td', { text: l.car_type }),
        el('td', { text: String(lotteryCounts[l.id] || 0) + (l.quota ? ' / ' + l.quota : '') }),
        el('td', null, el('span', { class: 'badge ' + ph[1], text: ph[0] })),
        el('td', null,
          el('button', { class: 'btn btn-line btn-sm', type: 'button', text: '編輯', onclick: () => openLottery(l) }), ' ',
          el('button', { class: 'btn btn-line btn-sm', type: 'button', text: '名單', onclick: () => openEntries(l) })));
    }));
  }
  function openLottery(l) {
    editingLottery = l || null;
    $('#ly-title').textContent = l ? '編輯抽籤活動' : '新增抽籤活動';
    $('#yf-lot').replaceChildren(el('option', { value: '', text: '（不指定）' }), ...lots.map((x) => el('option', { value: x.id, text: x.name })));
    $('#yf-lot').value = l && l.lot_id ? String(l.lot_id) : '';
    $('#yf-head').value = l ? l.title : '';
    $('#yf-type').value = l ? l.car_type : '汽車';
    $('#yf-place').value = l ? l.place : '';
    $('#yf-qres').value = l && l.quota_resident !== null ? l.quota_resident : '';
    $('#yf-qgen').value = l && l.quota_general !== null ? l.quota_general : (l && l.quota ? l.quota : '');
    $('#yf-city').value = l ? l.city || '' : '';
    $('#yf-district').value = l ? l.district || '' : '';
    $('#yf-start').value = l ? toLocalInput(l.reg_start) : '';
    $('#yf-end').value = l ? toLocalInput(l.reg_end) : '';
    [['summary', 'summary'], ['regplace', 'reg_place'], ['draw', 'draw_info'], ['discount', 'discount'], ['fee', 'fee'], ['contact', 'contact'], ['result', 'result'], ['rules', 'rules']]
      .forEach(([id, col]) => { $('#yf-' + id).value = l ? l[col] || '' : ''; });
    $('#yf-pub').value = !l || l.published ? '1' : '0';
    $('#yf-rstart').value = l ? l.rent_start || '' : '';
    $('#yf-rend').value = l ? l.rent_end || '' : '';
    $('#yf-rfee').value = l && l.rent_fee != null ? l.rent_fee : '';
    $('#yf-img').value = '';
    imgPath = l ? l.resident_image || null : null;
    showImg(imgPath ? imgUrl(imgPath) : '');
    $('#yf-pdf').value = '';
    pdfPath = l ? l.rules_pdf || null : null;
    showPdf();
    $('#yf-del').classList.toggle('hidden', !l);
    Fugo.hideMsg($('#yf-msg'));
    $('#dlg-lottery').showModal();
  }
  $('#ly-add').addEventListener('click', () => openLottery(null));
  $('#yf-cancel').addEventListener('click', () => $('#dlg-lottery').close());
  // 選了停車場就帶入地點（已填的不蓋掉）
  $('#yf-lot').addEventListener('change', () => {
    const x = lots.find((o) => String(o.id) === $('#yf-lot').value);
    if (!x) return;
    if (!$('#yf-place').value.trim()) $('#yf-place').value = x.name;
    const m = /^(.{2,3}[市縣])(.{1,4}?[區鄉鎮市])/.exec(x.address || '');
    if (m && !$('#yf-city').value.trim()) $('#yf-city').value = m[1];
    if (m && !$('#yf-district').value.trim()) $('#yf-district').value = m[2];
  });
  $('#yf-del').addEventListener('click', async () => {
    if (!editingLottery) return;
    const n = lotteryCounts[editingLottery.id] || 0;
    if (!confirm('確定要刪除「' + editingLottery.title + '」？' + (n ? '這場活動的 ' + n + ' 筆登記也會一起刪除。' : '') + '刪除後無法復原（只想暫時不顯示可改成「下架」）。')) return;
    const { error } = await db().from('fugo_lotteries').delete().eq('id', editingLottery.id);
    if (error) return Fugo.showMsg($('#yf-msg'), 'err', Fugo.errText(error));
    $('#dlg-lottery').close();
    Fugo.toast('抽籤活動已刪除');
    loadLotteries();
  });
  $('#form-lottery').addEventListener('submit', async (e) => {
    e.preventDefault();
    const box = $('#yf-msg');
    const txt = (id) => $('#yf-' + id).value.replace(/\r/g, '').trim() || null;
    const num = (id) => { const v = $('#yf-' + id).value.trim(); return v === '' ? null : Number(v); };
    const qres = num('qres'), qgen = num('qgen');
    const rec = {
      title: $('#yf-head').value.trim(),
      lot_id: $('#yf-lot').value ? Number($('#yf-lot').value) : null,
      car_type: $('#yf-type').value,
      place: $('#yf-place').value.trim(),
      quota_resident: qres, quota_general: qgen,
      quota: (qres || 0) + (qgen || 0) || null,
      city: txt('city'), district: txt('district'),
      reg_start: fromLocalInput($('#yf-start').value),
      reg_end: fromLocalInput($('#yf-end').value),
      summary: txt('summary'), reg_place: txt('regplace'), draw_info: txt('draw'), discount: txt('discount'),
      fee: txt('fee'), contact: txt('contact'), result: txt('result'), rules: txt('rules'),
      rent_start: $('#yf-rstart').value || null, rent_end: $('#yf-rend').value || null, rent_fee: num('rfee'),
      published: $('#yf-pub').value === '1',
      updated_at: new Date().toISOString(),
    };
    if (!rec.title) return Fugo.showMsg(box, 'err', '請填標題');
    if (!rec.place) return Fugo.showMsg(box, 'err', '請填地點名稱');
    if (!rec.reg_start || !rec.reg_end) return Fugo.showMsg(box, 'err', '請選登記開始與截止時間');
    if (rec.rent_start && rec.rent_end && rec.rent_end < rec.rent_start) return Fugo.showMsg(box, 'err', '月租結束日不能早於起始日');
    if (new Date(rec.reg_end) <= new Date(rec.reg_start)) return Fugo.showMsg(box, 'err', '登記截止時間要晚於開始時間');
    if ([qres, qgen].some((q) => q !== null && !(Number.isInteger(q) && q >= 0 && q <= 9999))) return Fugo.showMsg(box, 'err', '名額請填 0～9999 的整數');
    // 有選新圖就先上傳
    const file = $('#yf-img').files[0];
    const oldPath = editingLottery ? editingLottery.resident_image : null;
    if (file) {
      const path = 'resident/' + Date.now() + '-' + Math.random().toString(36).slice(2, 10) + '.' + IMG_EXT[file.type];
      const up = await db().storage.from('fugo-lottery').upload(path, file, { contentType: file.type, cacheControl: '31536000' });
      if (up.error) return Fugo.showMsg(box, 'err', '圖片上傳失敗：' + Fugo.errText(up.error));
      imgPath = path;
    }
    rec.resident_image = imgPath;
    // 有選新的 PDF 就上傳
    const pdfFile = $('#yf-pdf').files[0];
    const oldPdf = editingLottery ? editingLottery.rules_pdf : null;
    if (pdfFile) {
      const path = 'rules/' + Date.now() + '-' + Math.random().toString(36).slice(2, 10) + '.pdf';
      const up = await db().storage.from('fugo-lottery').upload(path, pdfFile, { contentType: 'application/pdf', cacheControl: '3600' });
      if (up.error) return Fugo.showMsg(box, 'err', 'PDF 上傳失敗：' + Fugo.errText(up.error));
      pdfPath = path;
    }
    rec.rules_pdf = pdfPath;
    const q = editingLottery ? db().from('fugo_lotteries').update(rec).eq('id', editingLottery.id) : db().from('fugo_lotteries').insert(rec);
    const { error } = await q;
    if (error) return Fugo.showMsg(box, 'err', Fugo.errText(error));
    if (oldPath && oldPath !== imgPath) db().storage.from('fugo-lottery').remove([oldPath]).catch(() => {});   // 舊圖用不到了
    if (oldPdf && oldPdf !== pdfPath && !/^assets\//.test(oldPdf)) db().storage.from('fugo-lottery').remove([oldPdf]).catch(() => {});
    $('#dlg-lottery').close();
    Fugo.toast(rec.published ? '抽籤活動已發布，網站馬上看得到' : '已存成下架狀態，網站不會顯示');
    loadLotteries();
  });

  async function openEntries(l) {
    entriesOf = l;
    $('#le-title').textContent = '登記名單｜' + l.title;
    Fugo.hideMsg($('#le-msg'));
    $('#le-body').replaceChildren(el('tr', null, el('td', { colspan: 7, class: 'empty', text: '載入中…' })));
    $('#dlg-entries').showModal();
    try {
      entries = await fetchAll(() => db().from('fugo_lottery_entries').select('*').eq('lottery_id', l.id).order('no'));
    } catch (err) {
      entries = [];
      Fugo.showMsg($('#le-msg'), 'err', Fugo.errText(err));
    }
    renderEntries();
  }
  function renderEntries() {
    const body = $('#le-body');
    if (!entries.length) return body.replaceChildren(el('tr', null, el('td', { colspan: 7, class: 'empty', text: '還沒有人登記' })));
    body.replaceChildren(...entries.map((en) => {
      const m = memberById(en.user_id) || {};
      const sel = el('select', { 'aria-label': '結果' }, Object.entries(ENTRY_STATUS).map(([k, v]) => el('option', { value: k, text: v })));
      sel.value = en.status;
      sel.addEventListener('change', async () => {
        const { error } = await db().from('fugo_lottery_entries').update({ status: sel.value }).eq('id', en.id);
        if (error) { sel.value = en.status; return Fugo.showMsg($('#le-msg'), 'err', Fugo.errText(error)); }
        const was = en.status;
        en.status = sel.value;
        if (en.status === 'won' || was === 'won') loadRentals().catch(() => {});   // 中籤會自動建立／收回月租資料
        Fugo.toast('已更新：' + (m.full_name || en.plate) + ' → ' + ENTRY_STATUS[en.status]);
      });
      return el('tr', null,
        el('td', { text: lotNo(en.no) }),
        el('td', { text: TICKET[en.ticket] || en.ticket }),
        el('td', { text: m.full_name || '—' }),
        el('td', { text: m.phone || '—' }),
        el('td', { text: en.plate }),
        el('td', { text: twTime(en.created_at) }),
        el('td', null, sel));
    }));
  }
  $('#le-close').addEventListener('click', () => { $('#dlg-entries').close(); loadLotteries(); });
  $('#le-notify').addEventListener('click', async () => {
    if (!entriesOf) return;
    const n = entries.filter((e) => e.status === 'won').length;
    if (!n) return Fugo.showMsg($('#le-msg'), 'err', '還沒有標成「中籤」的人。');
    if (!confirm('要發 LINE 通知這場活動 ' + n + ' 位中籤（正取）的會員嗎？已經通知過的不會重複發。')) return;
    const btn = $('#le-notify');
    btn.disabled = true;
    const res = await notifyMembers({ kind: 'won', lottery_id: entriesOf.id });
    btn.disabled = false;
    Fugo.showMsg($('#le-msg'), res.ok ? 'ok' : 'err', res.text);
  });
  $('#le-export').addEventListener('click', () => {
    if (!entriesOf) return;
    download(`抽籤登記名單_${entriesOf.place}_${Fugo.today()}.csv`, ['籤號', '票種', '姓名', '手機', 'Email', '車牌', '登記時間', '結果'],
      entries.map((en) => {
        const m = memberById(en.user_id) || {};
        return [lotNo(en.no), TICKET[en.ticket] || en.ticket, m.full_name, m.phone, m.email, en.plate, twTime(en.created_at), ENTRY_STATUS[en.status] || en.status];
      }));
  });

  // ── 合作洽詢 ──
  const IQ_KIND = { land: '土地出租', manage: '停車場委託經營', facility: '商場・大樓附設停車場', other: '其他合作' };
  const IQ_STATUS = { new: ['新洽詢', 'b-warn'], contacted: ['已聯絡', 'b-blue'], done: ['已成立', 'b-ok'], closed: ['已結案', 'b-mute'] };
  let inquiries = [];
  let editingInquiry = null;
  async function loadInquiries() {
    const { data, error } = await db().from('fugo_inquiries').select('*').order('created_at', { ascending: false }).limit(500);
    if (error) return Fugo.toast(Fugo.errText(error));
    inquiries = data;
    const body = $('#iq-body');
    if (!inquiries.length) return body.replaceChildren(el('tr', null, el('td', { colspan: 7, class: 'empty', text: '還沒有合作洽詢' })));
    body.replaceChildren(...inquiries.map((q) => {
      const st = IQ_STATUS[q.status] || [q.status, 'b-mute'];
      return el('tr', null,
        el('td', { text: Fugo.fmtDateTime(q.created_at) }),
        el('td', { text: IQ_KIND[q.kind] || q.kind }),
        el('td', { text: q.name }),
        el('td', null, el('a', { href: 'tel:' + q.phone, text: q.phone })),
        el('td', { text: q.location }),
        el('td', null, el('span', { class: 'badge ' + st[1], text: st[0] })),
        el('td', null, el('button', { class: 'btn btn-line btn-sm', type: 'button', text: '處理', onclick: () => openInquiry(q) })));
    }));
  }
  function openInquiry(q) {
    editingInquiry = q;
    const row = (k, v) => [el('dt', { text: k }), el('dd', { text: v || '—' })];
    $('#qf-info').replaceChildren(
      ...row('時間', Fugo.fmtDateTime(q.created_at)), ...row('合作方式', IQ_KIND[q.kind] || q.kind),
      ...row('聯絡人', q.name), ...row('電話', q.phone), ...row('Email', q.email),
      ...row('場地位置', q.location), ...row('面積／車位', q.area), ...row('說明', q.message));
    $('#qf-status').value = q.status;
    $('#qf-note').value = q.admin_note || '';
    Fugo.hideMsg($('#qf-msg'));
    $('#dlg-inquiry').showModal();
  }
  $('#qf-cancel').addEventListener('click', () => $('#dlg-inquiry').close());
  $('#qf-del').addEventListener('click', async () => {
    if (!editingInquiry || !confirm('確定要刪除「' + editingInquiry.name + '」的洽詢？刪除後無法復原。')) return;
    const { error } = await db().from('fugo_inquiries').delete().eq('id', editingInquiry.id);
    if (error) return Fugo.showMsg($('#qf-msg'), 'err', Fugo.errText(error));
    $('#dlg-inquiry').close();
    Fugo.toast('洽詢已刪除');
    loadInquiries();
  });
  $('#form-inquiry-admin').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error } = await db().from('fugo_inquiries').update({ status: $('#qf-status').value, admin_note: $('#qf-note').value.trim() }).eq('id', editingInquiry.id);
    if (error) return Fugo.showMsg($('#qf-msg'), 'err', Fugo.errText(error));
    $('#dlg-inquiry').close();
    Fugo.toast('已儲存');
    loadInquiries();
  });

  // ── 操作紀錄 ──
  const TABLE_NAMES = { fugo_rentals: '月租資料', fugo_applications: '月租申請', fugo_lots: '停車場', fugo_news: '最新消息', fugo_profiles: '會員資料', fugo_admins: '管理員名單', fugo_inquiries: '合作洽詢' };
  const ACTIONS = { INSERT: ['新增', 'b-ok'], UPDATE: ['修改', 'b-blue'], DELETE: ['刪除', 'b-bad'] };
  const SKIP = ['updated_at', 'created_at'];
  function auditSummary(a) {
    const o = a.old_data || {}, n = a.new_data || {};
    const d = a.action === 'DELETE' ? o : n;
    const who = d.tenant_name || d.full_name || d.name || d.email || d.plate || '';
    if (a.action !== 'UPDATE') return who;
    const changed = Object.keys(n).filter((k) => !SKIP.includes(k) && JSON.stringify(n[k]) !== JSON.stringify(o[k]));
    return (who ? who + '：' : '') + changed.map((k) => `${k} ${o[k] ?? '—'} → ${n[k] ?? '—'}`).join('；');
  }
  async function loadAudit() {
    const body = $('#au-body');
    const { data, error } = await db().from('fugo_audit_log').select('*').order('at', { ascending: false }).limit(200);
    if (error) return body.replaceChildren(el('tr', null, el('td', { colspan: 5, class: 'empty', text: Fugo.errText(error) })));
    if (!data.length) return body.replaceChildren(el('tr', null, el('td', { colspan: 5, class: 'empty', text: '還沒有紀錄' })));
    body.replaceChildren(...data.map((a) => {
      const [al, ac] = ACTIONS[a.action] || [a.action, 'b-mute'];
      return el('tr', null,
        el('td', { text: Fugo.fmtDateTime(a.at) }),
        el('td', { text: a.actor_email || (a.actor ? '會員' : '系統') }),
        el('td', { text: TABLE_NAMES[a.table_name] || a.table_name }),
        el('td', null, el('span', { class: 'badge ' + ac, text: al })),
        el('td', { text: auditSummary(a) }));
    }));
  }

  // ── CSV 匯出（防止 Excel 公式注入） ──
  function csvCell(v) {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function download(name, header, rows) {
    const csv = '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = el('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  $('#rt-export').addEventListener('click', () => {
    download(`富格月租資料_${Fugo.today()}.csv`,
      ['停車場', '車位', '租戶', '電話', '車牌', '月租金', '起租日', '到期日', '已繳至', '繳費狀態', '租約狀態', '備註'],
      filteredRentals().map((r) => [lotName(r.lot_id), r.space_no, r.tenant_name, r.phone, r.plate, r.monthly_fee, r.start_date, r.end_date, r.paid_until,
        (PAY[r.payment_status] || [r.payment_status])[0], r.status === 'active' ? '有效中' : '已結束', r.note]));
  });
  $('#mb-export').addEventListener('click', () => {
    download(`富格會員_${Fugo.today()}.csv`, ['姓名', '手機', 'Email', '加入時間'],
      members.map((m) => [m.full_name, m.phone, m.email, Fugo.fmtDateTime(m.created_at)]));
  });

  init();
})();
