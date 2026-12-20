-- 富格停車 — 月租抽籤登記
-- fugo_lotteries：抽籤活動（後台新增／修改；公開只能讀「已發布」）
-- fugo_lottery_entries：會員的登記（只能在登記期間內、資料填妥後登記自己的；一場活動一人一筆、一個車牌一筆）
-- 所有異動寫入 fugo_audit_log

create table if not exists public.fugo_lotteries (
  id bigint generated always as identity primary key,
  lot_id bigint references public.fugo_lots(id),
  city text check (city is null or char_length(city) <= 10),
  district text check (district is null or char_length(district) <= 10),
  place text not null check (char_length(place) between 1 and 40),
  title text not null check (char_length(title) between 1 and 80),
  car_type text not null default '汽車' check (car_type in ('汽車','機車')),
  summary text check (summary is null or char_length(summary) <= 1000),
  reg_start timestamptz not null,
  reg_end timestamptz not null,
  reg_place text check (reg_place is null or char_length(reg_place) <= 500),
  draw_info text check (draw_info is null or char_length(draw_info) <= 500),
  discount text check (discount is null or char_length(discount) <= 1000),
  fee text check (fee is null or char_length(fee) <= 500),
  contact text check (contact is null or char_length(contact) <= 500),
  result text check (result is null or char_length(result) <= 5000),
  quota int check (quota is null or quota between 1 and 9999),
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (reg_end > reg_start)
);
alter table public.fugo_lotteries enable row level security;

drop policy if exists "lotteries_public_read" on public.fugo_lotteries;
create policy "lotteries_public_read" on public.fugo_lotteries
  for select to anon, authenticated
  using (published or (select public.fugo_is_admin()));

drop policy if exists "lotteries_admin_write" on public.fugo_lotteries;
create policy "lotteries_admin_write" on public.fugo_lotteries
  for all to authenticated
  using ((select public.fugo_is_admin()))
  with check ((select public.fugo_is_admin()));

create index if not exists fugo_lotteries_end_idx on public.fugo_lotteries (reg_end desc, id desc);
create index if not exists fugo_lotteries_lot_idx on public.fugo_lotteries (lot_id);

drop trigger if exists fugo_audit_lotteries on public.fugo_lotteries;
create trigger fugo_audit_lotteries after insert or update or delete on public.fugo_lotteries
  for each row execute function public.fugo_audit();

-- ───────── 會員登記 ─────────
create table if not exists public.fugo_lottery_entries (
  id bigint generated always as identity primary key,
  lottery_id bigint not null references public.fugo_lotteries(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  plate text not null check (plate ~ '^[A-Z0-9]{2,4}-[A-Z0-9]{2,4}$'),
  status text not null default 'registered' check (status in ('registered','won','waitlist','lost')),
  created_at timestamptz not null default now(),
  unique (lottery_id, user_id),
  unique (lottery_id, plate)
);
create index if not exists fugo_lottery_entries_user_idx on public.fugo_lottery_entries(user_id);
alter table public.fugo_lottery_entries enable row level security;

-- 這場活動現在能不能登記：已發布、在登記期間內
create or replace function public.fugo_lottery_open(p_lottery bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.fugo_lotteries l
    where l.id = p_lottery and l.published and now() >= l.reg_start and now() <= l.reg_end
  );
$$;
revoke all on function public.fugo_lottery_open(bigint) from public, anon;
grant execute on function public.fugo_lottery_open(bigint) to authenticated;

drop policy if exists "entries_select_own_or_admin" on public.fugo_lottery_entries;
create policy "entries_select_own_or_admin" on public.fugo_lottery_entries
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.fugo_is_admin()));

drop policy if exists "entries_insert_own" on public.fugo_lottery_entries;
create policy "entries_insert_own" on public.fugo_lottery_entries
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'registered'
    and (select public.fugo_profile_complete())
    and (select public.fugo_lottery_open(lottery_id))
  );

-- 會員在登記期間內可以取消自己的登記（不能修改，要改車牌請取消後重新登記）
drop policy if exists "entries_delete_own_open" on public.fugo_lottery_entries;
create policy "entries_delete_own_open" on public.fugo_lottery_entries
  for delete to authenticated
  using (
    (user_id = (select auth.uid()) and status = 'registered' and (select public.fugo_lottery_open(lottery_id)))
    or (select public.fugo_is_admin())
  );

drop policy if exists "entries_admin_update" on public.fugo_lottery_entries;
create policy "entries_admin_update" on public.fugo_lottery_entries
  for update to authenticated
  using ((select public.fugo_is_admin()))
  with check ((select public.fugo_is_admin()));

drop trigger if exists fugo_audit_lottery_entries on public.fugo_lottery_entries;
create trigger fugo_audit_lottery_entries after insert or update or delete on public.fugo_lottery_entries
  for each row execute function public.fugo_audit();

-- 公開的「目前登記人數」（只回傳數字，不透露是誰）
create or replace function public.fugo_lottery_counts()
returns table (lottery_id bigint, entries bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select e.lottery_id, count(*)
  from public.fugo_lottery_entries e
  join public.fugo_lotteries l on l.id = e.lottery_id and l.published
  group by e.lottery_id;
$$;
revoke all on function public.fugo_lottery_counts() from public;
grant execute on function public.fugo_lottery_counts() to anon, authenticated;

-- ───────── 票種（居民票／一般票）、抽籤規則、公開遮罩名單 ─────────
alter table public.fugo_lotteries
  add column if not exists quota_resident int check (quota_resident is null or quota_resident between 0 and 9999),
  add column if not exists quota_general int check (quota_general is null or quota_general between 0 and 9999),
  add column if not exists rules text check (rules is null or char_length(rules) <= 4000);

alter table public.fugo_lottery_entries
  add column if not exists ticket text not null default 'general' check (ticket in ('resident','general')),
  add column if not exists consent_at timestamptz not null default now();

-- 公開登記名單：只回傳遮罩後的資料（姓名中間字、手機中間四碼、車牌只留前後 2 碼）
create or replace function public.fugo_lottery_roster(p_lottery bigint)
returns table (id bigint, name_masked text, plate_masked text, phone_masked text, ticket text, status text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id,
         case when char_length(p.full_name) <= 1 then coalesce(p.full_name, '')
              when char_length(p.full_name) = 2 then left(p.full_name, 1) || '〇'
              else left(p.full_name, 1) || repeat('〇', char_length(p.full_name) - 2) || right(p.full_name, 1) end,
         left(replace(e.plate, '-', ''), 2) || '***' || right(replace(e.plate, '-', ''), 2),
         case when p.phone is null then '' else left(p.phone, 3) || '****' || right(p.phone, 3) end,
         e.ticket, e.status
  from public.fugo_lottery_entries e
  join public.fugo_lotteries l on l.id = e.lottery_id and l.published
  left join public.fugo_profiles p on p.id = e.user_id
  where e.lottery_id = p_lottery
  order by e.id;
$$;
revoke all on function public.fugo_lottery_roster(bigint) from public;
grant execute on function public.fugo_lottery_roster(bigint) to anon, authenticated;

-- ───────── 居民票範圍圖（後台上傳；公開讀取，只有管理員能上傳／刪除） ─────────
alter table public.fugo_lotteries
  add column if not exists resident_image text check (resident_image is null or resident_image ~ '^resident/[a-z0-9-]{1,60}\.(jpg|png|webp)$');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fugo-lottery', 'fugo-lottery', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "fugo_lottery_img_admin_insert" on storage.objects;
create policy "fugo_lottery_img_admin_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fugo-lottery' and (select public.fugo_is_admin()));

drop policy if exists "fugo_lottery_img_admin_delete" on storage.objects;
create policy "fugo_lottery_img_admin_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'fugo-lottery' and (select public.fugo_is_admin()));

-- ───────── 籤號：每場活動各自從 1 開始（取消登記後號碼不重排、不重複使用最大號以下的號碼） ─────────
alter table public.fugo_lottery_entries add column if not exists no integer;
update public.fugo_lottery_entries e set no = s.rn
from (select id, row_number() over (partition by lottery_id order by id) rn from public.fugo_lottery_entries) s
where s.id = e.id and e.no is null;
alter table public.fugo_lottery_entries alter column no set not null;
alter table public.fugo_lottery_entries drop constraint if exists fugo_lottery_entries_no_key;
alter table public.fugo_lottery_entries add constraint fugo_lottery_entries_no_key unique (lottery_id, no);

create or replace function public.fugo_lottery_entry_no()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('fugo_lottery_no'), new.lottery_id::int);
  select coalesce(max(e.no), 0) + 1 into new.no
  from public.fugo_lottery_entries e where e.lottery_id = new.lottery_id;
  return new;
end;
$$;
revoke all on function public.fugo_lottery_entry_no() from public, anon, authenticated;
drop trigger if exists fugo_lottery_entry_no on public.fugo_lottery_entries;
create trigger fugo_lottery_entry_no before insert on public.fugo_lottery_entries
  for each row execute function public.fugo_lottery_entry_no();
-- fugo_lottery_roster 另回傳 no 欄位並依 no 排序（見資料庫 migration fugo_lottery_entry_no）

-- ───────── 中籤自動建立月租資料 ─────────
-- fugo_lotteries 加 rent_start / rent_end / rent_fee；fugo_rentals 加 lottery_entry_id。
-- 登記標成「中籤」→ 自動建立一筆未繳費月租；改回非中籤 → 還沒繳費的那筆自動收回。
-- 完整內容見資料庫 migration fugo_lottery_won_to_rental。

-- 抽籤辦法 PDF（migration fugo_lottery_rules_pdf）：欄位 rules_pdf 存 bucket 路徑（rules/…）或網站內路徑（assets/…）；
-- bucket fugo-lottery 另允許 application/pdf、上限 10MB。
