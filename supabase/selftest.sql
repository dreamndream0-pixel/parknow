-- 富格停車：權限自我檢測
-- 用法：在 Supabase SQL Editor 執行  select fugo_private.selftest();
-- 會模擬會員、未登入、假管理員做各種攻擊，結果顯示在錯誤訊息裡；
-- 最後一定會丟出錯誤，所以所有測試資料自動復原，不會留在資料庫。
-- fugo_private 不對網站開放（anon / authenticated 沒有使用權）。
create schema if not exists fugo_private;
revoke all on schema fugo_private from public, anon, authenticated;

create or replace function fugo_private.selftest()
returns void
language plpgsql
set search_path = ''
as $function$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); adm uuid := gen_random_uuid(); fake_adm uuid := gen_random_uuid();
  r text := ''; n int; lot bigint; lot_off bigint; lot_nom bigint; ok boolean; app_b bigint;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at) values
    (a,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','selftest-a@test.invalid',now(),'{"full_name":"甲"}',now(),now()),
    (b,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','selftest-b@test.invalid',now(),'{}',now(),now()),
    (adm,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','selftest-boss@test.invalid',now(),'{}',now(),now()),
    (fake_adm,'00000000-0000-0000-0000-000000000000','authenticated','authenticated','selftest-fake@test.invalid',null,'{}',now(),now());
  insert into public.fugo_admins(email) values ('selftest-boss@test.invalid'), ('selftest-fake@test.invalid');
  insert into public.fugo_lots(name, active, allow_monthly) values ('selftest 月租場', true, true) returning id into lot;
  insert into public.fugo_lots(name, active) values ('selftest 關閉場', false) returning id into lot_off;
  insert into public.fugo_lots(name, active, allow_monthly) values ('selftest 無月租場', true, false) returning id into lot_nom;
  select count(*) into n from public.fugo_profiles where id in (a,b,adm); r := r || E'\n1 註冊自動建立會員資料=' || n || '/3';
  update public.fugo_profiles set full_name='甲', phone='0900000001' where id=a;

  -- ── 會員 B ──
  perform set_config('request.jwt.claims', json_build_object('sub',b,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin insert into public.fugo_applications(lot_id,plate) values (lot,'ABC-1234'); r:=r||E'\n2 資料未填就申請=被放行(危險)';
  exception when others then r:=r||E'\n2 資料未填就申請=擋下'; end;
  begin update public.fugo_profiles set email='hacker@x.com' where id=b; r:=r||E'\n3 竄改自己Email=被放行(危險)';
  exception when others then r:=r||E'\n3 竄改自己Email=擋下'; end;
  update public.fugo_profiles set full_name='乙', phone='0911222333' where id=b;
  insert into public.fugo_applications(lot_id,plate) values (lot,'BBB-2222');
  select id into app_b from public.fugo_applications where plate='BBB-2222' and user_id=b;
  select count(*) into n from public.fugo_profiles; r:=r||E'\n4 會員看得到幾筆會員資料=' || n || '（應為1）';
  update public.fugo_profiles set full_name='被改' where id=a; get diagnostics n = row_count; r:=r||E'\n5 改別人的資料=' || n || '筆（應為0）';
  begin insert into public.fugo_rentals(lot_id,tenant_name,phone,plate,start_date,end_date) values (lot,'x','0900000000','X-1',current_date,current_date); r:=r||E'\n6 會員新增月租=被放行(危險)';
  exception when others then r:=r||E'\n6 會員新增月租=擋下'; end;
  begin insert into public.fugo_applications(lot_id,plate,status) values (lot,'CCC-3333','approved'); r:=r||E'\n7 自己把申請設成已成立=被放行(危險)';
  exception when others then r:=r||E'\n7 自己把申請設成已成立=擋下'; end;
  begin insert into public.fugo_applications(lot_id,plate,user_id) values (lot,'DDD-4444',a); r:=r||E'\n8 冒名替別人申請=被放行(危險)';
  exception when others then r:=r||E'\n8 冒名替別人申請=擋下'; end;
  begin update public.fugo_applications set status='approved' where id=app_b; get diagnostics n = row_count; r:=r||E'\n9 自己核准自己的申請=' || n || '筆（應為0或擋下）';
  exception when others then r:=r||E'\n9 自己核准自己的申請=擋下'; end;
  begin update public.fugo_applications set lot_id=lot_nom where id=app_b; get diagnostics n = row_count; r:=r||E'\n44 會員自己改申請的停車場=' || n || '筆（應為0或擋下）';
  exception when others then r:=r||E'\n44 會員自己改申請的停車場=擋下'; end;
  begin insert into public.fugo_applications(lot_id,plate) values (lot_off,'EEE-5555'); r:=r||E'\n10 申請已關閉的停車場=被放行(危險)';
  exception when others then r:=r||E'\n10 申請已關閉的停車場=擋下'; end;
  begin insert into public.fugo_applications(lot_id,plate) values (lot_nom,'EEE-6666'); r:=r||E'\n34 申請沒開放月租的停車場=被放行(危險)';
  exception when others then r:=r||E'\n34 申請沒開放月租的停車場=擋下'; end;
  begin insert into public.fugo_applications(lot_id,plate,start_date) values (lot,'EEE-7777',current_date - 30); r:=r||E'\n35 起租日填過去的日期=被放行(危險)';
  exception when others then r:=r||E'\n35 起租日填過去的日期=擋下'; end;
  insert into public.fugo_applications(lot_id,plate) values (lot,'FFF-0001');
  insert into public.fugo_applications(lot_id,plate) values (lot,'FFF-0002');
  begin insert into public.fugo_applications(lot_id,plate) values (lot,'FFF-0003'); r:=r||E'\n11 第4筆待處理申請=被放行(危險)';
  exception when others then r:=r||E'\n11 第4筆待處理申請=擋下'; end;
  begin perform * from public.fugo_admins; r:=r||E'\n12 讀管理員名單=被放行(危險)';
  exception when others then r:=r||E'\n12 讀管理員名單=擋下'; end;
  begin insert into public.fugo_admins(email) values ('selftest-b@test.invalid'); r:=r||E'\n13 把自己加成管理員=被放行(危險)';
  exception when others then r:=r||E'\n13 把自己加成管理員=擋下'; end;
  begin perform * from public.fugo_audit_log; get diagnostics n = row_count; r:=r||E'\n14 讀操作紀錄=' || n || '筆（應為0）';
  exception when others then r:=r||E'\n14 讀操作紀錄=擋下'; end;
  begin delete from public.fugo_audit_log; r:=r||E'\n15 刪除操作紀錄=被放行(危險)';
  exception when others then r:=r||E'\n15 刪除操作紀錄=擋下'; end;
  begin update public.fugo_lots set name='駭' where id=lot; get diagnostics n = row_count; r:=r||E'\n16 會員改停車場=' || n || '筆（應為0）';
  exception when others then r:=r||E'\n16 會員改停車場=擋下'; end;
  begin truncate public.fugo_rentals; r:=r||E'\n17 清空月租表=被放行(危險)';
  exception when others then r:=r||E'\n17 清空月租表=擋下'; end;
  select public.fugo_is_admin() into ok; r:=r||E'\n18 會員是否被當成管理員=' || ok;
  begin insert into public.fugo_news(title, body) values ('駭', '駭'); r:=r||E'\n36 會員新增最新消息=被放行(危險)';
  exception when others then r:=r||E'\n36 會員新增最新消息=擋下'; end;
  begin update public.fugo_news set title='駭'; get diagnostics n = row_count; r:=r||E'\n37 會員改最新消息=' || n || '筆（應為0）';
  exception when others then r:=r||E'\n37 會員改最新消息=擋下'; end;
  execute 'reset role';

  -- ── Email 未驗證但在管理員名單 ──
  perform set_config('request.jwt.claims', json_build_object('sub',fake_adm,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  select public.fugo_is_admin() into ok; r:=r||E'\n19 未驗證Email冒充管理員=' || ok || '（應為false）';
  execute 'reset role';

  -- ── 管理員 ──
  perform set_config('request.jwt.claims', json_build_object('sub',adm,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  select public.fugo_is_admin() into ok; r:=r||E'\n20 真管理員=' || ok;
  insert into public.fugo_rentals(lot_id,user_id,tenant_name,phone,plate,start_date,end_date,monthly_fee,note) values (lot,b,'乙','0911222333','BBB-2222',current_date,current_date+30,3000,'內部備註');
  update public.fugo_applications set status='contacted', admin_note='已來電' where id=app_b;
  update public.fugo_applications set lot_id=lot_nom where id=app_b; get diagnostics n = row_count; r:=r||E'\n45 管理員幫會員改申請的停車場=' || n || '筆（應為1）';
  select count(*) into n from public.fugo_applications where user_id=b; r:=r||E'\n21 管理員看得到會員B的申請=' || n || '（應為3）';
  select count(*) into n from public.fugo_rentals where user_id=b; r:=r||E'\n38 管理員看得到會員B的月租=' || n || '（應為1）';
  select count(*) into n from public.fugo_audit_log where actor=adm; r:=r||E'\n22 管理員操作有留紀錄=' || n || '筆';
  begin delete from public.fugo_audit_log; get diagnostics n = row_count; r:=r||E'\n23 管理員刪操作紀錄=' || n || '筆（應為0或擋下）';
  exception when others then r:=r||E'\n23 管理員刪操作紀錄=擋下'; end;
  execute 'reset role';

  -- ── 會員 A 看不到 B ──
  perform set_config('request.jwt.claims', json_build_object('sub',a,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.fugo_applications; r:=r||E'\n24 會員A看得到別人的申請=' || n || '（應為0）';
  select count(*) into n from public.fugo_rentals; r:=r||E'\n25 會員A直接讀月租表=' || n || '（應為0）';
  select count(*) into n from public.fugo_my_rentals(); r:=r||E'\n39 會員A用 fugo_my_rentals 看到別人的月租=' || n || '（應為0）';
  begin perform public.fugo_cancel_application(app_b); r:=r||E'\n26 取消別人的申請=被放行(危險)';
  exception when others then r:=r||E'\n26 取消別人的申請=擋下'; end;
  execute 'reset role';

  -- ── B 看得到自己的月租，但讀不到內部備註 ──
  perform set_config('request.jwt.claims', json_build_object('sub',b,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.fugo_my_rentals(); r:=r||E'\n27 會員B看得到自己的月租=' || n || '（應為1）';
  select count(*) into n from public.fugo_rentals; r:=r||E'\n40 會員B直接讀月租表（含內部備註）=' || n || '（應為0）';
  execute 'reset role';

  -- ── 未登入 ──
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
  select count(*) into n from public.fugo_lots where id in (lot, lot_off, lot_nom); r:=r||E'\n28 未登入看得到的測試停車場=' || n || '（應為2，不含關閉場）';
  begin perform * from public.fugo_profiles; r:=r||E'\n29 未登入讀會員=被放行(危險)'; exception when others then r:=r||E'\n29 未登入讀會員=擋下'; end;
  begin perform * from public.fugo_rentals; r:=r||E'\n30 未登入讀月租=被放行(危險)'; exception when others then r:=r||E'\n30 未登入讀月租=擋下'; end;
  begin perform * from public.fugo_applications; r:=r||E'\n31 未登入讀申請=被放行(危險)'; exception when others then r:=r||E'\n31 未登入讀申請=擋下'; end;
  begin perform public.fugo_is_admin(); r:=r||E'\n32 未登入呼叫管理員檢查=被放行（正常，回傳 false）'; exception when others then r:=r||E'\n32 未登入呼叫管理員檢查=擋下'; end;
  begin insert into public.fugo_lots(name) values ('x'); r:=r||E'\n33 未登入新增停車場=被放行(危險)'; exception when others then r:=r||E'\n33 未登入新增停車場=擋下'; end;
  begin insert into public.fugo_news(title, body) values ('駭', '駭'); r:=r||E'\n41 未登入新增最新消息=被放行(危險)'; exception when others then r:=r||E'\n41 未登入新增最新消息=擋下'; end;
  begin truncate public.fugo_news; r:=r||E'\n42 未登入清空最新消息=被放行(危險)'; exception when others then r:=r||E'\n42 未登入清空最新消息=擋下'; end;
  begin perform * from public.fugo_my_rentals(); r:=r||E'\n43 未登入呼叫 fugo_my_rentals=被放行(危險)'; exception when others then r:=r||E'\n43 未登入呼叫 fugo_my_rentals=擋下'; end;
  execute 'reset role';

  raise exception 'SELFTEST（全部已復原）:%', r;
end;
$function$;

revoke all on function fugo_private.selftest() from public, anon, authenticated;
