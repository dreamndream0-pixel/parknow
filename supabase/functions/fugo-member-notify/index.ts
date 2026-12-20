// 富格停車 — LINE 通知會員（中籤通知／繳費通知）
// 只有管理員能呼叫（從後台按按鈕）。這支程式不接受外部傳入的訊息內容或收件人：
// 只收「哪一場抽籤」或「哪一筆月租」，收件人與內容都由伺服器自己從資料庫查出來。
// 會員要「綁定 LINE」而且「加官方帳號為好友」才收得到。
// 需要的 Secrets（和 fugo-notify 共用）：LINE_CHANNEL_ACCESS_TOKEN
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const MEMBER_URL = "https://fugoparking.com/member.html";
const money = (n: number | null) => "NT$ " + Number(n || 0).toLocaleString("en-US");
const ymd = (d: string | null) => String(d || "").replace(/-/g, "/");

type Target = {
  ref_id: number; user_id: string | null; line_id: string | null; title: string; no: number | null;
  plate: string; fee: number | null; start_date: string | null; end_date: string | null; already_sent: boolean;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, reason: "method" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const token = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN");
  if (!url || !service || !anon) return json({ ok: false, reason: "server_not_ready" }, 500);
  if (!token) return json({ ok: false, reason: "line_not_configured" });

  // 1. 確認呼叫的人是管理員（用他自己的登入憑證去問資料庫）
  const auth = req.headers.get("Authorization") || "";
  const who = await fetch(`${url}/rest/v1/rpc/fugo_is_admin`, {
    method: "POST",
    headers: { apikey: anon, Authorization: auth, "Content-Type": "application/json" },
    body: "{}",
  });
  if (!who.ok || (await who.json()) !== true) return json({ ok: false, reason: "forbidden" }, 403);
  const me = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: auth } });
  const adminId: string | null = me.ok ? (await me.json()).id || null : null;

  // 2. 只收種類與編號
  let body: { kind?: string; lottery_id?: number; rental_id?: number; resend?: boolean };
  try { body = await req.json(); } catch { return json({ ok: false, reason: "bad_request" }, 400); }
  const kind = body.kind;
  const lotteryId = Number.isInteger(body.lottery_id) ? body.lottery_id : null;
  const rentalId = Number.isInteger(body.rental_id) ? body.rental_id : null;
  if (!(kind === "won" && lotteryId) && !(kind === "pay" && rentalId)) return json({ ok: false, reason: "bad_request" }, 400);

  const sHeaders = { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" };
  const t = await fetch(`${url}/rest/v1/rpc/fugo_notice_targets`, {
    method: "POST",
    headers: sHeaders,
    body: JSON.stringify({ p_kind: kind, p_lottery: lotteryId, p_rental: rentalId }),
  });
  if (!t.ok) return json({ ok: false, reason: "query_error" }, 500);
  const targets: Target[] = await t.json();

  // 中籤通知要帶上這場活動填的「繳費期限」
  let payInfo = "";
  if (kind === "won") {
    const p = await fetch(`${url}/rest/v1/fugo_lotteries?id=eq.${lotteryId}&select=pay_info`, { headers: sHeaders });
    if (p.ok) payInfo = String((await p.json())[0]?.pay_info || "").trim();
  }
  const out = { ok: true, total: targets.length, sent: 0, skipped: 0, no_line: 0, failed: 0 };
  for (const x of targets) {
    if (x.already_sent && !body.resend) { out.skipped++; continue; }
    let status = "no_line";
    if (x.line_id && /^U[0-9a-f]{32}$/.test(x.line_id)) {
      const text = kind === "won"
        ? `【富格停車】抽籤結果通知\n恭喜您中籤（正取）！\n\n活動：${x.title}\n籤號：${String(x.no ?? "").padStart(4, "0")}\n車牌：${x.plate}` +
          (x.start_date && x.end_date ? `\n月租期間：${ymd(x.start_date)}～${ymd(x.end_date)}` : "") +
          (payInfo ? `\n\n繳費期限：\n${payInfo}` : "") +
          `\n\n繳費資料建立好之後會再通知您，也可以登入會員中心「我的月租車位」查看：\n${MEMBER_URL}#rentals`
        : `【富格停車】月租繳費通知\n您的月租車位已經可以繳費。\n\n停車場：${x.title}\n車牌：${x.plate}\n月租金：${money(x.fee)}／月\n租期：${ymd(x.start_date)}～${ymd(x.end_date)}` +
          `\n\n請登入會員中心「我的月租車位」，按「前往繳費」：\n${MEMBER_URL}#rentals`;
      const r = await fetch("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ to: x.line_id, messages: [{ type: "text", text }] }),
      });
      status = r.ok ? "sent" : "failed";
      if (!r.ok) console.error("line push failed", r.status);
    }
    if (status === "sent") out.sent++; else if (status === "failed") out.failed++; else out.no_line++;
    await fetch(`${url}/rest/v1/fugo_member_notices`, {
      method: "POST",
      headers: { ...sHeaders, Prefer: "return=minimal" },
      body: JSON.stringify({
        kind, status, user_id: x.user_id, created_by: adminId,
        entry_id: kind === "won" ? x.ref_id : null, rental_id: kind === "pay" ? x.ref_id : null,
      }),
    });
  }
  return json(out);
});
