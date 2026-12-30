-- 154: Phase 0 measurement for the meet finder (Dec 30, 2026). ADDITIVE ONLY: changes nothing that goes live.
--   1. sweep_decisions: one row per bot decision (closed / merged / investigate / review / auto_approved), written by the
--      sweep function from writeReview(). Moderator decisions are copied onto it by a trigger on reviews.
--   2. reviews.reject_reason: more specific reasons (old ones still allowed) + reviews.reject_note.
--   3. pm_review_labels: labeled history view (features known at decision time + the moderator's label) for calibration.
--   4. pm_sweep_baseline(days): the baseline report as one call.
-- Rollback (in this order):
--   drop function if exists public.pm_sweep_baseline(int);
--   drop view if exists public.pm_review_labels;
--   drop trigger if exists pm_sweep_decisions_mod on public.reviews; drop function if exists public.pm_sweep_decisions_mod();
--   drop table if exists public.sweep_decisions;
--   alter table public.reviews drop column if exists reject_note;
--   update public.reviews set reject_reason = 'other' where reject_reason not in ('not_event','past','wrong_venue','unsanctioned','duplicate','other');
--   alter table public.reviews drop constraint reviews_reject_reason_check;
--   alter table public.reviews add constraint reviews_reject_reason_check check (reject_reason = any (array['not_event','past','wrong_venue','unsanctioned','duplicate','other']));

-- 1. Decision log -----------------------------------------------------------------------------------------------
create table if not exists public.sweep_decisions (
  id            bigserial primary key,
  created_at    timestamptz not null default now(),
  capture_id    uuid references public.captures(id) on delete set null,
  extraction_id uuid references public.extractions(id) on delete set null,
  review_id     uuid references public.reviews(id) on delete set null,
  meet_id       uuid references public.meets(id) on delete set null,
  source_type   text check (source_type in ('crew','hashtag','venue_feed','facebook','submission','series','recheck','investigate')),
  source_ref    text,                 -- @handle, #tag, venue @handle or Facebook search words
  captured_at   timestamptz,
  prompt_version text,
  model         text,
  score         numeric,
  score_reasons jsonb,                -- the extractor's confidence_reasons
  flags         text[],
  gates         jsonb,                -- e.g. {"threshold":0.7,"above_threshold":true,"safety":[],"days_out":12,"venue":true,"start_time":true}
  second_check  jsonb,                -- the six answers + reason, when the second check ran
  investigated  boolean not null default false,
  investigate_result text,            -- found / not_event / not_upcoming / failed / null
  outcome       text not null check (outcome in ('auto_approved','merged','closed','review','investigate','conflict','cancellation')),
  outcome_reason text,
  shadow        jsonb,                -- later phases: the decision a new rule WOULD have made (never acted on)
  moderator_decision text,
  reject_reason text,
  edited_fields text[],
  decided_at    timestamptz
);
create index if not exists sweep_decisions_created on public.sweep_decisions (created_at desc);
create index if not exists sweep_decisions_review on public.sweep_decisions (review_id);
create index if not exists sweep_decisions_source on public.sweep_decisions (source_type, source_ref);
alter table public.sweep_decisions enable row level security;
drop policy if exists sweep_decisions_staff_read on public.sweep_decisions;
create policy sweep_decisions_staff_read on public.sweep_decisions for select using (public.is_admin() or public.is_moderator());
-- No insert/update policies: only the service role (the sweep function) writes.

-- 2. Specific reject reasons (old values kept so nothing breaks) ------------------------------------------------------
alter table public.reviews drop constraint if exists reviews_reject_reason_check;
alter table public.reviews add constraint reviews_reject_reason_check check (reject_reason = any (array[
  'duplicate','private','dealer_promo','not_event','wrong_date','wrong_venue','out_of_area','cancelled','past','series_issue','other',
  'unsanctioned'   -- old value, kept
]));
alter table public.reviews add column if not exists reject_note text;

-- Moderator decisions flow onto the decision log (latest bot row for that review)
create or replace function public.pm_sweep_decisions_mod() returns trigger language plpgsql security definer set search_path = public as $$
declare ed text[];
begin
  if new.decision in ('approved','approved_edited','rejected') and (old.decision is distinct from new.decision) then
    if new.corrected is not null then
      select array_agg(k) into ed from (
        select k from (values ('title','title'),('date','date'),('start','start_time'),('end','end_time'),('venue','venue_text'),('address','address_text'),('fee','entry_cost')) m(k, ok)
        join public.extractions e on e.id = new.extraction_id
        where coalesce(new.corrected->>m.k,'') <> coalesce(e.output->>m.ok,'') and coalesce(new.corrected->>m.k,'') <> '') s;
    end if;
    update public.sweep_decisions set moderator_decision = new.decision, reject_reason = new.reject_reason, edited_fields = ed, decided_at = coalesce(new.decided_at, now())
      where id = (select id from public.sweep_decisions where review_id = new.id order by created_at desc limit 1);
  end if;
  return new;
end $$;
drop trigger if exists pm_sweep_decisions_mod on public.reviews;
create trigger pm_sweep_decisions_mod after update of decision on public.reviews for each row execute function public.pm_sweep_decisions_mod();

-- 3. Labeled history (what the bot knew at decision time + the label) -------------------------------------------------
create or replace view public.pm_review_labels with (security_invoker = true) as
select r.id review_id, r.created_at, r.kind, e.confidence score, e.prompt_version, e.flags,
  e.output->'confidence_reasons' score_reasons, e.output->'missing' missing, e.output->'read_from_image' from_image,
  (e.output->>'date') event_date, (e.output->>'start_time') is not null has_time, (e.output->>'venue_text') is not null has_venue,
  (e.output->>'address_text') is not null has_address, c.platform, cr.handle, cr.status host_status, cr.discovered_via,
  r.bot_check->'checks' second_check, r.investigate,
  r.decision, r.reject_reason, r.reject_note,
  case when r.decision = 'approved' then 'approved_as_is' when r.decision = 'approved_edited' then 'approved_edited'
       when r.decision = 'rejected' then 'rejected' end label,
  r.created_at < '2026-12-11 12:00-06' legacy_pipeline     -- before settle() (109) went live
from public.reviews r
join public.extractions e on e.id = r.extraction_id
join public.captures c on c.id = e.capture_id
left join public.crews cr on cr.id = c.crew_id
where r.decision in ('approved','approved_edited','rejected');

-- 4. Baseline report ------------------------------------------------------------------------------------------------
create or replace function public.pm_sweep_baseline(p_days int default 30) returns jsonb language sql stable security definer set search_path = public as $$
with car as (select e.* from extractions e where e.created_at > now() - make_interval(days => p_days) and (e.output->>'is_car_event')::boolean),
lr as (select distinct on (extraction_id) * from reviews order by extraction_id, created_at desc),
hum as (select * from reviews where created_at > now() - make_interval(days => p_days) and decision in ('approved','approved_edited','rejected') and decided_at is not null)
select jsonb_build_object(
  'days', p_days,
  'car_events', (select count(*) from car),
  'outcomes', (select jsonb_object_agg(d, n) from (select coalesce(lr.decision, case when lr.id is null then 'attached_silently_legacy' else 'open' end) d, count(*) n from car left join lr on lr.extraction_id = car.id group by 1) s),
  'by_band', (select jsonb_object_agg(b, x) from (select b, jsonb_object_agg(d, n) x from (select case when car.confidence >= 0.85 then '0.85+' when car.confidence >= 0.7 then '0.70-0.84' when car.confidence >= 0.5 then '0.50-0.69' else '<0.50' end b, coalesce(lr.decision,'none') d, count(*) n from car left join lr on lr.extraction_id = car.id group by 1,2) s group by b) t),
  'second_check_fails', (select jsonb_object_agg(k, n) from (select k, count(*) n from reviews r, jsonb_each(coalesce(r.bot_check->'checks','{}'::jsonb)) j(k,v) where r.created_at > now() - make_interval(days => p_days) and v = 'false'::jsonb group by 1) s),
  'review_wait_hours_p50', (select round((percentile_cont(0.5) within group (order by extract(epoch from decided_at - created_at)/3600))::numeric, 1) from hum),
  'review_wait_hours_p90', (select round((percentile_cont(0.9) within group (order by extract(epoch from decided_at - created_at)/3600))::numeric, 1) from hum),
  'decided_after_meet_date', (select count(*) from hum join extractions e on e.id = hum.extraction_id where (hum.decided_at at time zone 'America/Chicago')::date > (e.output->>'date')::date),
  'auto_approved_later_fixed', (select count(*) from reviews r join meets m on m.id = r.meet_id where r.created_at > now() - make_interval(days => p_days) and r.decision = 'auto_approved'
      and (m.status in ('removed','rejected') or exists (select 1 from meet_edits me where me.meet_id = m.id))),
  'decisions_logged', (select count(*) from sweep_decisions where created_at > now() - make_interval(days => p_days))
) where public.is_admin() or public.is_moderator() or auth.role() = 'service_role' $$;   -- staff only; anyone else gets null
revoke all on function public.pm_sweep_baseline(int) from public, anon;
grant execute on function public.pm_sweep_baseline(int) to authenticated;   -- admin page only shows it to staff
