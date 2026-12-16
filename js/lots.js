// 富格停車 — 停車場據點頁（lots.html）：用後台資料更新清單
(function () {
  'use strict';
  const { el, $ } = Fugo;
  Fugo.loadLots().then((lots) => {
    if (!lots.length) return;
    $('#lots-list').replaceChildren(...lots.map((l) => el('li', null,
      el('a', { class: 'lot-row', href: 'lot.html?id=' + l.id },
        Fugo.icon('park', 'lot-p'),
        el('span', { class: 'lot-txt' },
          el('strong', { text: l.name }),
          el('small', { text: [l.address || l.city + l.district, l.hours, [l.temp && '臨停', l.monthly && '月租'].filter(Boolean).join('／')].filter(Boolean).join('・') })),
        Fugo.icon('chev-r', 'lot-chev')))));
  });
})();
