-- 0034: GPS anti-spoofing (server side)
-- A phone's GPS can never be proven genuine from a web page, so this makes faking it costly and
-- stops the cheap attacks:
--   1. log_walk used to trust the distance + duration the client sent -> anyone could call it directly.
--      Now the server times the walk itself (start_walk) and re-measures the distance from the GPS track.
--   2. defeat_monster trusted the client's fight duration -> now timed by the server (start_fight).
--   3. every location-based action goes through _geo_gate: bad accuracy, and "teleporting" between two
--      actions (impossible speed vs the last known position), are refused.
--   4. set_place can't be used to park "home" wherever you happen to be spoofing.

insert into public.app_settings (key, value) values
  ('geo_max_accuracy_m', '100'),     -- worse GPS accuracy than this is refused
  ('geo_max_speed_ms', '40'),        -- 144 km/h between two actions
  ('geo_window_h', '6')              -- how far back "last known position" counts
on conflict (key) do nothing;

create table if not exists public.location_pings (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default now(),
  lat double precision not null,
  lng double precision not null,
  accuracy_m double precision,
  source text not null
);
create index if not exists location_pings_user_at on public.location_pings (user_id, at desc);
alter table public.location_pings enable row level security;   -- no policies: only SECURITY DEFINER functions touch it
revoke all on public.location_pings from anon, authenticated;

-- ---------- the gate ----------
create or replace function public._geo_gate(p_uid uuid, p_lat double precision, p_lng double precision, p_acc double precision, p_source text)
returns void language plpgsql security definer set search_path = public as $$
declare v_last location_pings%rowtype; v_dt numeric; v_speed numeric;
begin
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180
     or p_lat::text in ('NaN', 'Infinity', '-Infinity') or p_lng::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'location required';
  end if;
  if p_acc is not null and (p_acc < 0 or p_acc > _setting_int('geo_max_accuracy_m', 100)) then
    raise exception 'gps accuracy too low';
  end if;
  select * into v_last from location_pings
   where user_id = p_uid and at > now() - make_interval(hours => _setting_int('geo_window_h', 6))
   order by at desc limit 1;
  if found then
    v_dt := greatest(5, extract(epoch from now() - v_last.at));
    v_speed := _distance_m(p_lat, p_lng, v_last.lat, v_last.lng) / v_dt;
    if v_speed > _setting_int('geo_max_speed_ms', 40) then raise exception 'location jump detected'; end if;
  end if;
  insert into location_pings (user_id, lat, lng, accuracy_m, source) values (p_uid, p_lat, p_lng, p_acc, p_source);
  delete from location_pings where user_id = p_uid and at < now() - interval '30 days';
end $$;
revoke all on function public._geo_gate(uuid, double precision, double precision, double precision, text) from public, anon, authenticated;

-- ---------- monsters: server-timed fights ----------
create table if not exists public.monster_fights (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  monster_id uuid not null references public.monsters(id) on delete cascade,
  started_at timestamptz not null default now(),
  lat double precision not null,
  lng double precision not null
);
alter table public.monster_fights enable row level security;
revoke all on public.monster_fights from anon, authenticated;

create or replace function public.start_fight(p_monster uuid, p_lat double precision, p_lng double precision, p_acc double precision default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._assert_active(); m monsters%rowtype;
begin
  select * into m from monsters where id = p_monster and active;
  if not found then raise exception 'monster not found'; end if;
  if p_acc is null then raise exception 'gps accuracy too low'; end if;
  perform 1 from profiles where id = v_uid for update;
  perform public._geo_gate(v_uid, p_lat, p_lng, p_acc, 'fight_start');
  if _distance_m(p_lat, p_lng, m.lat, m.lng) > _setting_int('monster_radius_m', 60) then raise exception 'too far from monster'; end if;
  if exists (select 1 from monster_kills where user_id = v_uid and monster_id = m.id
              and killed_at > now() - make_interval(mins => _setting_int('monster_cooldown_min', 240))) then
    raise exception 'monster is resting';
  end if;
  insert into monster_fights (user_id, monster_id, started_at, lat, lng) values (v_uid, m.id, now(), p_lat, p_lng)
  on conflict (user_id) do update set monster_id = excluded.monster_id, started_at = excluded.started_at, lat = excluded.lat, lng = excluded.lng;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.start_fight(uuid, double precision, double precision, double precision) from public, anon;
grant execute on function public.start_fight(uuid, double precision, double precision, double precision) to authenticated;

create or replace function public.defeat_monster(p_monster uuid, p_lat double precision, p_lng double precision, p_taps int, p_duration_s numeric, p_acc double precision default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._assert_active(); m monsters%rowtype; f monster_fights%rowtype; v_level int; v_id bigint; v_elapsed numeric;
begin
  select * into m from monsters where id = p_monster and active;
  if not found then raise exception 'monster not found'; end if;
  perform 1 from profiles where id = v_uid for update;  -- one fight at a time per player
  select * into f from monster_fights where user_id = v_uid and monster_id = m.id;
  if not found then raise exception 'fight not started'; end if;
  delete from monster_fights where user_id = v_uid;      -- a fight can be claimed once
  v_elapsed := extract(epoch from now() - f.started_at); -- the SERVER's clock, not the client's
  if v_elapsed > 1800 then raise exception 'fight expired'; end if;
  if p_acc is null then raise exception 'gps accuracy too low'; end if;
  perform public._geo_gate(v_uid, p_lat, p_lng, p_acc, 'fight_end');
  if _distance_m(p_lat, p_lng, m.lat, m.lng) > _setting_int('monster_radius_m', 60) then raise exception 'too far from monster'; end if;
  if exists (select 1 from monster_kills where user_id = v_uid and monster_id = m.id
              and killed_at > now() - make_interval(mins => _setting_int('monster_cooldown_min', 240))) then
    raise exception 'monster is resting';
  end if;
  if (select count(*) from monster_kills where user_id = v_uid and day = _bkk_day()) >= _setting_int('monster_daily_max', 10) then
    raise exception 'daily monster limit';
  end if;
  if p_taps is null or p_taps < greatest(1, m.hp / 4) or v_elapsed < greatest(3, m.hp * 0.1) then raise exception 'fight too short'; end if;
  if p_taps > v_elapsed * 12 + 5 then raise exception 'fight too short'; end if;   -- more than ~12 attacks a second isn't a thumb

  insert into monster_kills (user_id, monster_id, day, lat, lng, exp, gold)
  values (v_uid, m.id, _bkk_day(), p_lat, p_lng, m.exp, m.gold) returning id into v_id;
  v_level := _grant_exp(v_uid, m.exp);
  if m.gold > 0 then
    update wallets set gold = gold + m.gold, updated_at = now() where user_id = v_uid;
    perform _ledger(v_uid, 'monster', m.gold, 0, null, null, m.name);
  end if;
  return jsonb_build_object('id', v_id, 'exp', m.exp, 'gold', m.gold, 'level', v_level);
end $$;
drop function if exists public.defeat_monster(uuid, double precision, double precision, int, numeric);
revoke all on function public.defeat_monster(uuid, double precision, double precision, int, numeric, double precision) from public, anon;
grant execute on function public.defeat_monster(uuid, double precision, double precision, int, numeric, double precision) to authenticated;

-- ---------- walking: server-timed, distance re-measured from the track ----------
create table if not exists public.walk_sessions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  habit_id text not null,
  started_at timestamptz not null default now(),
  lat double precision not null,
  lng double precision not null
);
alter table public.walk_sessions enable row level security;
revoke all on public.walk_sessions from anon, authenticated;

create or replace function public.start_walk(p_habit text, p_lat double precision, p_lng double precision, p_acc double precision default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := public._assert_active(); h habit_templates%rowtype; v_block text;
begin
  select * into h from habit_templates where id = p_habit and verify = 'gps';
  if not found then raise exception 'habit not found'; end if;
  if p_acc is null then raise exception 'gps accuracy too low'; end if;
  perform 1 from profiles where id = v_uid for update;
  v_block := _habit_block(v_uid, h);
  if v_block is not null then raise exception '%', v_block; end if;
  perform public._geo_gate(v_uid, p_lat, p_lng, p_acc, 'walk_start');
  insert into walk_sessions (user_id, habit_id, started_at, lat, lng) values (v_uid, h.id, now(), p_lat, p_lng)
  on conflict (user_id) do update set habit_id = excluded.habit_id, started_at = excluded.started_at, lat = excluded.lat, lng = excluded.lng;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.start_walk(text, double precision, double precision, double precision) from public, anon;
grant execute on function public.start_walk(text, double precision, double precision, double precision) to authenticated;

-- p_track: [[lat, lng, seconds_since_start, accuracy_m], ...]
create or replace function public.log_walk(p_habit text, p_distance_m numeric, p_duration_s int, p_track jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._assert_active();
  h habit_templates%rowtype; w walk_sessions%rowtype; v_block text; v_exp int; v_room int; v_id bigint;
  v_elapsed numeric; v_n int; i int; v_total double precision := 0; v_maxd double precision := 0; v_d double precision; v_dt numeric;
  v_lat double precision; v_lng double precision; v_t numeric; v_plat double precision; v_plng double precision; v_pt numeric := 0;
  v_first boolean := true; v_lastlat double precision; v_lastlng double precision;
begin
  select * into h from habit_templates where id = p_habit and verify = 'gps';
  if not found then raise exception 'habit not found'; end if;
  perform 1 from profiles where id = v_uid for update;  -- one log at a time per player
  select * into w from walk_sessions where user_id = v_uid and habit_id = h.id;
  if not found then raise exception 'walk not started'; end if;
  delete from walk_sessions where user_id = v_uid;
  v_block := _habit_block(v_uid, h);
  if v_block is not null then raise exception '%', v_block; end if;

  v_elapsed := extract(epoch from now() - w.started_at);  -- the SERVER's clock
  if v_elapsed > 4 * 3600 then raise exception 'walk expired'; end if;
  if v_elapsed < h.target_m / 4.0 then raise exception 'too fast to be walking'; end if;
  if p_track is null or jsonb_typeof(p_track) <> 'array' then raise exception 'invalid walk data'; end if;
  v_n := jsonb_array_length(p_track);
  if v_n < 3 or v_n > 3000 then raise exception 'invalid walk data'; end if;

  v_plat := w.lat; v_plng := w.lng;
  for i in 0 .. v_n - 1 loop
    v_lat := (p_track -> i ->> 0)::double precision;
    v_lng := (p_track -> i ->> 1)::double precision;
    v_t   := (p_track -> i ->> 2)::numeric;
    if v_lat is null or v_lng is null or v_t is null or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
      raise exception 'invalid walk data';
    end if;
    if v_t < v_pt or v_t > v_elapsed + 30 then raise exception 'invalid walk data'; end if;   -- time only moves forward, never past "now"
    v_dt := greatest(1, v_t - v_pt);
    v_d := _distance_m(v_lat, v_lng, v_plat, v_plng);
    if v_d / v_dt > 8 then raise exception 'location jump detected'; end if;                  -- not even a sprint
    if v_d >= 2 then v_total := v_total + v_d; end if;                                        -- under 2 m is GPS jitter
    v_maxd := greatest(v_maxd, _distance_m(v_lat, v_lng, w.lat, w.lng));
    v_plat := v_lat; v_plng := v_lng; v_pt := v_t; v_lastlat := v_lat; v_lastlng := v_lng;
  end loop;

  if v_total < h.target_m * 0.95 then raise exception 'not far enough yet'; end if;
  if v_total / greatest(1, v_pt) > 4.0 then raise exception 'too fast to be walking'; end if;
  if v_maxd < h.target_m * 0.25 then raise exception 'not moving'; end if;                    -- jittering on the spot isn't a walk
  perform public._geo_gate(v_uid, v_lastlat, v_lastlng, null, 'walk_end');

  v_room := greatest(0, _setting_int('habit_exp_cap', 60) - _habit_exp_today(v_uid));
  v_exp := least(h.exp, v_room);
  insert into habit_logs (user_id, habit_id, day, logged_at, exp, status)
  values (v_uid, h.id, _bkk_day(), _clock(), v_exp, 'ok')
  returning id into v_id;
  if v_exp > 0 then perform _grant_exp(v_uid, v_exp); end if;
  return jsonb_build_object('id', v_id, 'exp', v_exp, 'status', 'ok', 'capped', v_exp < h.exp, 'distance_m', round(v_total));
end $$;
drop function if exists public.log_walk(text, numeric, int);
revoke all on function public.log_walk(text, numeric, int, jsonb) from public, anon;
grant execute on function public.log_walk(text, numeric, int, jsonb) to authenticated;

-- ---------- the other location actions go through the gate too ----------
do $$
declare def text; newdef text;
begin
  def := pg_get_functiondef('public.log_habit(text,double precision,double precision,text)'::regprocedure);
  newdef := replace(def, 'if p_lat is null or p_lng is null then raise exception ''location required''; end if;',
    'if p_lat is null or p_lng is null then raise exception ''location required''; end if;
    perform public._geo_gate(v_uid, p_lat, p_lng, null, ''habit'');');
  if newdef = def then raise exception 'log_habit: anchor not found'; end if;
  execute newdef;

  def := pg_get_functiondef('public.check_in(uuid,double precision,double precision,text)'::regprocedure);
  newdef := replace(def, 'if p_lat is null or p_lng is null then raise exception ''location required''; end if;',
    'if p_lat is null or p_lng is null then raise exception ''location required''; end if;
    perform public._geo_gate(v_uid, p_lat, p_lng, null, ''check_in'');');
  if newdef = def then raise exception 'check_in: anchor not found'; end if;
  execute newdef;

  -- "home" can only be set where you actually are: gate it, so it can't be parked anywhere while spoofing
  def := pg_get_functiondef('public.set_place(text,double precision,double precision)'::regprocedure);
  newdef := replace(def, 'if p_lat is null or p_lng is null then raise exception ''location required''; end if;',
    'if p_lat is null or p_lng is null then raise exception ''location required''; end if;
  perform public._geo_gate(v_uid, p_lat, p_lng, null, ''set_place'');');
  if newdef = def then raise exception 'set_place: anchor not found'; end if;
  execute newdef;
end $$;
