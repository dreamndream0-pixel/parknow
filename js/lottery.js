// 富格停車 — 月租抽籤登記（活動列表、活動詳情、會員登記）
// 資料來自後台（Supabase fugo_lotteries）；誰能登記、何時能登記由資料庫規則把關。
(function () {
  'use strict';
  const { el, $ } = Fugo;
  const root = $('#lottery-root');
  const params = new URLSearchParams(location.search);
  const wantId = /^\d{1,9}$/.test(params.get('id') || '') ? Number(params.get('id')) : null;
  const STATUS = { registered: '已登記，等待抽籤', won: '中籤', waitlist: '備取', lost: '未中籤' };
  const TICKET = { resident: '居民票', general: '一般票' };
  // 換掉內容；空的項目（null）直接略過，不然瀏覽器會把它印成「null」
  const fill = (node, ...kids) => node.replaceChildren(...kids.filter((k) => k != null && k !== false));
  const lotNo = (id) => String(id).padStart(4, '0');
  const imgUrl = (path) => Fugo.cfg.SUPABASE_URL + '/storage/v1/object/public/fugo-lottery/' + path;
  let filter = 'open';
  const quotaText = (l) => {
    const parts = [];
    if (l.quota_general) parts.push('一般票 ' + l.quota_general + ' 位');
    if (l.quota_resident) parts.push('居民票 ' + l.quota_resident + ' 位');
    return parts.length ? parts.join('、') : (l.quota ? '名額 ' + l.quota + ' 位' : '');
  };
  // 這場活動開放哪些票種（居民票名額有填才開放居民票）
  const ticketsOf = (l) => (l.quota_resident ? ['general', 'resident'] : ['general']).filter((t) => t !== 'general' || l.quota_general !== 0 || !l.quota_resident);

  // 個資告知（依個人資料保護法第 8 條）
  const PRIVACY = [
    ['蒐集目的', '辦理月租車位抽籤登記、確認登記人身分、公告登記與抽籤結果、中籤後的簽約繳費通知與聯繫。'],
    ['蒐集的資料', '姓名、手機號碼、車牌號碼、票種。'],
    ['利用期間、地區、對象及方式', '期間為本次抽籤活動辦理期間及後續月租契約存續期間；地區為台灣；僅供富格停車辦理抽籤與月租管理使用，除下一點「經營廠商更換時的資料移轉」外，不提供給無關的第三人。'],
    ['公開登記名單', '為了公開、公平，登記名單與抽籤結果會公布在本頁，但只顯示遮罩後的資料：姓名隱藏中間字、手機隱藏中間四碼、車牌只留前後 2 碼。'],
    ['經營廠商更換時的資料移轉', '本停車場為公有停車場委託經營。為了在經營廠商更換時保留您後續的月票權利，您同意本公司將您的月票名單資料（姓名、手機號碼、車牌號碼、票種與月票期間）移轉給主管機關與新得標廠商，供其接續辦理月票業務。移轉後如有車格、費用或其他異動，依後續公告為準。'],
    ['您的權利', '您可以向客服申請查詢、閱覽、複製、補充或更正、停止蒐集處理利用、刪除您的個人資料；登記期間內也可以在會員中心自行取消登記。'],
    ['不提供的影響', '您可以自由決定是否提供；若不提供或資料不實，將無法參加抽籤，或可能被取消資格。'],
  ];

  const fmt = (d) => new Date(d).toLocaleString('zh-TW', {
    timeZone: 'Asia/Taipei', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  const phase = (l) => {
    const now = Date.now();
    if (now < new Date(l.reg_start).getTime()) return 'soon';
    if (now > new Date(l.reg_end).getTime()) return 'closed';
    return 'open';
  };
  const PHASE = { open: ['開放登記中', 'lt-open'], soon: ['即將開始', 'lt-soon'], closed: ['登記已截止', 'lt-closed'] };
  const lines = (text) => String(text || '').split('\n').map((s) => s.trim()).filter(Boolean).map((s) => el('p', { text: s }));
  const note = (text, cls) => el('p', { class: 'lt-note' + (cls ? ' ' + cls : ''), text });

  function errText(err) {
    const m = String((err && err.message) || '');
    if (/lottery_id_user_id/.test(m)) return '您已經登記過這場抽籤';
    if (/lottery_id_plate/.test(m)) return '這個車牌已經登記過這場抽籤';
    if (/row-level security/i.test(m)) return '目前無法登記：可能已超過登記期間，或會員資料尚未填寫完整';
    return Fugo.errText(err);
  }

  // ── 列表 ──
  function card(l, count) {
    const p = phase(l);
    return el('li', null,
      el('a', { class: 'lt-card', href: 'lottery.html?id=' + l.id },
        el('span', { class: 'lt-area' }, el('span', { text: l.city || '' }), el('strong', { text: l.district || '' })),
        el('span', { class: 'lt-main' },
          el('span', { class: 'lt-top' },
            el('strong', { class: 'lt-place', text: l.place }),
            el('span', { class: 'lt-badge ' + PHASE[p][1], text: PHASE[p][0] }),
            el('span', { class: 'lt-badge lt-type', text: l.car_type })),
          el('span', { class: 'lt-title', text: l.title }),
          el('span', { class: 'lt-when', text: '登記期間：' + fmt(l.reg_start) + ' ～ ' + fmt(l.reg_end) }),
          count ? el('span', { class: 'lt-when', text: '目前登記 ' + count + ' 人' + (quotaText(l) ? '・' + quotaText(l) : '') }) : null),
        el('span', { class: 'lt-go' }, '查看詳情', Fugo.icon('chev-r'))));
  }

  // 地區篩選：城市、行政區，預設「全部」
  let fCity = '', fDist = '';
  function areaFilter(all, redraw) {
    const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    const cities = uniq(all.map((l) => l.city));
    if (fCity && !cities.includes(fCity)) fCity = '';
    const dists = uniq(all.filter((l) => !fCity || l.city === fCity).map((l) => l.district));
    if (fDist && !dists.includes(fDist)) fDist = '';
    const sel = (label, value, items, all0, set) => {
      const node = el('select', { 'aria-label': label },
        el('option', { value: '', text: all0 }), items.map((t) => el('option', { value: t, text: t })));
      node.value = value;
      node.addEventListener('change', () => { set(node.value); redraw(); });
      return node;
    };
    return el('div', { class: 'area-filter' },
      el('span', { class: 'area-filter-label', text: '地區' }),
      sel('城市', fCity, cities, '全部縣市', (v) => { fCity = v; fDist = ''; }),
      sel('行政區', fDist, dists, '全部地區', (v) => { fDist = v; }));
  }

  function renderList(all, counts) {
    const tabs = [['open', '開放登記中'], ['soon', '即將開始'], ['closed', '已截止']];
    const bar = el('div', { class: 'tabs3 lt-tabs', role: 'tablist', 'aria-label': '抽籤活動狀態' },
      tabs.map(([k, label]) => el('button', {
        type: 'button', role: 'tab', class: filter === k ? 'on' : null, 'aria-selected': String(filter === k), text: label,
        onclick: () => { filter = k; renderList(all, counts); },
      })));
    const inArea = (l) => (!fCity || l.city === fCity) && (!fDist || l.district === fDist);
    const areaBar = areaFilter(all, () => renderList(all, counts));
    const shown = all.filter((l) => phase(l) === filter && inArea(l))
      .sort((a, b) => (filter === 'closed' ? new Date(b.reg_end) - new Date(a.reg_end) : new Date(a.reg_end) - new Date(b.reg_end)));
    const openN = all.filter((l) => phase(l) === 'open' && inArea(l)).length;
    fill(root, 
      el('h1', { class: 'bar-title', text: '抽籤登記' }),
      el('p', { class: 'lt-lead', text: '月租車位登記人數超過車位數時，以公開抽籤決定。請在登記期間內完成線上登記。' }),
      bar,
      areaBar,
      el('p', { class: 'lt-count', text: (fDist || fCity ? (fCity + fDist) + ' ' : '') + '目前共有 ' + openN + ' 項開放中的抽籤活動' }),
      shown.length
        ? el('ul', { class: 'lt-list' }, shown.map((l) => card(l, counts[l.id])))
        : el('p', { class: 'lt-empty', text: filter === 'open' ? '目前沒有開放登記的抽籤活動。' : filter === 'soon' ? '目前沒有即將開始的抽籤活動。' : '還沒有已截止的抽籤活動。' }));
  }

  // ── 詳情 ──
  async function renderDetail(l, count) {
    const p = phase(l);
    document.title = l.title + '｜富格停車';
    // 搜尋引擎用：每場活動有自己的標準網址與描述，才能被單獨搜尋到
    const pageUrl = 'https://fugoparking.com/lottery.html?id=' + l.id;
    const pageDesc = [l.title, '登記期間 ' + fmt(l.reg_start) + '～' + fmt(l.reg_end), quotaText(l), String(l.fee || '').replace(/\s*\n\s*/g, '、'), '富格停車線上抽籤登記，客服 0800-899-969。']
      .filter(Boolean).join('｜').slice(0, 160);
    const setMeta = (sel, attrs) => {
      let m = document.head.querySelector(sel);
      if (!m) { m = document.createElement(attrs.rel ? 'link' : 'meta'); document.head.append(m); }
      Object.entries(attrs).forEach(([k, v]) => m.setAttribute(k, v));
    };
    setMeta('meta[name="description"]', { name: 'description', content: pageDesc });
    setMeta('link[rel="canonical"]', { rel: 'canonical', href: pageUrl });
    setMeta('meta[property="og:url"]', { property: 'og:url', content: pageUrl });
    setMeta('meta[property="og:title"]', { property: 'og:title', content: l.title + '｜富格停車' });
    setMeta('meta[property="og:description"]', { property: 'og:description', content: pageDesc });
    // 結構化資料：麵包屑＋這場登記活動（給搜尋引擎看的加值資訊）
    const ld = document.getElementById('ld-page');
    if (ld) {
      const SITE = 'https://fugoparking.com/';
      const fees = String(l.fee || '').match(/[\d,]{3,}/g) || [];
      const price = l.rent_fee || (fees.length ? Number(fees[0].replace(/,/g, '')) : null);
      ld.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'BreadcrumbList', itemListElement: [
            { '@type': 'ListItem', position: 1, name: '富格停車', item: SITE },
            { '@type': 'ListItem', position: 2, name: '抽籤登記', item: SITE + 'lottery.html' },
            { '@type': 'ListItem', position: 3, name: l.place, item: pageUrl }] },
          Object.assign({
            '@type': 'Event', '@id': pageUrl + '#event', name: l.title, url: pageUrl, description: pageDesc,
            startDate: l.reg_start, endDate: l.reg_end,
            eventStatus: 'https://schema.org/EventScheduled',
            eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode',
            location: { '@type': 'VirtualLocation', url: pageUrl },
            image: SITE + 'assets/hero-entrance.jpg',
            organizer: { '@type': 'Organization', '@id': SITE + '#org', name: '富格停車 FUGO PARKING', url: SITE },
            about: { '@type': 'ParkingFacility', name: l.place, address: { '@type': 'PostalAddress', addressLocality: l.district || '', addressRegion: l.city || '', addressCountry: 'TW' } },
          }, price ? { offers: { '@type': 'Offer', price: String(price), priceCurrency: 'TWD', url: pageUrl, availability: p === 'open' ? 'https://schema.org/InStock' : p === 'soon' ? 'https://schema.org/PreOrder' : 'https://schema.org/SoldOut', validFrom: l.reg_start, description: '月租費（每月）' } } : {})],
      });
    }
    const box = el('div', { class: 'lt-reg', id: 'lt-reg' }, note('載入中…'));
    const secs = secsOf(l);
    fill(root, 
      el('p', { class: 'lt-crumb' }, el('a', { href: 'lottery.html', text: '抽籤登記' }), ' ／ ', l.place),
      el('h1', { class: 'bar-title', text: l.title }),
      el('p', { class: 'lt-tags' },
        el('span', { class: 'lt-badge ' + PHASE[p][1], text: PHASE[p][0] }),
        el('span', { class: 'lt-badge lt-type', text: l.car_type }),
        el('span', { class: 'lt-when', text: '目前登記 ' + (count || 0) + ' 人' + (quotaText(l) ? '・' + quotaText(l) : '') })),
      l.summary ? el('div', { class: 'lt-summary' }, lines(l.summary)) : null,
      el('div', { class: 'lt-nav', role: 'group', 'aria-label': '抽籤功能' },
        el('button', { type: 'button', class: 'on', text: '抽籤詳情', onclick: () => { const s = $('.lt-secs'); if (s) s.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }),
        el('button', { type: 'button', text: '登記抽籤', onclick: () => { popup('登記抽籤', box); renderReg(l, box); } }),
        el('button', { type: 'button', text: '登記名單', onclick: () => showRoster(l, false) }),
        el('button', { type: 'button', text: '抽籤結果', onclick: () => showRoster(l, true) })),
      el('p', { class: 'lt-pdf' },
        el('button', { type: 'button', class: 'btn btn-line', onclick: (e) => downloadPdf(l, e.currentTarget) },
          Fugo.icon('list'), el('span', { text: '下載抽籤辦法（PDF）' }))),
      el('ol', { class: 'lt-secs' }, secs.map(([title, body], i) => el('li', null,
        el('h2', null, el('span', { class: 'lt-num', text: String(i + 1) }), title),
        el('div', { class: 'lt-sec-body' }, body)))),
      el('p', { class: 'lt-back' }, el('a', { href: 'lottery.html', text: '← 返回抽籤列表' })));
    if (params.get('reg') === '1') { popup('登記抽籤', box); renderReg(l, box); }
  }

  // 活動內容各段（空的不顯示）
  // ── 抽籤辦法 PDF：按下去時用目前的活動內容即時產生，所以永遠和網頁同步 ──
  function pdfSections(l) {
    const txt = (t) => String(t || '').split('\n').map((x) => x.trim()).filter(Boolean);
    return [
      ['登記時間', [fmt(l.reg_start) + ' 起至 ' + fmt(l.reg_end) + ' 止']],
      ['登記方式', txt(l.reg_place)],
      ['抽籤日期', txt(l.draw_info)],
      ['繳費期限', txt(l.pay_info)],
      ['票種與資格', (quotaText(l) ? ['名額：' + quotaText(l)] : []).concat(txt(l.discount))],
      ['月租票使用期間', l.rent_start && l.rent_end ? [l.rent_start.replace(/-/g, '/') + ' 起至 ' + l.rent_end.replace(/-/g, '/') + ' 止'] : []],
      ['月租費率', txt(l.fee)],
      ['抽籤規則與注意事項', txt(l.rules)],
      ['個人資料告知事項', PRIVACY.map(([a, d]) => a + '：' + d)],
      ['地點與聯絡訊息', txt(l.contact).concat(['富格停車 FUGO PARKING　客服專線 0800-899-969　官網 https://fugoparking.com/'])],
    ].filter((x) => x[1].length);
  }
  async function buildPdf(l) {
    const W = 1240, H = 1754, M = 112, FONT = '"Noto Sans TC","Microsoft JhengHei","PingFang TC",sans-serif';
    if (document.fonts && document.fonts.load) {
      try { await Promise.all([document.fonts.load('400 24px "Noto Sans TC"', '抽籤辦法'), document.fonts.load('700 24px "Noto Sans TC"', '抽籤辦法')]); } catch (e) { /* 用系統字型 */ }
    }
    // 居民票範圍圖：先抓下來，等一下畫在「票種與資格」後面（抓不到就只出文字）
    let fig = null;
    if (l.resident_image) {
      try { fig = await createImageBitmap(await (await fetch(imgUrl(l.resident_image))).blob()); } catch (e) { fig = null; }
    }
    const pages = [];
    let cv, g, y;
    const newPage = () => {
      cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      g.textBaseline = 'top';
      g.fillStyle = '#1b2a4a'; g.font = '700 24px ' + FONT; g.fillText('富格停車 FUGO PARKING', M, 70);
      g.font = '400 20px ' + FONT; g.fillStyle = '#555';
      const t = '停車場公告'; g.fillText(t, W - M - g.measureText(t).width, 73);
      g.fillStyle = '#1f4f8f'; g.fillRect(M, 108, W - M * 2, 5);
      pages.push(cv); y = 140;
    };
    // 換行：中文逐字斷，英數字和網址不拆開，標點不放行首
    const wrap = (text, width) => {
      const tokens = text.match(/[\x21-\x7e]+|[\s\S]/g) || [];
      const out = []; let line = '';
      tokens.forEach((tk) => {
        if (line && g.measureText(line + tk).width > width && !/^[，。、；：！？）」』％]/.test(tk)) { out.push(line); line = tk.trim() ? tk : ''; } else line += tk;
      });
      if (line) out.push(line);
      return out;
    };
    const put = (text, o) => {
      g.font = o.font;
      const ls = wrap(text, W - M * 2 - (o.indent || 0));
      if (y + (o.keep || ls.length) * o.lh > H - 120) newPage();
      g.font = o.font; g.fillStyle = o.color;
      ls.forEach((s) => {
        if (y + o.lh > H - 120) { newPage(); g.font = o.font; g.fillStyle = o.color; }
        const x = o.center ? (W - g.measureText(s).width) / 2 : M + (o.indent || 0);
        g.fillText(s, x, y); y += o.lh;
      });
    };
    newPage();
    // 第一行用活動名稱去掉結尾的「月票抽籤線上登記」之類字樣（例：116年度台中西區大墩文化中心平面停車場）
    const head = String(l.title || '').replace(/(汽車|機車|汽機車|汽、機車)?(停車)?(月票|月租).*$/, '').trim() || l.place;
    put(head, { font: '700 40px ' + FONT, lh: 58, color: '#1b2a4a', center: true });
    put('月票登記及抽籤作業辦法', { font: '700 40px ' + FONT, lh: 58, color: '#1b2a4a', center: true });
    y += 14;
    const NUM = '一二三四五六七八九十';
    pdfSections(l).forEach(([title, ps], i) => {
      y += 16;
      put((NUM[i] || String(i + 1)) + '、' + title, { font: '700 27px ' + FONT, lh: 44, color: '#1f4f8f', keep: 3 });
      ps.forEach((p) => { put(p, { font: '400 24px ' + FONT, lh: 40, color: '#111', indent: 26 }); y += 4; });
      if (title === '票種與資格' && fig) {
        // 這一頁剩的空間夠（至少 420）就縮小放在同一頁，不夠才換頁
        const room = H - 120 - y - 60;
        if (room < 420) newPage();
        const k = Math.min((W - M * 2 - 26) / fig.width, Math.min(760, H - 120 - y - 60) / fig.height, 1.6);
        const w = Math.round(fig.width * k), h = Math.round(fig.height * k);
        y += 10;
        g.drawImage(fig, M + 26, y, w, h);
        g.strokeStyle = '#c9d2e0'; g.lineWidth = 2; g.strokeRect(M + 26, y, w, h);
        y += h + 10;
        put('居民票登記範圍圖', { font: '400 20px ' + FONT, lh: 32, color: '#555', indent: 26 });
      }
    });
    const d = new Date();
    const stamp = '下載日期：' + d.getFullYear() + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0') + '　內容以官網最新公告為準';
    pages.forEach((c, i) => {
      const x = c.getContext('2d');
      x.textBaseline = 'top'; x.font = '400 19px ' + FONT; x.fillStyle = '#666';
      x.fillRect(M, H - 96, W - M * 2, 1);
      x.fillText(stamp, M, H - 84);
      const n = '第 ' + (i + 1) + ' / ' + pages.length + ' 頁'; x.fillText(n, W - M - x.measureText(n).width, H - 84);
    });
    // 把每頁圖片包成 PDF（A4，每頁一張 JPEG）
    const enc = new TextEncoder();
    const parts = [], offsets = [];
    let size = 0;
    const add = (v) => { const u = typeof v === 'string' ? enc.encode(v) : v; parts.push(u); size += u.length; };
    const obj = (n, body) => { offsets[n] = size; add(n + ' 0 obj\n'); body(); add('\nendobj\n'); };
    add('%PDF-1.4\n');
    const kids = pages.map((_, i) => (3 + i * 3) + ' 0 R').join(' ');
    obj(1, () => add('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => add('<< /Type /Pages /Kids [' + kids + '] /Count ' + pages.length + ' >>'));
    pages.forEach((c, i) => {
      const bin = atob(c.toDataURL('image/jpeg', 0.9).split(',')[1]);
      const jpg = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) jpg[k] = bin.charCodeAt(k);
      const p = 3 + i * 3, content = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
      obj(p, () => add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ' + (p + 2) + ' 0 R >> >> /Contents ' + (p + 1) + ' 0 R >>'));
      obj(p + 1, () => add('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream'));
      obj(p + 2, () => { add('<< /Type /XObject /Subtype /Image /Width ' + W + ' /Height ' + H + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpg.length + ' >>\nstream\n'); add(jpg); add('\nendstream'); });
    });
    const total = 2 + pages.length * 3, xref = size;
    let table = 'xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n';
    for (let n = 1; n <= total; n++) table += String(offsets[n]).padStart(10, '0') + ' 00000 n \n';
    add(table + 'trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }
  async function downloadPdf(l, btn) {
    if (btn) btn.disabled = true;
    try {
      const url = URL.createObjectURL(await buildPdf(l));
      const a = el('a', { href: url, download: '抽籤辦法-' + l.place + '.pdf' });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      Fugo.toast('PDF 產生失敗，請換個瀏覽器再試');
    }
    if (btn) btn.disabled = false;
  }

  function secsOf(l) {
    return [
      ['登記時間', [el('p', { text: fmt(l.reg_start) + ' 起至 ' + fmt(l.reg_end) + ' 止' })]],
      ['登記方式', lines(l.reg_place)],
      ['抽籤日期', lines(l.draw_info)],
      ['繳費期限', lines(l.pay_info)],
      ['票種與資格', lines(l.discount).concat(l.resident_image ? [el('figure', { class: 'lt-fig' }, el('button', { type: 'button', class: 'lt-thumb', 'aria-label': '放大居民票登記範圍圖', onclick: () => showImage(imgUrl(l.resident_image), '居民票登記範圍圖') }, el('img', { src: imgUrl(l.resident_image), alt: '居民票登記範圍圖', loading: 'lazy' })), el('figcaption', { text: '居民票登記範圍圖（點圖放大）' }))] : [])],
      ['月租票使用期間', l.rent_start && l.rent_end ? [el('p', { text: l.rent_start.replace(/-/g, '/') + ' 起至 ' + l.rent_end.replace(/-/g, '/') + ' 止' })] : []],
      ['月租費率', lines(l.fee)],
      ['抽籤規則與注意事項', lines(l.rules)],
      ['地點與聯絡訊息', lines(l.contact).concat(l.lot_id ? [el('p', null, el('a', { href: 'lot.html?id=' + l.lot_id, text: '查看停車場位置與導航' }))] : [])],
    ].filter((s) => s[1].length);
  }

  // 圖片放大視窗（可以疊在其他視窗上面）
  function showImage(src, title) {
    const close = el('button', { type: 'button', class: 'btn btn-line', text: '關閉' });
    const dlg = el('dialog', { class: 'lt-dlg lt-imgdlg' },
      el('div', { class: 'dlg-head', text: title }),
      el('div', { class: 'dlg-body' }, el('img', { src, alt: title })),
      el('div', { class: 'dlg-foot' }, close));
    close.addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  }

  // 懸浮視窗（點背景或按關閉就收起）
  function popup(title, body) {
    document.querySelectorAll('dialog.lt-pop').forEach((d) => d.remove());
    const close = el('button', { type: 'button', class: 'btn btn-line', text: '關閉' });
    const dlg = el('dialog', { class: 'lt-dlg lt-pop' },
      el('div', { class: 'dlg-head', text: title }),
      el('div', { class: 'dlg-body' }, body),
      el('div', { class: 'dlg-foot' }, close));
    close.addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
    return dlg;
  }

  // 登記名單／抽籤結果（資料庫只回傳遮罩後的資料）
  async function showRoster(l, resultOnly) {
    const body = el('div', null, note('載入中…'));
    popup(resultOnly ? '抽籤結果' : '登記名單', body);
    const { data, error } = await Fugo.client.rpc('fugo_lottery_roster', { p_lottery: l.id });
    if (error) return fill(body, note('讀取失敗，請稍後再試。'));
    const drawn = data.some((r) => r.status !== 'registered');
    const table = (rows, withStatus) => el('div', { class: 'lt-table' }, el('table', null,
      el('thead', null, el('tr', null, ['籤號', '登記人', '車號', '電話', '票種'].concat(withStatus ? ['結果'] : []).map((h) => el('th', { text: h })))),
      el('tbody', null, rows.map((r) => el('tr', null,
        el('td', { text: lotNo(r.no) }),
        el('td', { text: r.name_masked }),
        el('td', { text: r.plate_masked }),
        el('td', { text: r.phone_masked }),
        el('td', { text: TICKET[r.ticket] || r.ticket }),
        withStatus ? el('td', null, el('span', { class: 'lt-badge lt-st-' + r.status, text: STATUS[r.status] || r.status })) : null)))));
    if (!resultOnly) {
      return fill(body, el('p', { class: 'lt-count', text: '共 ' + data.length + ' 筆登記資料' }),
        data.length ? table(data, false) : note('目前還沒有人登記。'));
    }
    const order = { won: 0, waitlist: 1, lost: 2 };
    const picked = data.filter((r) => r.status === 'won' || r.status === 'waitlist').sort((x, y) => order[x.status] - order[y.status] || x.no - y.no);
    if (!drawn && !l.result) return fill(body, note('抽籤結果尚未公布，公布後會顯示在這裡。'));
    fill(body, 
      l.result ? el('div', { class: 'lt-summary' }, lines(l.result)) : null,
      picked.length ? el('p', { class: 'lt-count', text: '正取 ' + picked.filter((r) => r.status === 'won').length + ' 位、備取 ' + picked.filter((r) => r.status === 'waitlist').length + ' 位' }) : null,
      picked.length ? table(picked, true) : null);
  }
  const renderRoster = () => {};

  // 登記區：依「登記期間／是否登入／是否已登記」顯示不同內容
  async function renderReg(l, box) {
    const p = phase(l);
    const session = await Fugo.getSession().catch(() => null);
    let entry = null;
    if (session) {
      const { data } = await Fugo.client.from('fugo_lottery_entries').select('*').eq('lottery_id', l.id).eq('user_id', session.user.id).maybeSingle();
      entry = data || null;
    }
    const msg = el('div', { class: 'msg hidden', role: 'alert' });

    if (entry) {
      // 取消登記只能在會員中心「我的抽籤」操作
      const canCancel = p === 'open' && entry.status === 'registered';
      fill(box, 
        el('h2', { text: '您的登記' }),
        el('dl', { class: 'lt-mine' },
          el('dt', { text: '籤號' }), el('dd', { text: lotNo(entry.no) + '號' }),
          el('dt', { text: '票種' }), el('dd', { text: TICKET[entry.ticket] || entry.ticket }),
          el('dt', { text: '車牌' }), el('dd', { text: entry.plate }),
          el('dt', { text: '登記時間' }), el('dd', { text: fmt(entry.created_at) }),
          el('dt', { text: '狀態' }), el('dd', null, el('span', { class: 'lt-badge lt-st-' + entry.status, text: STATUS[entry.status] || entry.status }))),
        canCancel ? note('要更改車牌、票種或取消登記，請到會員中心「我的抽籤」取消後重新登記。') : null,
        msg,
        // 關閉和前往會員中心並排（視窗底部原本的「關閉」在這時隱藏）
        el('div', { class: 'lt-actions' },
          el('button', { type: 'button', class: 'btn btn-line', text: '關閉', onclick: () => { const d = box.closest('dialog'); if (d) d.close(); } }),
          el('a', { class: 'btn btn-orange', href: 'member.html#lottery', text: '會員中心' })));
      return;
    }
    if (p === 'soon') return fill(box, el('h2', { text: '線上登記' }), note('尚未開始登記，請於 ' + fmt(l.reg_start) + ' 之後再來。'));
    if (p === 'closed') return fill(box, el('h2', { text: '線上登記' }), note('登記已截止。' + (l.result ? '抽籤結果請見下方。' : '抽籤結果公布後會顯示在本頁。')));
    if (!session) {
      return fill(box, el('h2', { text: '線上登記' }), note('登記需要先登入會員。'),
        el('a', { class: 'btn btn-orange', href: 'login.html?next=lottery&id=' + l.id, text: '登入後登記' }));
    }
    const profile = await Fugo.getProfile(session.user.id).catch(() => null);
    if (!profile || !profile.full_name || !profile.phone) {
      return fill(box, el('h2', { text: '線上登記' }), note('登記前請先到會員中心填寫姓名與手機，方便中籤時聯絡您。'),
        el('a', { class: 'btn btn-orange', href: 'member.html', text: '前往會員中心' }));
    }

    const types = ticketsOf(l);
    const ticketField = types.length > 1
      ? el('div', { class: 'field' }, el('span', { class: 'lt-label' }, '票種 ', el('span', { class: 'req', text: '*' })),
        el('div', { class: 'lt-radio' }, types.map((t) => el('label', null, el('input', { type: 'radio', name: 'lt-ticket', value: t }), el('span', { text: TICKET[t] })))),
        el('div', { class: 'hint', text: '居民票需符合本活動的居民資格，簽約時會查驗證件；不符資格將取消中籤資格。' }))
      : null;
    // 車牌分兩格，中間的「-」已經印好，不用自己打
    const plateIn = (id, ph, label) => el('input', { id, maxlength: '4', placeholder: ph, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': label });
    const p1 = plateIn('lt-plate', 'ABC', '車牌前段');
    const p2 = plateIn('lt-plate2', '1234', '車牌後段');
    const clean = (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
    p1.addEventListener('input', () => {
      const jump = /[-\s]/.test(p1.value) || clean(p1.value).length >= 4;
      p1.value = clean(p1.value).slice(0, 4);
      if (jump && p1.value) p2.focus();
    });
    p2.addEventListener('input', () => { p2.value = clean(p2.value).slice(0, 4); });
    p2.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !p2.value) p1.focus(); });
    const plate = el('div', { class: 'lt-plate' }, p1, el('span', { 'aria-hidden': 'true', text: '-' }), p2);
    // 兩份說明要分別點開閱讀、分別打勾，才能送出
    const readItem = (id, title, content, label) => {
      const cb = el('input', { type: 'checkbox', id, disabled: true });
      const btn = el('button', { type: 'button', class: 'btn btn-line btn-sm', text: '點此閱讀' });
      // 閱讀內容用懸浮視窗顯示；按「我已閱讀並同意」才會打勾
      const openReader = () => {
        const ok = el('button', { type: 'button', class: 'btn btn-orange', text: '我已閱讀並同意' });
        const back = el('button', { type: 'button', class: 'btn btn-line', text: '返回' });
        const dlg = el('dialog', { class: 'lt-dlg lt-reader' },
          el('div', { class: 'dlg-head', text: title }),
          el('div', { class: 'dlg-body lt-read-body' }, content()),
          el('div', { class: 'dlg-foot' }, back, ok));
        back.addEventListener('click', () => dlg.close());
        ok.addEventListener('click', () => { cb.disabled = false; cb.checked = true; btn.textContent = '再看一次'; sync(); dlg.close(); });
        dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
        dlg.addEventListener('close', () => dlg.remove());
        document.body.append(dlg);
        dlg.showModal();
      };
      btn.addEventListener('click', (e) => { e.stopPropagation(); openReader(); });
      cb.addEventListener('change', sync);
      const node = el('div', { class: 'lt-read' },
        el('div', { class: 'lt-read-head' }, el('label', { class: 'lt-agree' }, cb, el('span', { text: label })), btn));
      node.addEventListener('click', () => { if (cb.disabled) openReader(); });   // 還沒讀過：點整排都會打開
      return { cb, node };
    };
    const send = el('button', { type: 'submit', class: 'btn btn-orange', text: '送出登記', disabled: true });
    function sync() { send.disabled = !(rd1.cb.checked && rd2.cb.checked); }
    const rd1 = readItem('lt-agree', '活動內容', () => secsOf(l).map(([title, body]) => el('div', { class: 'lt-read-sec' }, el('h3', { text: title }), body)),
      '我已閱讀活動內容，確認登記資料正確；每人每場限登記一次。');
    const rd2 = readItem('lt-agree2', '個資說明', () => [
      el('p', { text: '富格停車辦理月租抽籤登記時會使用您的個人資料，依個人資料保護法第 8 條告知以下事項：' }),
      el('ol', { class: 'lt-privacy' }, PRIVACY.map(([a, d]) => el('li', null, el('strong', { text: a }), el('span', { text: d }))))],
      '我已閱讀並同意個資說明。');
    // 取消和送出放在一起（視窗底部原本的「關閉」在有表單時隱藏）
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-line', text: '取消', onclick: () => { const d = box.closest('dialog'); if (d) d.close(); } });
    const form = el('form', { novalidate: true },
      el('p', { class: 'lt-who', text: '登記人：' + profile.full_name + '（' + profile.phone + '）' }),
      ticketField,
      el('div', { class: 'field' }, el('label', { for: 'lt-plate' }, l.car_type + '車牌 ', el('span', { class: 'req', text: '*' })), plate),
      rd1.node, rd2.node,
      msg, el('div', { class: 'lt-actions' }, cancelBtn, send));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = clean(p1.value) + '-' + clean(p2.value);
      if (!Fugo.isPlate(v)) return Fugo.showMsg(msg, 'err', '車牌格式錯誤（例：ABC-1234）');
      const picked = form.querySelector('input[name="lt-ticket"]:checked');
      const ticket = types.length > 1 ? (picked && picked.value) : types[0];
      if (!ticket) return Fugo.showMsg(msg, 'err', '請選擇票種');
      if (!rd1.cb.checked || !rd2.cb.checked) return Fugo.showMsg(msg, 'err', '請分別閱讀並勾選活動內容與個資說明');
      send.disabled = true;
      const { error } = await Fugo.client.from('fugo_lottery_entries').insert({ lottery_id: l.id, plate: v, ticket });
      send.disabled = false;
      if (error) return Fugo.showMsg(msg, 'err', errText(error));
      Fugo.toast('登記完成');
      renderReg(l, box);
      renderRoster(l);
    });
    fill(box, el('h2', { text: '線上登記' }), form);
  }

  async function init() {
    if (!Fugo.ready) return fill(root, note('系統設定尚未完成，暫時無法顯示抽籤活動。', 'lt-empty'));
    const [res, cnt] = await Promise.all([
      // 管理員登入時資料庫也會回傳已下架的活動，前台一律只顯示已發布的
      Fugo.client.from('fugo_lotteries').select('*').eq('published', true).order('reg_end', { ascending: false }),
      Fugo.client.rpc('fugo_lottery_counts'),
    ]);
    if (res.error) return fill(root, note('讀取失敗，請稍後再試。', 'lt-empty'));
    const counts = {};
    (cnt.data || []).forEach((c) => { counts[c.lottery_id] = c.entries; });
    if (wantId !== null) {
      const l = res.data.find((x) => x.id === wantId);
      if (!l) return fill(root, note('找不到這場抽籤活動，可能已經下架。', 'lt-empty'), el('p', { class: 'lt-back' }, el('a', { href: 'lottery.html', text: '← 返回抽籤列表' })));
      return renderDetail(l, counts[l.id]);
    }
    if (!res.data.some((l) => phase(l) === 'open')) filter = res.data.some((l) => phase(l) === 'soon') ? 'soon' : 'open';
    renderList(res.data, counts);
  }
  init();
})();
