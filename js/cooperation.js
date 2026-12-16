// 富格停車 — 合作洽詢表單（cooperation.html）
(function () {
  'use strict';
  const { $ } = Fugo;
  const form = $('#form-inquiry');
  const msg = $('#iq-msg');
  const btn = form.querySelector('button[type="submit"]');
  const show = (kind, text) => { Fugo.showMsg(msg, kind, text); msg.scrollIntoView({ behavior: 'smooth', block: 'center' }); };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = (id) => $(id).value.trim();
    const phone = v('#iq-phone').replace(/[\s\-()]/g, '');
    const email = v('#iq-email');
    if (!v('#iq-name')) return show('err', '請填寫聯絡人姓名');
    if (!/^\+?\d{6,15}$/.test(phone)) return show('err', '請填寫正確的聯絡電話（例：0912345678 或 0423456789）');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return show('err', 'Email 格式不正確');
    if (!v('#iq-location')) return show('err', '請填寫場地位置');
    if (!$('#iq-agree').checked) return show('err', '請勾選同意隱私權政策');
    if (!Fugo.ready) return show('info', '線上表單暫時無法使用，請直接撥打客服專線 0800-899-969。');
    // 給機器人填的隱藏欄位：有填就當作送出成功，但不寫入
    if ($('#iq-web').value) { form.reset(); return show('ok', '已收到您的洽詢，我們會盡快與您聯絡。'); }

    btn.disabled = true;
    const { error } = await Fugo.client.rpc('fugo_submit_inquiry', {
      p_kind: $('#iq-kind').value, p_name: v('#iq-name'), p_phone: phone, p_email: email,
      p_location: v('#iq-location'), p_area: v('#iq-area'), p_message: v('#iq-message'),
    });
    btn.disabled = false;
    if (error) {
      const m = String(error.message || '');
      if (/inquiry_busy/.test(m)) return show('err', '目前洽詢量較多，請稍後再試，或直接撥打客服專線 0800-899-969。');
      if (/inquiry_invalid/.test(m)) return show('err', '資料格式有誤，請檢查後再送出。');
      return show('err', Fugo.errText(error));
    }
    form.reset();
    show('ok', '已收到您的洽詢，我們會盡快由專人與您聯絡。');
  });
})();
