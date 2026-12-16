// 富格停車 — 網站內容（停車場據點、最新消息）
// 要改地址、營業時間、費率或新增消息，改這個檔案就好。
window.FUGO_DATA = {
  // 停車場以後台（Supabase fugo_lots）為準；連不上資料庫時才用這份備用資料
  lots: [
    {
      id: 1, name: '潭子區公所共享停車場', city: '台中市', district: '潭子區',
      address: '台中市潭子區豐興路一段512號', map_query: '潭子區公所 停車場',
      lat: 24.2096, lng: 120.7050, hours: '24 小時', rate: '依現場公告',
      allow_temp: true, allow_monthly: true, allow_car: true, allow_moto: false, features: '共享停車',
    },
    {
      id: 2, name: '大墩文化中心停車場', city: '台中市', district: '西區',
      address: '台中市西區英才路600號', map_query: '大墩文化中心 停車場 台中市西區英才路600號',
      lat: 24.1442, lng: 120.6633, hours: '24 小時', rate: '依現場公告',
      allow_temp: true, allow_monthly: true, allow_car: true, allow_moto: false, features: '',
    },
  ],

  // cat：notice＝官方公告、guide＝服務指南
  news: [
    {
      id: 'launch',
      date: '2026-11-24',
      cat: 'notice',
      title: '富格停車官網上線',
      body: [
        '富格停車官網正式上線！現在可以直接在網站查詢停車據點、開啟 Google 地圖導航，也能加入會員線上申請月租車位。',
        '使用上有任何問題，歡迎撥打客服專線 0800-899-969 或加入 LINE 官方帳號 @980gulhj。',
      ],
    },
    {
      id: 'monthly-guide',
      date: '2026-11-24',
      cat: 'guide',
      title: '月租申請流程說明',
      body: [
        '1. 加入會員：可用 Google 帳號或 Email 註冊登入。',
        '2. 填寫會員資料：第一次登入請填中文姓名與手機，方便我們聯絡您。',
        '3. 送出申請：選擇停車場、填寫車牌與希望起租日。',
        '4. 登記／抽籤：完成登記；申請人數超過車位時以抽籤決定。',
        '5. 專人聯繫：客服確認車位後與您聯絡，完成簽約繳費即可開始停車。申請進度可隨時在會員中心查看。',
      ],
    },
    {
      id: 'find-entrance',
      date: '2026-11-18',
      cat: 'guide',
      title: '如何查詢停車場入口',
      body: [
        '在首頁「找停車場」點選想去的據點，地圖會移到該停車場；按「導航」就會開啟 Google 地圖，帶您開到入口。',
        '也可以點進據點介紹頁，查看地址、營業時間與費率說明。',
      ],
    },
    {
      id: 'contact',
      date: '2026-11-10',
      cat: 'notice',
      title: '客服聯絡方式',
      body: [
        '客服專線：0800-899-969（免付費）',
        'LINE 官方帳號：@980gulhj',
        '總公司：台中市北區台灣大道二段360號18樓之3',
      ],
    },
  ],
};
