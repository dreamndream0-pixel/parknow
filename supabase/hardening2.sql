-- 富格停車：安全補強第二版（2026-12-16，安全稽核後）
-- 這個檔案可以重複執行。請在網站新版上線「之後」再到 Supabase SQL Editor 執行
-- （新版會員中心會改用 fugo_my_rentals() 讀月租；舊版網頁在執行後會看不到自己的月租）。
--
-- 1. 最新消息：收回未登入者多餘的資料表權限（原本只靠 RLS 一層）
-- 2. 月租申請：改用觸發器把關，同時送出多筆也不能超過上限；加每日上限、起租日與「有開放月租」檢查
-- 3. 月租資料：會員改用 fugo_my_rentals() 讀自己的月租，讀不到後台的內部備註

-- ───────── 1. 最新消息最小權限 ─────────
revoke all on public.fugo_news from anon, authenticated;
grant select on public.fugo_news to anon;
grant select, insert, update, delete on public.fugo_news to authenticated;   -- 寫入仍受 RLS：只有管理員

-- 更新時間由資料庫填（和其他表一致）
drop trigger if exists fugo_news_touch on public.fugo_news;
create trigger fugo_news_touch before update on public.fugo_news
  for each row execute function public.fugo_touch_updated_at();

-- ───────── 2. 月租申請限制 ─────────
-- 先對「這位會員」上鎖再數筆數，所以同一瞬間送很多筆也只會一筆一筆檢查。
create or replace function public.fugo_apps_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  l record;
  today date := (now() at time zone 'Asia/Taipei')::date;
begin
  if uid is null then
    return new;   -- 資料庫擁有者在 SQL 後台手動新增，不受限制
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fugo_apply:' || uid::text, 0));

  select active, allow_monthly into l from public.fugo_lots where id = new.lot_id;
  if not found or not l.active or not l.allow_monthly then
    raise exception '這個停車場目前不開放月租申請';
  end if;
  if new.start_date is not null and new.start_date < today then
    raise exception '起租日不能早於今天';
  end if;
  if (select count(*) from public.fugo_applications a
      where a.user_id = uid and a.status = 'pending') >= 3 then
    raise exception '最多只能有 3 筆待處理的申請，請等客服處理或先取消舊的申請';
  end if;
  if (select count(*) from public.fugo_applications a
      where a.user_id = uid and a.created_at > now() - interval '24 hours') >= 10 then
    raise exception '今天的申請次數已達上限，請明天再試或聯絡客服';
  end if;
  return new;
end;
$$;
revoke all on function public.fugo_apps_before_insert() from public, anon, authenticated;

drop trigger if exists fugo_apps_before_insert on public.fugo_applications;
create trigger fugo_apps_before_insert before insert on public.fugo_applications
  for each row execute function public.fugo_apps_before_insert();

-- 管理員可以幫會員改申請的停車場（RLS：只有管理員能修改申請）
grant update (lot_id) on public.fugo_applications to authenticated;

-- ───────── 3. 會員讀自己的月租（不含內部備註） ─────────
create or replace function public.fugo_my_rentals()
returns table (
  id bigint, lot_name text, plate text, space_no text, monthly_fee integer,
  start_date date, end_date date, paid_until date, payment_status text, status text
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, l.name, r.plate, r.space_no, r.monthly_fee,
         r.start_date, r.end_date, r.paid_until, r.payment_status, r.status
  from public.fugo_rentals r
  join public.fugo_lots l on l.id = r.lot_id
  where r.user_id = auth.uid()
  order by r.end_date desc;
$$;
revoke all on function public.fugo_my_rentals() from public, anon;
grant execute on function public.fugo_my_rentals() to authenticated;

-- 月租資料表本身只剩管理員能直接讀
drop policy if exists "rentals_select_own_or_admin" on public.fugo_rentals;
drop policy if exists "rentals_select_admin" on public.fugo_rentals;
create policy "rentals_select_admin" on public.fugo_rentals
  for select to authenticated
  using ((select public.fugo_is_admin()));

-- 同一個車牌在同一座停車場不能重複申請月租：
-- 已經有「待處理／已聯絡」的申請，或已經有生效中的月租，就擋下新的申請。
create or replace function public.fugo_apps_no_duplicate_plate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(pg_catalog.hashtext(new.plate || ':' || new.lot_id::text));
  if exists (
    select 1 from public.fugo_applications a
    where a.plate = new.plate and a.lot_id = new.lot_id and a.status in ('pending', 'contacted')
  ) then
    raise exception 'plate_duplicate_application';
  end if;
  if exists (
    select 1 from public.fugo_rentals r
    where r.plate = new.plate and r.lot_id = new.lot_id and r.status = 'active'
  ) then
    raise exception 'plate_duplicate_rental';
  end if;
  return new;
end;
$$;
revoke all on function public.fugo_apps_no_duplicate_plate() from public, anon, authenticated;

drop trigger if exists fugo_apps_no_duplicate_plate on public.fugo_applications;
create trigger fugo_apps_no_duplicate_plate before insert on public.fugo_applications
  for each row execute function public.fugo_apps_no_duplicate_plate();

-- 會員手機不能和其他會員重複（Email 由 Supabase Auth 保證不重複）。
-- 用觸發器而不是唯一索引：既有的重複資料不會被擋，只擋之後新填或修改的手機。
create or replace function public.fugo_profiles_no_duplicate_phone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.phone is null then return new; end if;
  if tg_op = 'UPDATE' and new.phone is not distinct from old.phone then return new; end if;
  perform pg_advisory_xact_lock(pg_catalog.hashtext('fugo_phone:' || new.phone));
  if exists (select 1 from public.fugo_profiles p where p.phone = new.phone and p.id <> new.id) then
    raise exception 'phone_duplicate';
  end if;
  return new;
end;
$$;
revoke all on function public.fugo_profiles_no_duplicate_phone() from public, anon, authenticated;

drop trigger if exists fugo_profiles_no_duplicate_phone on public.fugo_profiles;
create trigger fugo_profiles_no_duplicate_phone before insert or update on public.fugo_profiles
  for each row execute function public.fugo_profiles_no_duplicate_phone();

-- 會員資料鎖定：姓名與手機都填過之後，會員不能自己再改（管理員與資料庫後台不受限）。
create or replace function public.fugo_profiles_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.full_name is not null and old.phone is not null
     and (new.full_name is distinct from old.full_name or new.phone is distinct from old.phone)
     and auth.uid() is not null and not public.fugo_is_admin() then
    raise exception 'profile_locked';
  end if;
  return new;
end;
$$;
revoke all on function public.fugo_profiles_lock() from public, anon, authenticated;

drop trigger if exists fugo_profiles_lock on public.fugo_profiles;
create trigger fugo_profiles_lock before update on public.fugo_profiles
  for each row execute function public.fugo_profiles_lock();

-- 管理員可以更正會員的姓名與手機（會員自己填完後就鎖定）。可改的欄位仍只有 full_name、phone。
drop policy if exists "profiles_admin_update" on public.fugo_profiles;
create policy "profiles_admin_update" on public.fugo_profiles
  for update to authenticated
  using ((select public.fugo_is_admin()))
  with check ((select public.fugo_is_admin()));

-- 用 LINE 登入的新帳號若填到已註冊過的手機，會引導改用原帳號登入再綁定 LINE。
-- 這個函式讓會員刪除「自己剛開出來的空帳號」：沒有 Email、沒填手機、沒有申請或月租才會刪。
create or replace function public.fugo_delete_my_empty_account()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then return false; end if;
  if exists (select 1 from auth.users u where u.id = uid and u.email is not null and u.email <> '') then return false; end if;
  if exists (select 1 from public.fugo_profiles p where p.id = uid and p.phone is not null) then return false; end if;
  if exists (select 1 from public.fugo_applications a where a.user_id = uid) then return false; end if;
  if exists (select 1 from public.fugo_rentals r where r.user_id = uid) then return false; end if;
  delete from auth.users where id = uid;
  return true;
end;
$$;
revoke all on function public.fugo_delete_my_empty_account() from public, anon;
grant execute on function public.fugo_delete_my_empty_account() to authenticated;

-- ───────── 繳費連結（合約建好後由管理員開放；見 migration fugo_rentals_pay_url） ─────────
alter table public.fugo_rentals
  add column if not exists pay_url text check (pay_url is null or (pay_url ~ '^https://[^\s<>"'']+$' and char_length(pay_url) <= 500));
-- fugo_my_rentals() 另回傳 pay_url
