-- 0033: fixes from the backend security review (Dec 2026)
--  H1  family quests: joining by code makes you a child (a parent promotes), and family-quest EXP has a daily cap
--  H2  cards only come out of the channel they were made for (draw pool / mission unlocks / monthly track)
--  M1  association reward card goes back to stock when a quest is suspended
--  M2  partner exchange: two identical requests at once can't both credit
--  M3  regional admins: a quest with no location is NOT inside their area
--  M4  drop the old 2-argument assign_staff (it made every 2-arg call ambiguous)
--  M5  ID card + selfie readable only by KYC reviewers; other reviewers see only their own file types
--  M6  buy_license: row locks, atomic charge, an approval can be used once
--  L1  new functions are no longer executable by anon by default; tighten the ones that slipped
--  L3  transfer_crystal: daily limit can't be beaten with parallel sends
--  L5  can't approve your own license; banned players can't post family quests or fund guilds
--  L6  a push subscription only moves to another account if the caller also holds its keys

-- ---------- H1: family ----------
create or replace function public.join_family(p_code text, p_role text default 'child')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public._assert_active();
  select id into v_id from families where join_code = upper(trim(p_code));
  if v_id is null then raise exception 'family code not found'; end if;
  if public.my_family() is not null then raise exception 'already in a family'; end if;
  -- everyone who joins with a code starts as a child; an existing parent can promote them (set_family_role)
  insert into family_members (user_id, family_id, role) values (auth.uid(), v_id, 'child')
  on conflict (user_id) do update set family_id = excluded.family_id, role = 'child', joined_at = now(), left_at = null;
  return v_id;
end $$;

create or replace function public.set_family_role(p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._assert_active(); v_fam uuid := public.my_family();
begin
  if p_role not in ('parent', 'child') then raise exception 'bad role'; end if;
  if v_fam is null or not exists (select 1 from family_members where user_id = v_uid and family_id = v_fam and role = 'parent' and left_at is null) then
    raise exception 'parents only';
  end if;
  if p_user = v_uid then raise exception 'cannot change your own role'; end if;
  update family_members set role = p_role where user_id = p_user and family_id = v_fam and left_at is null;
  if not found then raise exception 'not a member'; end if;
end $$;
revoke all on function public.set_family_role(uuid, text) from public, anon;
grant execute on function public.set_family_role(uuid, text) to authenticated;

do $$
declare def text; newdef text;
begin
  -- banned players can't post family quests
  def := pg_get_functiondef('public.post_family_quest(text,text,bigint,integer)'::regprocedure);
  newdef := replace(def, 'v_uid uuid := auth.uid();', 'v_uid uuid := public._assert_active();');
  if newdef = def then raise exception 'post_family_quest: anchor not found'; end if;
  execute newdef;

  -- family-quest EXP: at most family_exp_daily_cap per worker per Bangkok day (two accounts swapping quests used to farm forever)
  def := pg_get_functiondef('public._settle(uuid,integer,text)'::regprocedure);
  newdef := replace(def,
    'v_exp := q.reward_exp + (q.reward_exp * coalesce(v_pct, 0)) / 100;',
    'v_exp := q.reward_exp + (q.reward_exp * coalesce(v_pct, 0)) / 100;
    if q.family_id is not null then
      v_exp := least(v_exp, greatest(0, _setting_int(''family_exp_daily_cap'', 100) - coalesce((
        select sum(x.reward_exp) from quests x
         where x.worker_id = q.worker_id and x.family_id is not null and x.status = ''completed''
           and x.completed_at >= (date_trunc(''day'', now() at time zone ''Asia/Bangkok'') at time zone ''Asia/Bangkok'')), 0)));
    end if;');
  if newdef = def then raise exception '_settle: exp line not found'; end if;
  execute newdef;
end $$;
insert into public.app_settings (key, value) values ('family_exp_daily_cap', '100') on conflict (key) do nothing;

-- ---------- H2: card channels ----------
alter table public.job_cards alter column source drop default;   -- a new card must say where it comes from
update public.job_cards set in_pack = (source = 'draw');

create or replace function public._unlock_cards(p_user uuid, p_cat text, p_done integer)
returns void language sql security definer set search_path = public as $$
  insert into user_cards (user_id, card_id)
  select p_user, jc.id from job_cards jc
   where jc.source = 'mission' and jc.category = p_cat and jc.unlock_count > 0 and jc.unlock_count <= p_done
  on conflict do nothing;
$$;

do $$
declare def text; newdef text;
begin
  def := pg_get_functiondef('public.draw_card()'::regprocedure);
  newdef := replace(def, 'from job_cards where in_pack and rarity = v_rarity', 'from job_cards where in_pack and source = ''draw'' and rarity = v_rarity');
  if newdef = def then raise exception 'draw_card: anchor not found'; end if;
  execute newdef;

  def := pg_get_functiondef('public.claim_monthly_track(integer)'::regprocedure);
  newdef := replace(def, 'from job_cards where rarity = ''ไม่ธรรมดา''', 'from job_cards where source = ''draw'' and rarity = ''ไม่ธรรมดา''');
  if newdef = def then raise exception 'claim_monthly_track: anchor not found'; end if;
  execute newdef;
end $$;

-- ---------- M1: suspended quests return the association card ----------
do $$
declare def text; newdef text;
begin
  def := pg_get_functiondef('public._quest_card_settle()'::regprocedure);
  newdef := replace(def, 'elsif new.status = ''cancelled'' then', 'elsif new.status in (''cancelled'', ''suspended'') then');
  if newdef = def then raise exception '_quest_card_settle: anchor not found'; end if;
  execute newdef;
end $$;

-- ---------- M2: partner exchange, one credit per reference even under parallel retries ----------
do $$
declare def text; newdef text;
begin
  def := pg_get_functiondef('public.svc_exchange_in(text,text,text,numeric)'::regprocedure);
  newdef := replace(def, '  select * into prev from exchange_in where partner_id = p_partner and partner_ref = p_ref;',
    '  perform pg_advisory_xact_lock(hashtextextended(''xin:'' || p_partner || '':'' || p_ref, 0));
  select * into prev from exchange_in where partner_id = p_partner and partner_ref = p_ref;');
  if newdef = def then raise exception 'svc_exchange_in: anchor not found'; end if;
  execute newdef;
end $$;

-- ---------- M3: geo-scoped admins ----------
create or replace function public._in_geo_scope(p_region text, p_province text, p_district text, p_subdistrict text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case s.role_id
      when 'continent_admin' then true
      when 'country_admin' then true
      when 'region_admin' then coalesce(s.scope_value = p_region, false)
      when 'province_admin' then coalesce(s.scope_value = p_province, false)
      when 'district_admin' then coalesce(s.scope_value = p_district, false)
      when 'subdistrict_admin' then coalesce(s.scope_value = p_subdistrict, false)
      else true
    end
    from public.staff_members s where s.user_id = auth.uid()
  ), true);
$$;

-- ---------- M4 ----------
drop function if exists public.assign_staff(uuid, text);

-- ---------- M5: private-docs ----------
drop policy if exists "rlq private-docs read own or reviewers" on storage.objects;
create policy "rlq private-docs read own or reviewers" on storage.objects for select to authenticated using (
  bucket_id = 'private-docs' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or has_perm('u.kyc', 'view')
    or (has_perm('c.review', 'view') and split_part(name, '/', 2) ~ '^(career|portfolio|license)-')
    or (has_perm('m.topup', 'view') and split_part(name, '/', 2) like 'slip-%')
  ));

-- ---------- M6 + L5: licenses ----------
alter table public.license_applications drop constraint if exists license_applications_status_check;
alter table public.license_applications add constraint license_applications_status_check check (status in ('pending', 'approved', 'rejected', 'used'));

create or replace function public.buy_license(p_app uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._assert_verified(); app license_applications%rowtype; lt license_titles%rowtype;
begin
  perform 1 from profiles where id = v_uid for update;
  select * into app from license_applications where id = p_app and user_id = v_uid and status = 'approved' for update;
  if not found then raise exception 'request not pending'; end if;
  if exists (select 1 from user_licenses where user_id = v_uid and occupation_id = app.occupation_id and revoked_at is null) then
    raise exception 'already owned';
  end if;
  select * into lt from license_titles where occupation_id = app.occupation_id for update;
  if lt.slots_total is not null and
     (select count(*) from user_licenses where occupation_id = lt.occupation_id and revoked_at is null) >= lt.slots_total then
    raise exception 'sold out';
  end if;
  update wallets set gold = gold - lt.price_gold, updated_at = now() where user_id = v_uid and gold >= lt.price_gold;
  if not found then raise exception 'not enough gold'; end if;
  perform _ledger(v_uid, 'license_purchase', -lt.price_gold, 0, null, null, lt.occupation_id);
  insert into user_licenses (user_id, occupation_id, granted_at, revoked_at) values (v_uid, lt.occupation_id, now(), null)
  on conflict (user_id, occupation_id) do update set granted_at = now(), revoked_at = null;
  update license_applications set status = 'used' where id = app.id;   -- a revoked license needs a fresh review
  perform _audit('license.buy', 'user', v_uid::text, jsonb_build_object('occupation', lt.occupation_id, 'price_gold', lt.price_gold));
end $$;

do $$
declare def text; newdef text;
begin
  def := pg_get_functiondef('public.review_license(uuid,boolean,text)'::regprocedure);
  newdef := replace(def, '  if not found then raise exception ''request not pending''; end if;',
    '  if not found then raise exception ''request not pending''; end if;
  if r.user_id = auth.uid() then raise exception ''cannot review your own request''; end if;');
  if newdef = def then raise exception 'review_license: anchor not found'; end if;
  execute newdef;
end $$;

-- ---------- L3 ----------
do $$
declare def text; newdef text;
begin
  def := pg_get_functiondef('public.transfer_crystal(text,bigint,text)'::regprocedure);
  newdef := replace(def, '  select coalesce(-sum(crystal_delta), 0) into v_today',
    '  perform 1 from profiles where id = v_uid for update;
  select coalesce(-sum(crystal_delta), 0) into v_today');
  if newdef = def then raise exception 'transfer_crystal: anchor not found'; end if;
  execute newdef;
end $$;

-- ---------- L5: guild fund ----------
create or replace function public.contribute_guild(p_amount bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._assert_active(); v_g uuid := public.my_guild();
begin
  if v_g is null then raise exception 'not in a guild'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'amount must be positive'; end if;
  update wallets set gold = gold - p_amount, updated_at = now() where user_id = v_uid and gold >= p_amount;
  if not found then raise exception 'not enough gold'; end if;
  update guilds set fund_gold = fund_gold + p_amount where id = v_g;
  perform _ledger(v_uid, 'guild_contribute', -p_amount, 0, null, null, v_g::text);
end $$;

-- ---------- L6: push subscriptions ----------
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._assert_active(); cur push_subscriptions%rowtype;
begin
  select * into cur from push_subscriptions where endpoint = p_endpoint for update;
  if not found then
    insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (v_uid, p_endpoint, p_p256dh, p_auth);
  elsif cur.user_id = v_uid or (cur.p256dh = p_p256dh and cur.auth = p_auth) then
    -- same account, or the same browser now signed in as someone else (it holds the subscription's keys)
    update push_subscriptions set user_id = v_uid, p256dh = p_p256dh, auth = p_auth, active = true where endpoint = p_endpoint;
  else
    raise exception 'forbidden';
  end if;
end $$;

-- ---------- L1: execute grants ----------
alter default privileges revoke execute on functions from public;
do $$
declare f text;
begin
  foreach f in array array['public.set_birthdate(date)', 'public.guild_birthdays()', 'public.admin_birthdays()',
                           'public.assign_staff(uuid,text,text,text)', 'public.is_god()', 'public._in_geo_scope(text,text,text,text)'] loop
    if to_regprocedure(f) is not null then
      execute format('revoke all on function %s from public, anon', f);
      execute format('grant execute on function %s to authenticated, service_role', f);
    end if;
  end loop;
end $$;
