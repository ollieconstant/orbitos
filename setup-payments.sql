-- OrbitOS plans & payments: run once in Supabase → SQL Editor.
-- One row per user who has ever started a subscription. The Stripe webhook keeps it up to date.
create table if not exists profiles (
  user_id                 uuid primary key references auth.users(id) on delete cascade,
  plan                    text not null default 'free',   -- 'free' or 'pro'
  plan_status             text,                           -- Stripe status: trialing, active, past_due, canceled…
  stripe_customer_id      text unique,
  stripe_subscription_id  text,
  current_period_end      timestamptz,
  updated_at              timestamptz default now()
);
create index if not exists idx_profiles_plan on profiles(plan);

-- Users can read their own plan; only the server (secret key) can change it.
alter table profiles enable row level security;
drop policy if exists "Users read own profile" on profiles;
create policy "Users read own profile"
  on profiles for select to authenticated
  using (auth.uid() = user_id);
