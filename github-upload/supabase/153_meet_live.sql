-- 153 · Meet-day features
--   1. Live meet reports: lot full / meet moved / meet ended / asked to leave, confirmed or cleared by other drivers,
--      +50 RP to the reporter when someone else confirms, shown on the meet page and the map pin.
--   2. Leave-by reminders: when a driver taps Going, the app estimates their drive and we push "time to roll"
--      shortly before they need to leave (replaces the generic 1-hour reminder for that driver).
--   3. Parking notes on each meet (where to park, overflow, lots to avoid), set by hosts.
--   4. "Picked for you": upcoming meets ranked by the meet styles, hosts and friends a driver goes with.
-- Everything goes through security-definer functions; the new tables have RLS on and no direct access.

-- ============================================================ 3. parking notes
alter table public.meets add column if not exists parking jsonb;

create or replace function public.set_meet_parking(p_meet uuid, p_main text, p_overflow text default null, p_avoid text default null)
returns text language plpgsql security definer set search_path to 'public' as $$
declare a text := nullif(btrim(regexp_replace(coalesce(p_main, ''), '\s+', ' ', 'g')), '');
        b text := nullif(btrim(regexp_replace(coalesce(p_overflow, ''), '\s+', ' ', 'g')), '');
        c text := nullif(btrim(regexp_replace(coalesce(p_avoid, ''), '\s+', ' ', 'g')), '');
begin
  if auth.uid() is null or not (is_meet_host(p_meet) or is_moderator()) then return 'forbidden'; end if;
  if not exists (select 1 from meets where id = p_meet) then return 'missing'; end if;
  if greatest(char_length(coalesce(a, '')), char_length(coalesce(b, '')), char_length(coalesce(c, ''))) > 200 then return 'too_long'; end if;
  begin if pm_bad_text(concat_ws(' ', a, b, c)) then return 'bad_words'; end if; exception when undefined_function then null; end;
  update meets set parking = case when a is null and b is null and c is null then null
                                  else jsonb_strip_nulls(jsonb_build_object('main', a, 'overflow', b, 'avoid', c, 'at', now())) end
   where id = p_meet;
  begin perform pm_rebuild_site(); exception when others then null; end;
  return 'ok';
end $$;
revoke all on function public.set_meet_parking(uuid, text, text, text) from public, anon;
grant execute on function public.set_meet_parking(uuid, text, text, text) to authenticated;

-- website meet pages show parking (never for private meets: the spot is hidden there)
CREATE OR REPLACE FUNCTION public.web_meets_build()
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  select jsonb_build_object('id', m.id, 'slug', pm_slug(m.title) || '-' || left(m.id::text, 8), 'title', m.title,
    'starts_at', m.starts_at, 'ends_at', m.ends_at, 'time_tbd', coalesce(m.time_tbd, false), 'host_image', (select p.path from meet_photos p where p.meet_id = m.id and p.status = 'live' and (p.user_id = (select c.owner_id from crews c where c.id = m.crew_id) or exists (select 1 from meet_hosts h where h.meet_id = m.id and h.user_id = p.user_id) or exists (select 1 from crew_hosts ch where ch.crew_id = m.crew_id and ch.user_id = p.user_id)) order by p.created_at limit 1), 'kind', coalesce(m.kind,'meet'), 'scenes', coalesce(m.scenes,'{}'),
    'status', m.status, 'notice', m.notice, 'notice_note', m.notice_note, 'updated_at', coalesce(m.notice_at, m.updated_at),
    'entry', m.entry_fee, 'private', coalesce(m.private,false), 'area', pm_area(v.address), 'series_id', m.series_id,
    'venue', case when coalesce(m.private,false) then null else coalesce(nullif(v.name, ''), v.address) end,
    'address', case when coalesce(m.private,false) then null else v.address end,
    'lat', case when coalesce(m.private,false) then round(st_y(v.location::geometry)::numeric, 2) else round(st_y(v.location::geometry)::numeric, 6) end,
    'lng', case when coalesce(m.private,false) then round(st_x(v.location::geometry)::numeric, 2) else round(st_x(v.location::geometry)::numeric, 6) end,
    'org', (select jsonb_build_object('name', c.name, 'handle', c.handle, 'status', c.status) from crews c where c.id = m.crew_id and c.status <> 'removed'),
    'verified', coalesce(m.verified, false) or exists (select 1 from crews c where c.id = m.crew_id and c.status = 'promoter'),
    'sources', (select count(*)::int from meet_sources s where s.meet_id = m.id),
    'host_score', pm_host_score(m.crew_id)->'score', 'host_ratings', pm_host_score(m.crew_id)->'n',
    'score', pm_score_of(array[m.id]), 'headsup', m.headsup, 'headsup_at', m.headsup_at, 'about', m.about,
    'parking', case when coalesce(m.private,false) then null else m.parking end)
  from meets m join venues v on v.id = m.venue_id
  where m.status in ('live','cancelled')
    and coalesce(m.ends_at, m.starts_at + interval '4 hours') > now() - interval '2 days'
    and m.starts_at < now() + interval '90 days'
  order by m.starts_at limit 1000;
$function$;

-- ============================================================ 1. live meet reports
create table if not exists public.meet_reports (
  id uuid primary key default gen_random_uuid(),
  meet_id uuid not null references public.meets(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in ('lot_full','moved','ended','asked_to_leave')),
  note text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  confirms integer not null default 0,
  clears integer not null default 0,
  pushed_at timestamptz
);
create index if not exists meet_reports_meet_idx on public.meet_reports (meet_id, expires_at);
create table if not exists public.meet_report_votes (
  report_id uuid not null references public.meet_reports(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  still boolean not null,
  at timestamptz not null default now(),
  primary key (report_id, user_id)
);
alter table public.meet_reports enable row level security;
alter table public.meet_report_votes enable row level security;

create or replace function public.pm_meet_report_life(p_kind text) returns interval language sql immutable as $$
  select case p_kind when 'lot_full' then interval '90 minutes' when 'moved' then interval '3 hours' else interval '2 hours' end;
$$;

-- Who can report or vote: a member who is checked in, a host, or someone within ~2 km of the venue,
-- from an hour before the start until two hours after the end.
create or replace function public.pm_meet_report_ok(p_meet uuid, p_lng double precision, p_lat double precision)
returns text language plpgsql stable security definer set search_path to 'public', 'extensions' as $$
declare m record;
begin
  if auth.uid() is null or not is_active_member() then return 'signin'; end if;
  select mt.starts_at, coalesce(mt.ends_at, mt.starts_at + interval '5 hours') ends, v.location into m
    from meets mt join venues v on v.id = coalesce((select pv.venue_id from meet_private_venue pv where pv.meet_id = mt.id), mt.venue_id)
   where mt.id = p_meet and mt.status = 'live';
  if not found then return 'missing'; end if;
  if now() < m.starts_at - interval '1 hour' then return 'early'; end if;
  if now() > m.ends + interval '2 hours' then return 'late'; end if;
  if is_meet_host(p_meet) or exists (select 1 from meet_checkins where meet_id = p_meet and user_id = auth.uid()) then return 'ok'; end if;
  if p_lng is not null and p_lat is not null
     and st_dwithin(m.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, 2000) then return 'ok'; end if;
  return 'far';
end $$;

-- Push the meet's audience once a report is backed by two drivers (or posted by a host). At most once an hour per kind.
create or replace function public.pm_meet_report_push(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare r meet_reports; m meets; host boolean; t text; b text;
begin
  select * into r from meet_reports where id = p_id; if r.id is null or r.pushed_at is not null or r.expires_at < now() then return; end if;
  select * into m from meets where id = r.meet_id;
  host := r.user_id is not null and exists (select 1 from meets x where x.id = r.meet_id and pm_meet_host_uid(x.id) = r.user_id);
  if r.confirms < 1 and not host then return; end if;
  if exists (select 1 from meet_reports o where o.meet_id = r.meet_id and o.kind = r.kind and o.pushed_at > now() - interval '1 hour') then return; end if;
  t := case r.kind when 'lot_full' then 'Lot is full: ' when 'moved' then 'Meet moved: ' when 'ended' then 'Meet has ended: ' else 'Asked to leave: ' end || m.title;
  b := case r.kind when 'lot_full' then 'Drivers there say the lot is full. Check the meet page for overflow parking.'
                   when 'moved' then 'Drivers there say it moved' || coalesce(' to ' || r.note, '') || '. Check the meet page before you roll.'
                   when 'ended' then 'Drivers there say it has wrapped up.'
                   else 'Drivers there say the property asked everyone to leave. Please clear out calmly.' end;
  update meet_reports set pushed_at = now() where id = p_id;
  insert into push_outbox (user_id, title, body, url, tag)
  select u, left(t, 120), left(b, 240), '/?meet=' || m.id, 'meet-' || m.id || '-live-' || r.kind
  from pm_meet_audience(m.id) u
  where u is distinct from r.user_id
    and not exists (select 1 from meet_report_votes v where v.report_id = r.id and v.user_id = u)
    and not exists (select 1 from meet_checkins k where k.meet_id = m.id and k.user_id = u and r.kind = 'lot_full');
end $$;

create or replace function public.meet_report(p_meet uuid, p_kind text, p_note text default null, p_lng double precision default null, p_lat double precision default null)
returns text language plpgsql security definer set search_path to 'public' as $$
declare ok text; dup uuid; n text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g')), ''); nid uuid;
begin
  if p_kind not in ('lot_full','moved','ended','asked_to_leave') then return 'invalid'; end if;
  ok := pm_meet_report_ok(p_meet, p_lng, p_lat); if ok <> 'ok' then return ok; end if;
  if n is not null and char_length(n) > 140 then return 'too_long'; end if;
  if n is not null then begin if pm_bad_text(n) then return 'bad_words'; end if; exception when undefined_function then null; end; end if;
  if exists (select 1 from meet_reports where user_id = auth.uid() and created_at > now() - interval '30 seconds') then return 'slow'; end if;
  if not pm_rate_hit('mrep:' || auth.uid(), 12, 3600) then return 'slow'; end if;
  select r.id into dup from meet_reports r where r.meet_id = p_meet and r.kind = p_kind and r.expires_at > now() limit 1;
  if dup is not null then
    if exists (select 1 from meet_reports where id = dup and user_id = auth.uid()) then return 'already'; end if;
    insert into meet_report_votes (report_id, user_id, still) values (dup, auth.uid(), true) on conflict do nothing;
    if found then
      update meet_reports set confirms = confirms + 1, expires_at = greatest(expires_at, now() + pm_meet_report_life(p_kind)) where id = dup;
      perform pm_meet_report_push(dup);
    end if;
    return 'confirmed';
  end if;
  insert into meet_reports (meet_id, user_id, kind, note, expires_at)
  values (p_meet, auth.uid(), p_kind, case when p_kind = 'moved' then n else null end, now() + pm_meet_report_life(p_kind)) returning meet_reports.id into nid;
  perform pm_meet_report_push(nid);
  return 'ok';
end $$;

create or replace function public.meet_report_vote(p_id uuid, p_still boolean, p_lng double precision default null, p_lat double precision default null)
returns text language plpgsql security definer set search_path to 'public' as $$
declare r meet_reports; ok text;
begin
  select * into r from meet_reports where id = p_id and expires_at > now(); if r.id is null then return 'gone'; end if;
  ok := pm_meet_report_ok(r.meet_id, p_lng, p_lat); if ok <> 'ok' then return ok; end if;
  if r.user_id = auth.uid() then return 'own'; end if;
  insert into meet_report_votes (report_id, user_id, still) values (p_id, auth.uid(), coalesce(p_still, true)) on conflict do nothing;
  if not found then return 'already'; end if;
  if coalesce(p_still, true) then
    update meet_reports set confirms = confirms + 1, expires_at = greatest(expires_at, now() + pm_meet_report_life(kind) / 2) where id = p_id;
    perform pm_meet_report_push(p_id);
  else
    update meet_reports set clears = clears + 1 where id = p_id returning * into r;
    if r.clears >= 2 and r.clears > r.confirms then update meet_reports set expires_at = now() where id = p_id; end if;
  end if;
  return 'ok';
end $$;

-- +50 RP to the reporter the first time another driver confirms it (same as road reports)
create or replace function public.pm_miles_meet_report() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare r meet_reports;
begin
  if new.still then
    select * into r from meet_reports where id = new.report_id;
    if r.user_id is not null and r.user_id <> new.user_id then perform pm_award(r.user_id, 'meet_report', r.id::text, 50, r.meet_id); end if;
  end if;
  return new;
end $$;
drop trigger if exists meet_report_votes_rp on public.meet_report_votes;
create trigger meet_report_votes_rp after insert on public.meet_report_votes for each row execute function public.pm_miles_meet_report();

-- ============================================================ 2. leave-by reminders
alter table public.meet_rsvps add column if not exists drive_min integer, add column if not exists leave_at timestamptz, add column if not exists leave_sent_at timestamptz;

-- The app sends its drive-time estimate when a driver taps Going (or from the meet page). 10 minutes of slack is added.
create or replace function public.set_leave_plan(p_meet uuid, p_drive_min integer)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare m meets; d int := case when p_drive_min is null then null else least(greatest(p_drive_min, 1), 360) end; l timestamptz;
begin
  if auth.uid() is null then return jsonb_build_object('error', 'signin'); end if;
  select * into m from meets where id = p_meet and status = 'live'; if m.id is null then return jsonb_build_object('error', 'missing'); end if;
  if not exists (select 1 from meet_rsvps where meet_id = p_meet and user_id = auth.uid()) then return jsonb_build_object('error', 'not_going'); end if;
  l := case when d is null or coalesce(m.time_tbd, false) then null else m.starts_at - make_interval(mins => d + 10) end;
  update meet_rsvps set drive_min = d, leave_at = l, leave_sent_at = case when l is distinct from leave_at then null else leave_sent_at end
   where meet_id = p_meet and user_id = auth.uid();
  -- a driver with a leave-by time gets that push instead of the generic hour-before one
  if l is not null and m.starts_at > now() + interval '75 minutes' then
    insert into reminder_log (meet_id, user_id) values (p_meet, auth.uid()) on conflict do nothing;
  elsif l is null and m.starts_at > now() + interval '75 minutes' then
    delete from reminder_log where meet_id = p_meet and user_id = auth.uid();
  end if;
  return jsonb_build_object('drive_min', d, 'leave_at', l);
end $$;
revoke all on function public.set_leave_plan(uuid, integer) from public, anon;
grant execute on function public.set_leave_plan(uuid, integer) to authenticated;

create or replace function public.pm_leave_push() returns integer language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  with due as (
    update meet_rsvps r set leave_sent_at = now()
      from meets m
     where m.id = r.meet_id and r.leave_at is not null and r.leave_sent_at is null
       and now() >= r.leave_at - interval '5 minutes'
     returning r.user_id, r.meet_id, r.leave_at, r.drive_min, m.title, m.starts_at, m.status),
  sent as (
    insert into push_outbox (user_id, title, body, url, tag)
    select d.user_id, left('Time to roll: ' || d.title, 120),
           left('Leave by ' || to_char(d.leave_at at time zone 'America/Chicago', 'FMHH12:MI AM') || ' to make the ' || to_char(d.starts_at at time zone 'America/Chicago', 'FMHH12:MI AM')
                || ' start. About ' || d.drive_min || ' min away. Tap to start the drive.', 240),
           '/go/?meet=' || d.meet_id, 'meet-' || d.meet_id || '-leave'
      from due d where d.status = 'live' and d.starts_at > now() - interval '30 minutes'
    returning 1)
  select count(*) into n from sent;
  return n;
end $$;

-- if the host moves the start time, move everyone's leave-by time with it
create or replace function public.pm_leave_follow_start() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.starts_at is distinct from old.starts_at then
    update meet_rsvps set leave_at = new.starts_at - make_interval(mins => drive_min + 10), leave_sent_at = null
     where meet_id = new.id and drive_min is not null and (leave_sent_at is null or new.starts_at > old.starts_at + interval '30 minutes');
  end if;
  return new;
end $$;
drop trigger if exists meets_leave_follow on public.meets;
create trigger meets_leave_follow after update of starts_at on public.meets for each row execute function public.pm_leave_follow_start();

-- ============================================================ meet page / map read
create or replace function public.meet_live(p_meet uuid) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'note', r.note,
        'age_min', floor(extract(epoch from now() - r.created_at) / 60)::int, 'confirms', r.confirms, 'clears', r.clears,
        'host', r.user_id is not null and r.user_id = pm_meet_host_uid(p_meet),
        'mine', r.user_id = auth.uid(),
        'voted', exists (select 1 from meet_report_votes v where v.report_id = r.id and v.user_id = auth.uid()))
      order by r.created_at desc) from meet_reports r where r.meet_id = p_meet and r.expires_at > now()), '[]'::jsonb),
    'parking', (select case when coalesce(m.private, false) and not (is_meet_host(p_meet) or exists (select 1 from private_rsvps pr where pr.meet_id = p_meet and pr.user_id = auth.uid() and pr.status = 'approved')) then null else m.parking end from meets m where m.id = p_meet),
    'leave', (select jsonb_build_object('drive_min', x.drive_min, 'leave_at', x.leave_at) from meet_rsvps x where x.meet_id = p_meet and x.user_id = auth.uid() and x.leave_at is not null),
    'can_edit', auth.uid() is not null and (is_meet_host(p_meet) or is_moderator()));
$$;

-- one line per meet with an active report, for the map pins (strongest kind first)
create or replace function public.meets_live_status() returns table(meet_id uuid, kind text, confirms integer, age_min integer)
language sql stable security definer set search_path to 'public' as $$
  select distinct on (r.meet_id) r.meet_id, r.kind, r.confirms, floor(extract(epoch from now() - r.created_at) / 60)::int
  from meet_reports r join meets m on m.id = r.meet_id
  where r.expires_at > now() and m.status = 'live'
  order by r.meet_id, case r.kind when 'ended' then 1 when 'asked_to_leave' then 2 when 'moved' then 3 else 4 end, r.confirms desc;
$$;

-- ============================================================ 4. picked for you
-- Upcoming meets (next 14 days) scored on: meet styles the driver goes to, hosts they follow or have been to,
-- friends going, the kind of meet they go to, and distance. Only meets with a real reason are returned.
create or replace function public.meets_for_me(p_lng double precision default null, p_lat double precision default null, p_limit integer default 6)
returns table(meet_id uuid, score numeric, reason text)
language sql stable security definer set search_path to 'public', 'extensions' as $$
  with me as (select auth.uid() uid),
  hist as (
    select m.id, m.crew_id, coalesce(m.kind, 'meet') kind, m.scenes from meets m
    where m.id in (select meet_id from meet_rsvps, me where user_id = me.uid union select meet_id from meet_checkins, me where user_id = me.uid)
      and m.starts_at > now() - interval '365 days'),
  taste as (select s scene, count(*)::numeric n from hist, unnest(hist.scenes) s where s <> 'ALL CARS WELCOME' group by s),
  tot as (select greatest(coalesce(sum(n), 0), 1) total from taste),
  kinds as (select kind, count(*)::numeric n from hist group by kind),
  hosts as (select crew_id, count(*)::numeric n from hist where crew_id is not null group by crew_id),
  follows as (select crew_id from crew_follows, me where user_id = me.uid),
  cand as (
    select m.id, m.crew_id, coalesce(m.kind, 'meet') kind, m.scenes, m.starts_at,
           case when p_lng is null or p_lat is null then null
                else st_distance(v.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography) / 1609.34 end mi
    from meets m join venues v on v.id = m.venue_id, me
    where me.uid is not null and m.status = 'live' and coalesce(m.private, false) = false
      and m.starts_at between now() - interval '1 hour' and now() + interval '14 days'
      and not exists (select 1 from meet_rsvps r where r.meet_id = m.id and r.user_id = me.uid)),
  sc as (
    select c.id,
      coalesce((select sum(t.n) / (select total from tot) from taste t where t.scene = any (c.scenes)), 0) * 5 s_scene,
      (select string_agg(initcap(lower(t.scene)), ', ' order by t.n desc) from (select * from taste t where t.scene = any (c.scenes) order by t.n desc limit 2) t) top_scene,
      case when c.crew_id in (select crew_id from follows) then 4 else 0 end s_follow,
      least(coalesce((select n from hosts h where h.crew_id = c.crew_id), 0), 3) * 1.2 s_host,
      (select count(*) from meet_rsvps r, me where r.meet_id = c.id and are_friends(me.uid, r.user_id))::int friends,
      coalesce((select n from kinds k where k.kind = c.kind), 0) / greatest((select sum(n) from kinds), 1) * 1.5 s_kind,
      case when c.mi is null then 0 when c.mi <= 12 then 1.2 when c.mi <= 30 then 0.4 else -least((c.mi - 30) * 0.05, 3) end s_dist,
      c.mi
    from cand c),
  scored as (
    select id, s_scene + s_follow + s_host + least(friends, 3) * 2.2 + s_kind + s_dist score,
      case when friends > 0 then friends || case when friends = 1 then ' friend going' else ' friends going' end
           when s_follow > 0 then 'From a host you follow'
           when s_host > 0 then 'You’ve been to their meets'
           when s_scene > 0 and top_scene is not null then 'You go to ' || replace(replace(replace(top_scene, 'Jdm', 'JDM'), 'Electric', 'EV'), 'Offroad', 'Off-road') || ' meets'
           when mi is not null and mi <= 12 then 'Close to you'
           else null end reason,
      (s_scene + s_follow + s_host + friends) > 0 has_signal
    from sc)
  select id, round(score::numeric, 2), reason from scored
  where has_signal and reason is not null
  order by score desc limit least(greatest(coalesce(p_limit, 6), 1), 12);
$$;

revoke all on function public.meet_report(uuid, text, text, double precision, double precision) from public, anon;
revoke all on function public.meet_report_vote(uuid, boolean, double precision, double precision) from public, anon;
revoke all on function public.meets_for_me(double precision, double precision, integer) from public, anon;
grant execute on function public.meet_report(uuid, text, text, double precision, double precision) to authenticated;
grant execute on function public.meet_report_vote(uuid, boolean, double precision, double precision) to authenticated;
grant execute on function public.meets_for_me(double precision, double precision, integer) to authenticated;
grant execute on function public.meet_live(uuid) to anon, authenticated;
grant execute on function public.meets_live_status() to anon, authenticated;
revoke all on function public.pm_meet_report_push(uuid) from public, anon, authenticated;
revoke all on function public.pm_leave_push() from public, anon, authenticated;
revoke all on function public.pm_meet_report_ok(uuid, double precision, double precision) from public, anon;

-- ============================================================ jobs
select cron.unschedule('petrolmeets-leave-push') where exists (select 1 from cron.job where jobname = 'petrolmeets-leave-push');
select cron.schedule('petrolmeets-leave-push', '*/5 * * * *', $$select public.pm_leave_push()$$);
select cron.unschedule('petrolmeets-meet-reports-cleanup') where exists (select 1 from cron.job where jobname = 'petrolmeets-meet-reports-cleanup');
select cron.schedule('petrolmeets-meet-reports-cleanup', '29 * * * *', $$delete from public.meet_reports where expires_at < now() - interval '2 days'$$);
