-- 155: highlights from past dates + a read-only public album (Dec 31, 2026). Additive only.
--   meet_highlights(meet)   photos from earlier dates of the same meet: the same weekly/monthly series, or the same host
--                           with the same name (yearly shows like "Hangars & Horsepower 2027" match "... 2026").
--   meet_public_album(meet) photos and chat for people who aren't signed in (website and signed-out app). Read only.
-- Both skip private meets and anything hidden by a moderator (status <> 'live'). Rating already works signed out (meet_score).
-- Rollback:
--   drop function if exists public.meet_public_album(uuid);
--   drop function if exists public.meet_highlights(uuid);
--   drop function if exists public.pm_title_key(text);

-- Same show, different year: "Hangars & Horsepower 2026!" and "HANGARS + HORSEPOWER 2027" give the same key.
create or replace function public.pm_title_key(t text) returns text language sql immutable as $$
  select nullif(trim(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(t, '')),
    '\m(19|20)\d\d\M|\m\d+(st|nd|rd|th)\M|\m(annual|edition|vol|volume|pt|part|no|and|the)\M', ' ', 'g'),   -- years, ordinals, edition words, and/the
    '[^a-z]+', ' ', 'g'),
    '\s+', ' ', 'g')), '')
$$;

create or replace function public.meet_highlights(p_meet uuid) returns jsonb language sql stable security definer set search_path = public as $$
  with m as (select id, series_id, crew_id, title, starts_at from meets where id = p_meet and status in ('live', 'pending') and not coalesce(private, false)),
  prev as (
    select x.id, x.starts_at from meets x, m
    where x.id <> m.id and x.status = 'live' and not coalesce(x.private, false)
      and x.starts_at < m.starts_at and x.starts_at > m.starts_at - interval '2 years'
      and ((m.series_id is not null and x.series_id = m.series_id)
        or (m.crew_id is not null and x.crew_id = m.crew_id and length(pm_title_key(m.title)) >= 6 and pm_title_key(x.title) = pm_title_key(m.title)))
  ),
  ph as (
    select p.id, p.path, p.caption, pm_short_name(p.user_id) by_name, p.created_at, pr.starts_at meet_at, p.meet_id
    from meet_photos p join prev pr on pr.id = p.meet_id
    where p.status = 'live'
    order by pr.starts_at desc, p.created_at desc
    limit 12
  )
  select jsonb_build_object(
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'path', path, 'caption', caption, 'by', by_name, 'meet_id', meet_id, 'meet_at', meet_at) order by meet_at desc, created_at desc) from ph), '[]'),
    'dates', (select count(*) from prev),
    'last_at', (select max(starts_at) from prev))
$$;

create or replace function public.meet_public_album(p_meet uuid) returns jsonb language sql stable security definer set search_path = public as $$
  with m as (select id, starts_at, pm_meet_end(id) ends from meets where id = p_meet and status in ('live', 'cancelled') and not coalesce(private, false))
  select case when not exists (select 1 from m) then null else jsonb_build_object(
    'public', true,
    'photo_window', (select case when now() < m.starts_at then 'before' when now() > m.ends + interval '14 days' then 'closed' else 'open' end from m),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'path', p.path, 'caption', p.caption, 'by', pm_short_name(p.user_id), 'at', p.created_at) order by p.created_at desc)
               from meet_photos p where p.meet_id = p_meet and p.status = 'live'), '[]'),
    'comments', coalesce((select jsonb_agg(x order by x->>'at') from (
               select jsonb_build_object('id', c.id, 'body', c.body, 'by', pm_short_name(c.user_id), 'host', is_meet_host_user(p_meet, c.user_id), 'at', c.created_at) x
               from meet_comments c where c.meet_id = p_meet and c.status = 'live' order by c.created_at desc limit 100) t), '[]')) end
$$;

revoke all on function public.meet_highlights(uuid) from public;
revoke all on function public.meet_public_album(uuid) from public;
grant execute on function public.meet_highlights(uuid) to anon, authenticated;
grant execute on function public.meet_public_album(uuid) to anon, authenticated;
