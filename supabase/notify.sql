-- 富格停車 — 新資料 LINE 通知
-- 新的月租申請／合作洽詢寫入時，記一筆到 fugo_notify_queue（只記種類，不記個資），
-- 再呼叫 Edge Function fugo-notify 發 LINE。通知失敗不會影響資料寫入。
create extension if not exists pg_net with schema extensions;

create table if not exists public.fugo_notify_queue (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('application', 'inquiry')),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.fugo_notify_queue enable row level security;
revoke all on public.fugo_notify_queue from anon, authenticated;   -- 只有伺服器端（service role）能讀寫
create index if not exists fugo_notify_queue_unsent_idx on public.fugo_notify_queue (id) where sent_at is null;

create or replace function public.fugo_notify_new()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    insert into public.fugo_notify_queue (kind) values (tg_argv[0]);
    -- 下面這把是網站本來就公開的 anon key，只用來通過 Edge Function 的基本檢查
    perform net.http_post(
      url := 'https://kapktvwocibjvmqotbzh.supabase.co/functions/v1/fugo-notify',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImthcGt0dndvY2lianZtcW90YnpoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU1MjA3NDgsImV4cCI6MjExMTA5Njc0OH0.cw3JclG7NTpfxjil2tDs3VoIADXqofD5JMTtPAjD6vw'),
      body := '{}'::jsonb
    );
  exception when others then
    null;   -- 通知出錯不能擋住會員送出資料
  end;
  return new;
end;
$$;
revoke all on function public.fugo_notify_new() from public, anon, authenticated;

drop trigger if exists fugo_notify_apps on public.fugo_applications;
create trigger fugo_notify_apps after insert on public.fugo_applications
  for each row execute function public.fugo_notify_new('application');
drop trigger if exists fugo_notify_inquiries on public.fugo_inquiries;
create trigger fugo_notify_inquiries after insert on public.fugo_inquiries
  for each row execute function public.fugo_notify_new('inquiry');

-- 通知設定（目前只有 line_group：通知群組代號，由 Edge Function fugo-line-webhook 寫入）
create table if not exists public.fugo_notify_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table public.fugo_notify_config enable row level security;
revoke all on public.fugo_notify_config from anon, authenticated;   -- 只有伺服器端能讀寫

-- ───────── LINE 通知會員（中籤／繳費） ─────────
-- 由後台按鈕呼叫 Edge Function fugo-member-notify；紀錄寫在 fugo_member_notices，
-- 收件人由 fugo_notice_targets() 查出（只給 service_role）。完整內容見 migration fugo_member_notices。
