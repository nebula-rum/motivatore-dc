-- Training site schema. Safe to run more than once.
-- The browser reaches these tables through the Neon Data API as the role "authenticated",
-- so row-level security is what keeps each person's data private.
-- The sync function connects as the table owner and is not limited by the policies.

create table if not exists activities (
  id            uuid primary key default gen_random_uuid(),
  user_id       text not null,
  source        text not null default 'garmin',
  source_id     text not null,
  name          text not null,
  sport         text not null,
  start_time    timestamptz not null,
  start_local   timestamp not null,
  duration_s    real,
  moving_s      real,
  distance_m    real,
  ascent_m      real,
  descent_m     real,
  avg_speed_mps real,
  avg_hr        real,
  max_hr        real,
  avg_power_w   real,
  calories      real,
  -- pending: file still to fetch; stored: track ready; none: no usable file; failed: gave up
  file_status   text not null default 'pending' check (file_status in ('pending', 'stored', 'none', 'failed')),
  file_attempts smallint not null default 0,
  has_gps       boolean not null default false,
  -- written by the person
  effort        smallint check (effort between 1 and 10),
  back_pain     smallint check (back_pain between 0 and 10),
  note          text check (char_length(note) <= 2000),
  unique (user_id, source, source_id)
);
create index if not exists activities_user_start on activities (user_id, start_time desc);

create table if not exists weights (
  id       uuid primary key default gen_random_uuid(),
  user_id  text not null default (auth.user_id()),
  day      date not null,
  kg       numeric(5, 2) not null check (kg between 30 and 300),
  source   text not null default 'manual' check (source in ('manual', 'garmin')),
  unique (user_id, day, source)
);

create table if not exists daily_metrics (
  user_id     text not null,
  day         date not null,
  resting_hr  smallint,
  steps       integer,
  sleep_s     integer,
  sleep_score smallint,
  primary key (user_id, day)
);

create table if not exists sync_state (
  user_id          text primary key,
  history_complete boolean not null default false
);

create table if not exists sync_runs (
  id          bigint generated always as identity primary key,
  user_id     text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  status      text not null default 'running' check (status in ('running', 'ok', 'partial', 'failed')),
  message     text,
  files_left  integer
);
-- At most one sync at a time for each person.
create unique index if not exists sync_runs_one_running on sync_runs (user_id) where status = 'running';

alter table activities    enable row level security;
alter table weights       enable row level security;
alter table daily_metrics enable row level security;
alter table sync_state    enable row level security;
alter table sync_runs     enable row level security;

-- Start from nothing, then grant only what the website needs.
revoke all on activities, weights, daily_metrics, sync_state, sync_runs from public, anonymous, authenticated;
grant usage on schema public to authenticated;
grant select on activities, weights, daily_metrics, sync_runs to authenticated;
grant update (effort, back_pain, note) on activities to authenticated;
grant insert (day, kg), update (day, kg), delete on weights to authenticated;

drop policy if exists own_read on activities;
create policy own_read on activities for select to authenticated using ((select auth.user_id()) = user_id);
drop policy if exists own_update on activities;
create policy own_update on activities for update to authenticated
  using ((select auth.user_id()) = user_id) with check ((select auth.user_id()) = user_id);

drop policy if exists own_read on weights;
create policy own_read on weights for select to authenticated using ((select auth.user_id()) = user_id);
-- Weigh-ins that came from Garmin are corrected in Garmin, not here.
drop policy if exists own_insert on weights;
create policy own_insert on weights for insert to authenticated
  with check ((select auth.user_id()) = user_id and source = 'manual');
drop policy if exists own_update on weights;
create policy own_update on weights for update to authenticated
  using ((select auth.user_id()) = user_id and source = 'manual')
  with check ((select auth.user_id()) = user_id and source = 'manual');
drop policy if exists own_delete on weights;
create policy own_delete on weights for delete to authenticated
  using ((select auth.user_id()) = user_id and source = 'manual');

drop policy if exists own_read on daily_metrics;
create policy own_read on daily_metrics for select to authenticated using ((select auth.user_id()) = user_id);
drop policy if exists own_read on sync_runs;
create policy own_read on sync_runs for select to authenticated using ((select auth.user_id()) = user_id);
