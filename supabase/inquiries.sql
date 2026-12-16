-- 富格停車 — 合作洽詢（cooperation.html 的表單）
-- 訪客不用登入就能送出，但只能透過 fugo_submit_inquiry() 寫入，不能直接讀寫資料表；
-- 只有管理員能查看、改狀態、刪除。修改與刪除會寫入 fugo_audit_log。
create table if not exists public.fugo_inquiries (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('land', 'manage', 'facility', 'other')),
  name text not null check (char_length(name) between 1 and 50),
  phone text not null check (char_length(phone) between 6 and 20),
  email text not null default '' check (char_length(email) <= 120),
  location text not null check (char_length(location) between 1 and 200),
  area text not null default '' check (char_length(area) <= 50),
  message text not null default '' check (char_length(message) <= 1000),
  status text not null default 'new' check (status in ('new', 'contacted', 'done', 'closed')),
  admin_note text not null default '' check (char_length(admin_note) <= 500),
  created_at timestamptz not null default now()
);
alter table public.fugo_inquiries enable row level security;

revoke all on public.fugo_inquiries from anon, authenticated;
grant select, delete on public.fugo_inquiries to authenticated;               -- RLS：只有管理員
grant update (status, admin_note) on public.fugo_inquiries to authenticated;   -- RLS：只有管理員

drop policy if exists "inquiries_admin_all" on public.fugo_inquiries;
create policy "inquiries_admin_all" on public.fugo_inquiries
  for all to authenticated
  using ((select public.fugo_is_admin()))
  with check ((select public.fugo_is_admin()));

create index if not exists fugo_inquiries_created_idx on public.fugo_inquiries (created_at desc);

drop trigger if exists fugo_audit_inquiries on public.fugo_inquiries;
create trigger fugo_audit_inquiries after update or delete on public.fugo_inquiries
  for each row execute function public.fugo_audit();

-- 訪客送出洽詢：檢查欄位，並限制全站每小時最多 30 筆，避免被灌爆
create or replace function public.fugo_submit_inquiry(
  p_kind text, p_name text, p_phone text, p_email text, p_location text, p_area text, p_message text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[\s\-()]', '', 'g');
  v_email text := btrim(coalesce(p_email, ''));
  v_location text := btrim(coalesce(p_location, ''));
begin
  if p_kind is null or p_kind not in ('land', 'manage', 'facility', 'other') then
    raise exception 'inquiry_invalid';
  end if;
  if char_length(v_name) not between 1 and 50
     or v_phone !~ '^\+?[0-9]{6,15}$'
     or char_length(v_location) not between 1 and 200
     or (v_email <> '' and (char_length(v_email) > 120 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'))
     or char_length(coalesce(p_area, '')) > 50
     or char_length(coalesce(p_message, '')) > 1000 then
    raise exception 'inquiry_invalid';
  end if;
  if (select count(*) from public.fugo_inquiries where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'inquiry_busy';
  end if;
  insert into public.fugo_inquiries (kind, name, phone, email, location, area, message)
  values (p_kind, v_name, v_phone, v_email, v_location, btrim(coalesce(p_area, '')), btrim(coalesce(p_message, '')));
end;
$$;
revoke all on function public.fugo_submit_inquiry(text, text, text, text, text, text, text) from public;
grant execute on function public.fugo_submit_inquiry(text, text, text, text, text, text, text) to anon, authenticated;
