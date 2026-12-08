-- OrbitOS: email alerts + signed-in-only conjunctions. Run once in Supabase → SQL Editor.
-- Remembers which close approaches each user has already been emailed about,
-- so the 6-hourly screening run never sends the same alert twice.
create table if not exists alerts_sent (
  key            text primary key,          -- user : satellite pair : 10-minute window
  user_id        uuid references auth.users(id) on delete cascade,
  sat1_norad_id  integer,
  sat2_norad_id  integer,
  distance_km    numeric,
  tca            timestamptz,
  sent_at        timestamptz default now()
);
create index if not exists idx_alerts_sent_user on alerts_sent(user_id);

-- Only the screening job (secret key) can read or write it; no public access.
alter table alerts_sent enable row level security;

-- ── Conjunctions: signed-in users only ─────────────────────────
-- Signed-out visitors still see satellite positions and how many conjunctions there are
-- (the site's API counts them with the secret key), but not the list itself.
drop policy if exists "Public read conjunctions" on conjunctions;
drop policy if exists "Signed-in read conjunctions" on conjunctions;
create policy "Signed-in read conjunctions"
  on conjunctions for select to authenticated
  using (is_active = true);
