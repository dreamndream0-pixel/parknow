// 富格停車 — LINE Webhook（只用來記下通知群組）
// 官方帳號被邀進群組時，LINE 會呼叫這裡；我們把群組代號存進 fugo_notify_config，
// 之後 fugo-notify 就把通知發到這個群組。
// 安全：每個請求都用 LINE_CHANNEL_SECRET 驗證簽章，不是 LINE 發的一律拒絕。
// 只記第一個群組：已經設定過就不會被之後的邀請覆蓋（避免外人把官方帳號拉進別的群組搶走通知）。
// 需要的 Secrets：LINE_CHANNEL_SECRET、LINE_CHANNEL_ACCESS_TOKEN
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const enc = new TextEncoder();

async function validSignature(body: string, signature: string, secret: string): Promise<boolean> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  const expected = btoa(String.fromCharCode(...mac));
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("ok");
  const secret = Deno.env.get("LINE_CHANNEL_SECRET");
  const token = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN");
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !url || !key) return new Response("not configured", { status: 500 });

  const body = await req.text();
  const signature = req.headers.get("x-line-signature") || "";
  if (!(await validSignature(body, signature, secret))) return new Response("bad signature", { status: 401 });

  let events: { type: string; replyToken?: string; source?: { type: string; groupId?: string } }[] = [];
  try {
    events = JSON.parse(body).events || [];
  } catch (_) {
    return new Response("ok");
  }

  const rest = `${url}/rest/v1/fugo_notify_config`;
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };

  for (const ev of events) {
    if (ev.type !== "join" || ev.source?.type !== "group" || !ev.source.groupId) continue;
    // 只有還沒設定過才寫入（主鍵衝突就略過）
    const ins = await fetch(rest, {
      method: "POST",
      headers: { ...headers, Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify({ key: "line_group", value: ev.source.groupId }),
    });
    const saved = ins.ok ? ((await ins.json()) as unknown[]).length > 0 : false;
    if (token && ev.replyToken) {
      const text = saved
        ? "富格停車通知群組設定完成。之後有新的月租申請或合作洽詢，會在這裡通知。"
        : "這個群組不是富格停車的通知群組，不會收到通知。";
      await fetch("https://api.line.me/v2/bot/message/reply", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ replyToken: ev.replyToken, messages: [{ type: "text", text }] }),
      });
    }
  }
  return new Response("ok");
});
