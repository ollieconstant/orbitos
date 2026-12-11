-- OrbitOS ground stations: run once in Supabase → SQL Editor.
-- One station per user for now; used by the pass planner (and later, pass alerts).
create table if not exists ground_stations (
  id             uuid default gen_random_uuid() primary key,
  user_id        uuid references auth.users(id) on delete cascade not null unique,
  name           text not null default 'My ground station',
  latitude       double precision not null check (latitude between -90 and 90),
  longitude      double precision not null check (longitude between -180 and 180),
  altitude_m     double precision not null default 0,
  min_elevation  double precision not null default 10 check (min_elevation between 0 and 60),
  created_at     timestamptz default now(),
  updated_at     timestamptz default now()
);

-- Each user can see and change only their own station.
alter table ground_stations enable row level security;
drop policy if exists "Users manage own ground station" on ground_stations;
create policy "Users manage own ground station"
  on ground_stations for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
