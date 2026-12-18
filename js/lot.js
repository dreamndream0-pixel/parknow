// 富格停車 — 停車場介紹頁（lot.html?id=...）
(function () {
  'use strict';
  const { el, $ } = Fugo;
  const id = new URLSearchParams(location.search).get('id');

  Fugo.loadLots().then((lots) => {
    const lot = lots.find((l) => String(l.id) === id) || lots[0];
    if (!lot) return;

    document.title = lot.name + '｜富格停車';
    // 搜尋引擎用：每個據點有自己的描述與標準網址
    const url = 'https://fugoparking.com/lot.html?id=' + lot.id;
    const desc = lot.name + '｜' + (lot.address || lot.city + lot.district) + '，營業時間 ' + lot.hours +
      '，' + [lot.temp && '臨時停車', lot.monthly && '月租車位'].filter(Boolean).join('、') + '。富格停車客服 0800-899-969。';
    const meta = (sel, attrs) => {
      let m = document.head.querySelector(sel);
      if (!m) { m = document.createElement(attrs.rel ? 'link' : 'meta'); document.head.append(m); }
      Object.entries(attrs).forEach(([k, v]) => m.setAttribute(k, v));
    };
    meta('meta[name="description"]', { name: 'description', content: desc });
    meta('link[rel="canonical"]', { rel: 'canonical', href: url });
    meta('meta[property="og:url"]', { property: 'og:url', content: url });
    meta('meta[property="og:title"]', { property: 'og:title', content: lot.name + '｜富格停車' });
    meta('meta[property="og:description"]', { property: 'og:description', content: desc });
    $('#lot-name').textContent = lot.name;
    $('#lot-district').textContent = lot.city + lot.district;
    const q = lot.lat != null ? lot.lat + ',' + lot.lng : lot.mapQuery;
    $('#lot-map').setAttribute('src', Fugo.mapEmbed(q));
    $('#lot-go').href = Fugo.navUrl(lot);
    if (!lot.monthlyApply) {   // 沒開放直接申請的場，改帶去抽籤登記
      const a = $('#lot-apply');
      a.href = 'lottery.html';
      a.lastChild.textContent = '月租抽籤登記';
    }

    const row = (icon, label, value) => [
      el('dt', null, Fugo.icon(icon), el('span', { text: label })),
      el('dd', null, value),
    ];
    $('#lot-rows').replaceChildren(
      ...row('pin', '地址', lot.address || lot.city + lot.district),
      ...row('clock', '營業時間', lot.hours),
      ...row('park', '停車費率', lot.rate),
      ...row('car', '車種', [lot.car && '汽車', lot.moto && '機車'].filter(Boolean).join('・')),
      ...row('phone', '客服專線', el('a', { href: 'tel:0800899969', text: '0800-899-969' })));
    $('#lot-tags').replaceChildren(...Fugo.lotTags(lot).map((t) => el('span', { class: 'chip', text: t })));
    $('#other-lots').replaceChildren(...lots.filter((l) => l !== lot).map((l) =>
      el('li', null, el('a', { class: 'lot-row', href: 'lot.html?id=' + l.id },
        Fugo.icon('park', 'lot-p'),
        el('span', { class: 'lot-txt' }, el('strong', { text: l.name }), el('small', { text: l.city + l.district })),
        Fugo.icon('chev-r', 'lot-chev')))));
    if (lots.length < 2) $('.other-lots').classList.add('hidden');
  });
})();
