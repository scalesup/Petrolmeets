-- 152 (Dec 17 2026): saved drive / convoy plans (website + app), and the first-drive agreement.

-- 1) The first-drive agreement: saved on the profile with the date and the wording version.
alter table public.profiles add column if not exists drive_ack_at timestamptz;
alter table public.profiles add column if not exists drive_ack_version text;

create or replace function public.ack_drive(p_version text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return jsonb_build_object('error', 'signin'); end if;
  update public.profiles set drive_ack_at = now(), drive_ack_version = left(coalesce(p_version, ''), 20)
   where id = auth.uid() and drive_ack_at is null;   -- the first agreement is the one that counts; never overwritten
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.ack_drive(text) from public, anon;
grant execute on function public.ack_drive(text) to authenticated;

-- 2) Saved plans: a destination, stops/checkpoints, solo or convoy, who to invite. Private to the owner.
create table if not exists public.drive_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  mode text not null default 'solo' check (mode in ('solo', 'convoy')),
  dest jsonb not null,
  stops jsonb not null default '[]'::jsonb check (jsonb_typeof(stops) = 'array' and jsonb_array_length(stops) <= 15),
  meet_id uuid references public.meets(id) on delete set null,
  invite jsonb not null default '[]'::jsonb check (jsonb_typeof(invite) = 'array' and jsonb_array_length(invite) <= 50),
  crews jsonb not null default '[]'::jsonb check (jsonb_typeof(crews) = 'array' and jsonb_array_length(crews) <= 10),
  avoid_tolls boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(dest) = 'object' and (dest ? 'lat') and (dest ? 'lng'))
);
create index if not exists drive_plans_user_idx on public.drive_plans (user_id, updated_at desc);
alter table public.drive_plans enable row level security;
drop policy if exists drive_plans_own on public.drive_plans;
create policy drive_plans_own on public.drive_plans for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.drive_plans from anon;
grant select, insert, update, delete on public.drive_plans to authenticated;

-- owner can't be changed, updated_at kept fresh, and at most 50 saved plans per person
create or replace function public.drive_plans_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
    if (select count(*) from public.drive_plans where user_id = new.user_id) >= 50 then
      raise exception 'too_many_plans' using errcode = 'P0001';
    end if;
  else
    new.user_id := old.user_id; new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists drive_plans_guard on public.drive_plans;
create trigger drive_plans_guard before insert or update on public.drive_plans
  for each row execute function public.drive_plans_guard();
