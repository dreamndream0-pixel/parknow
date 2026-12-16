// 富格停車 — 新資料 LINE 通知
// 由資料庫在「新的月租申請／合作洽詢」寫入後呼叫。這支程式不接受任何外部傳入的內容：
// 它只會自己去讀 fugo_notify_queue 裡還沒通知的項目，所以外人就算呼叫這個網址也發不出假訊息。
// 訊息只寫「有新資料，請到後台查看」，不包含姓名、電話、車牌等個資。
// 需要在 Supabase 後台 Edge Functions → Secrets 設定：
//   LINE_CHANNEL_ACCESS_TOKEN  官方帳號的 Channel access token
//   LINE_TO                    收訊人的 user ID（U 開頭）或群組 ID（C 開頭），多個用逗號分隔
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const LABEL: Record<string, string> = { application: "月租申請", inquiry: "合作洽詢" };
const ADMIN_URL = "https://fugoparking.com/admin.html";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async () => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const token = Deno.env.get("LINE_CHANNEL_ACCESS_TOKEN");
  if (!url || !key) return json({ ok: false, reason: "server_not_ready" }, 500);
  if (!token) return json({ ok: false, reason: "line_not_configured" });
  const to = Deno.env.get("LINE_TO") || "";

  const rest = `${url}/rest/v1/fugo_notify_queue`;
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };

  // 先把還沒通知的項目標記為已處理並取回（一筆只會被取走一次，避免重複通知）
  const claim = await fetch(`${rest}?sent_at=is.null&select=id,kind`, {
    method: "PATCH",
    headers: { ...headers, Prefer: "return=representation" },
    body: JSON.stringify({ sent_at: new Date().toISOString() }),
  });
  if (!claim.ok) return json({ ok: false, reason: "queue_error" }, 500);
  const rows: { id: number; kind: string }[] = await claim.json();
  if (!rows.length) return json({ ok: true, sent: 0 });

  const counts: Record<string, number> = {};
  for (const r of rows) counts[r.kind] = (counts[r.kind] || 0) + 1;
  const lines = Object.entries(counts).map(([k, n]) => `・${LABEL[k] || k} ${n} 筆`);
  const text = `【富格停車】有新資料\n${lines.join("\n")}\n請到管理後台查看：\n${ADMIN_URL}`;

  // LINE_TO 可以填多個收訊人，用逗號分隔（例如 Uaaa,Ubbb）。每個收訊人各發一次，
  // 其中一人失敗（例如沒加好友）不影響其他人。
  // 如果已經記下通知群組（由 fugo-line-webhook 寫入），就改發到群組。
  let targets = to.split(",").map((t) => t.trim()).filter(Boolean);
  const cfg = await fetch(`${url}/rest/v1/fugo_notify_config?key=eq.line_group&select=value`, { headers });
  if (cfg.ok) {
    const c: { value: string }[] = await cfg.json();
    if (c.length && c[0].value) targets = [c[0].value];
  }
  let okCount = 0;
  let lastStatus = 0;
  for (const target of targets) {
    const r = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ to: target, messages: [{ type: "text", text }] }),
    });
    if (r.ok) okCount++;
    else lastStatus = r.status;
  }
  const res = { ok: okCount > 0, status: lastStatus };
  if (!targets.length) res.status = 0;
  if (!res.ok) {
    // 發送失敗：把這些項目放回佇列，下次有新資料時一起補發
    const ids = rows.map((r) => r.id).join(",");
    await fetch(`${rest}?id=in.(${ids})`, { method: "PATCH", headers, body: JSON.stringify({ sent_at: null }) });
    return json({ ok: false, reason: "line_error", status: res.status });
  }
  return json({ ok: true, sent: rows.length, recipients: targets.length, delivered: okCount });
});
