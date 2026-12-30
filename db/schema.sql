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

-- Written by the person in the settings. The picture is a small square, resized in the browser.
create table if not exists profiles (
  user_id      text primary key default (auth.user_id()),
  display_name text check (char_length(display_name) <= 80),
  birth_date   date check (birth_date >= '1900-01-01'),
  height_cm    smallint check (height_cm between 100 and 250),
  goal_kg      numeric(5, 2) check (goal_kg between 30 and 300),
  avatar       text check (char_length(avatar) <= 100000 and avatar ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$')
);
-- For the sharp satellite photos. The browser sends it with every photo it asks for, and Esri accepts it only from this website.
alter table profiles add column if not exists arcgis_key text check (char_length(arcgis_key) between 20 and 2000 and arcgis_key ~ '^[A-Za-z0-9._|-]+$');

-- Other services' keys, encrypted by the API. The website can see that a connection exists, never its key.
create table if not exists connections (
  user_id      text not null,
  provider     text not null check (provider in ('garmin', 'resend')),
  secret       text not null,
  connected_at timestamptz not null default now(),
  primary key (user_id, provider)
);
-- For databases made before 'resend' was added.
alter table connections drop constraint if exists connections_provider_check;
alter table connections add constraint connections_provider_check check (provider in ('garmin', 'resend'));

-- When each key expires, as told by the person: neither Garmin nor Esri lets the site read it.
create table if not exists key_dates (
  user_id    text not null default (auth.user_id()),
  provider   text not null check (provider in ('garmin', 'esri')),
  expires_on date not null check (expires_on between '2020-01-01' and '2100-01-01'),
  reminded   text, -- the last email sent, written by the API
  primary key (user_id, provider)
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
alter table profiles      enable row level security;
alter table connections   enable row level security;
alter table key_dates     enable row level security;
alter table sync_state    enable row level security;
alter table sync_runs     enable row level security;

-- Start from nothing, then grant only what the website needs.
revoke all on activities, weights, daily_metrics, profiles, connections, key_dates, sync_state, sync_runs from public, anonymous, authenticated;
grant usage on schema public to authenticated;
grant select on activities, weights, daily_metrics, profiles, sync_runs to authenticated;
grant select (provider, connected_at) on connections to authenticated;
grant select (user_id, provider, expires_on), insert (provider, expires_on), update (provider, expires_on), delete on key_dates to authenticated;
grant update (effort, back_pain, note) on activities to authenticated;
grant insert (day, kg), update (day, kg), delete on weights to authenticated;
grant insert (display_name, birth_date, height_cm, goal_kg, avatar, arcgis_key), update (display_name, birth_date, height_cm, goal_kg, avatar, arcgis_key)
  on profiles to authenticated;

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

drop policy if exists own_read on profiles;
create policy own_read on profiles for select to authenticated using ((select auth.user_id()) = user_id);
drop policy if exists own_insert on profiles;
create policy own_insert on profiles for insert to authenticated with check ((select auth.user_id()) = user_id);
drop policy if exists own_update on profiles;
create policy own_update on profiles for update to authenticated
  using ((select auth.user_id()) = user_id) with check ((select auth.user_id()) = user_id);
drop policy if exists own_all on key_dates;
create policy own_all on key_dates for all to authenticated
  using ((select auth.user_id()) = user_id) with check ((select auth.user_id()) = user_id);
drop policy if exists own_read on connections;
create policy own_read on connections for select to authenticated using ((select auth.user_id()) = user_id);

-- Food: what the person eats, the week's meals and the shopping list. All of it is written in the website.
create table if not exists foods (
  id        uuid primary key default gen_random_uuid(),
  user_id   text not null default (auth.user_id()),
  name      text not null check (char_length(name) between 1 and 80),
  aisle     text not null default 'Altro' check (char_length(aisle) between 1 and 40),
  -- for 100 g, as on the label
  kcal      numeric(5, 1) not null check (kcal between 0 and 900),
  protein_g numeric(4, 1) not null check (protein_g between 0 and 100),
  piece_g   numeric(6, 1) check (piece_g > 0),
  favorite  boolean not null default false,
  unique (user_id, name)
);
create table if not exists dishes (
  id          uuid primary key default gen_random_uuid(),
  user_id     text not null default (auth.user_id()),
  name        text not null check (char_length(name) between 1 and 80),
  meal        text not null check (meal in ('colazione', 'pranzo', 'cena', 'spuntino')),
  -- [{"food_id": "...", "g": 100}]
  ingredients jsonb not null default '[]' check (jsonb_typeof(ingredients) = 'array' and pg_column_size(ingredients) < 8000),
  -- an estimate, for dishes without ingredients
  kcal        numeric(5, 0) check (kcal between 0 and 5000),
  protein_g   numeric(4, 0) check (protein_g between 0 and 500),
  favorite    boolean not null default false,
  unique (user_id, meal, name),
  unique (user_id, id)
);
create table if not exists meal_plan (
  user_id text not null default (auth.user_id()),
  day     date not null,
  meal    text not null check (meal in ('colazione', 'pranzo', 'cena', 'spuntino')),
  dish_id uuid not null,
  primary key (user_id, day, meal),
  foreign key (user_id, dish_id) references dishes (user_id, id) on delete cascade
);
-- Only the days where the person corrects what Garmin tells, or plans ahead.
create table if not exists food_days (
  user_id text not null default (auth.user_id()),
  day     date not null,
  kind    text not null check (kind in ('riposo', 'breve', 'lunga')),
  primary key (user_id, day)
);
create table if not exists food_targets (
  user_id    text primary key default (auth.user_id()),
  kcal_rest  smallint check (kcal_rest between 1200 and 6000),
  kcal_short smallint check (kcal_short between 1200 and 6000),
  kcal_long  smallint check (kcal_long between 1200 and 6000),
  protein_g  smallint check (protein_g between 20 and 400)
);
create table if not exists shopping (
  user_id text not null default (auth.user_id()),
  week    date not null check (extract(isodow from week) = 1),
  name    text not null check (char_length(name) between 1 and 80),
  done    boolean not null default false,
  manual  boolean not null default false,
  primary key (user_id, week, name)
);

do $$
declare
  t text;
  columns text;
begin
  for t, columns in values
    ('foods', 'name, aisle, kcal, protein_g, piece_g, favorite'),
    ('dishes', 'name, meal, ingredients, kcal, protein_g, favorite'),
    ('meal_plan', 'day, meal, dish_id'),
    ('food_days', 'day, kind'),
    ('food_targets', 'kcal_rest, kcal_short, kcal_long, protein_g'),
    ('shopping', 'week, name, done, manual')
  loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from public, anonymous, authenticated', t);
    execute format('grant select, delete, insert (%s), update (%s) on %I to authenticated', columns, columns, t);
    execute format('drop policy if exists own_all on %I', t);
    execute format('create policy own_all on %I for all to authenticated
      using ((select auth.user_id()) = user_id) with check ((select auth.user_id()) = user_id)', t);
  end loop;
end $$;
