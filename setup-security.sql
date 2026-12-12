-- OrbitOS security fixes: run once in Supabase → SQL Editor. Safe to run more than once.

-- 1. API keys: users may only READ their own keys. Creating keys or changing the plan,
--    limits or usage counters is done by the server (secret key) only.
do $$
begin
  if to_regclass('public.api_keys') is not null then
    drop policy if exists "Users manage own api_keys" on api_keys;
    drop policy if exists "Users read own api_keys" on api_keys;
    create policy "Users read own api_keys" on api_keys
      for select to authenticated using (auth.uid() = user_id);
  end if;
end $$;

-- 2. Watchlist limit enforced by the database, not just the website:
--    free = 3 satellites, Pro = 25 (keep in step with watchlist.js and screen.py).
--    Satellites already on someone's list are kept if they drop back to free; they just can't add more.
create or replace function enforce_watch_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  lim int;
  n   int;
begin
  -- the server / screening job (secret key) isn't limited
  if coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  -- one add at a time per user, so two quick clicks can't both slip under the limit
  perform pg_advisory_xact_lock(hashtext(new.user_id::text));
  select case when exists (select 1 from profiles p where p.user_id = new.user_id and p.plan = 'pro')
              then 25 else 3 end into lim;
  select count(*) into n from watchlist w
   where w.user_id = new.user_id and w.satellite_id <> new.satellite_id;
  if n >= lim then
    raise exception 'You can track up to % satellites on your plan', lim using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists watch_limit on watchlist;
create trigger watch_limit before insert on watchlist
  for each row execute function enforce_watch_limit();

-- 3. Sensible bounds on what users can save (existing rows are left alone; new and edited rows are checked)
alter table watchlist drop constraint if exists watchlist_threshold_ok;
alter table watchlist add constraint watchlist_threshold_ok
  check (threshold_km > 0 and threshold_km <= 5) not valid;
alter table watchlist drop constraint if exists watchlist_name_len;
alter table watchlist add constraint watchlist_name_len
  check (char_length(satellite_name) <= 80) not valid;

do $$
begin
  if to_regclass('public.ground_stations') is not null then
    alter table ground_stations drop constraint if exists ground_stations_name_len;
    alter table ground_stations add constraint ground_stations_name_len
      check (char_length(name) between 1 and 60) not valid;
  end if;
end $$;

-- 4. Stop keeping visitors' IP addresses in the API usage log (the site no longer records them)
do $$
begin
  if to_regclass('public.api_usage') is not null then
    update api_usage set ip_address = null where ip_address is not null;
  end if;
end $$;
