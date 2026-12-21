-- Training Lab database schema
-- Run this once in the Supabase SQL editor (Project > SQL Editor > New query > paste > Run).
-- Every table is owner-only: rows are visible and editable only by the signed-in user who owns them.

-- Garmin activities (runs, strength sessions, anything else the watch records)
create table if not exists public.activities (
  garmin_id        bigint primary key,
  owner            uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name             text,
  type_key         text,              -- e.g. running, strength_training, treadmill_running
  start_local      timestamp,         -- local wall-clock start time
  start_gmt        timestamptz,
  duration_s       double precision,  -- timer duration, seconds
  moving_s         double precision,
  distance_m       double precision,
  elevation_gain_m double precision,
  avg_speed_mps    double precision,
  avg_hr           double precision,
  max_hr           double precision,
  calories         double precision,
  training_load    double precision,  -- Garmin's activityTrainingLoad, when present
  aerobic_te       double precision,
  anaerobic_te     double precision,
  avg_cadence      double precision,
  hr_zone_s        double precision[],-- seconds in HR zones 1..5
  total_sets       integer,
  total_reps       integer,
  raw              jsonb,             -- full Garmin summary, for metrics added later
  pulled_at        timestamptz not null default now()
);
create index if not exists activities_owner_start on public.activities (owner, start_local desc);

-- Lifting sets logged from the quick-log page
create table if not exists public.lift_sets (
  id           bigint generated always as identity primary key,
  owner        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  logged_at    timestamptz not null default now(),
  workout_date date not null default (now() at time zone 'America/Chicago')::date,
  session_name text,                  -- e.g. "Lower A"
  exercise     text not null,         -- e.g. "Back squat"
  set_number   integer,
  weight_lb    double precision not null,
  reps         integer not null check (reps > 0),
  rpe          double precision check (rpe between 5 and 10),
  note         text
);
create index if not exists lift_sets_owner_date on public.lift_sets (owner, workout_date desc);

-- Optional bodyweight log (used for the strength-to-bodyweight score)
create table if not exists public.bodyweight (
  owner        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day          date not null,
  weight_lb    double precision not null,
  primary key (owner, day)
);

-- Blog posts (phase 2; table ready now)
create table if not exists public.posts (
  id           bigint generated always as identity primary key,
  owner        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title        text not null,
  body_md      text not null default '',
  tags         text[] not null default '{}',
  published_on date not null default (now() at time zone 'America/Chicago')::date,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Row level security: owner-only on every table
alter table public.activities enable row level security;
alter table public.lift_sets  enable row level security;
alter table public.bodyweight enable row level security;
alter table public.posts      enable row level security;

do $$
declare t text;
begin
  foreach t in array array['activities','lift_sets','bodyweight','posts'] loop
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format(
      'create policy owner_all on public.%I for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid())', t);
  end loop;
end $$;

-- API access. Row level security above still limits every row to its owner;
-- these grants only let the website (signed in) and the Garmin job reach the tables.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.activities, public.lift_sets, public.bodyweight, public.posts to authenticated;
grant all on public.activities, public.lift_sets, public.bodyweight, public.posts to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
