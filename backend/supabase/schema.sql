-- ============================================================
-- Tasky — Supabase / PostgreSQL schema (production-grade)
-- Run order: 1) schema.sql  2) policies.sql  3) functions.sql  4) seed.sql
-- ============================================================

create extension if not exists "pgcrypto";

-- ============================================================
-- PROFILES
-- Linked 1:1 with auth.users (passwords live ONLY in auth.users,
-- hashed by Supabase Auth — never in this table, never in frontend).
-- ============================================================
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  user_number   text not null unique check (user_number ~ '^U[0-9]{4,10}$'),
  username      text not null unique check (username ~ '^[a-z0-9_]{3,30}$'),
  name          text not null check (char_length(name) between 2 and 80),
  country       text not null check (char_length(country) between 2 and 80),
  state         text not null check (char_length(state) between 1 and 80),
  coin_balance  integer not null default 250 check (coin_balance >= 0),
  is_active     boolean not null default true,
  is_blocked    boolean not null default false,
  last_login_at timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index profiles_user_number_idx on public.profiles (user_number);
create index profiles_username_idx    on public.profiles (username);
create index profiles_name_idx        on public.profiles (lower(name));

-- ============================================================
-- ADMIN ROLES
-- Role lives in its own table so a normal user can never flip
-- their own role through the public API (no RLS update path).
-- ============================================================
create table public.admin_roles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id),
  granted_at timestamptz not null default now()
);

-- Server-side admin check used by RLS policies and functions.
-- security definer so it can read admin_roles even when RLS hides it.
create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_roles where user_id = auth.uid()
  );
$$;

-- ============================================================
-- TASKS
-- ============================================================
create table public.tasks (
  id           uuid primary key default gen_random_uuid(),
  task_number  integer not null unique check (task_number > 0),
  title        text not null check (char_length(title) between 3 and 140),
  image_path   text,                         -- path inside the task-images bucket
  target_url   text check (
                 target_url is null or target_url ~ '^https://[a-z0-9][^[:space:]]*$'
               ),                            -- https only, no javascript: schemes
  description  text not null check (char_length(description) between 3 and 1000),
  reward_coins integer not null check (reward_coins between 0 and 100000),
  what_to_do   jsonb not null default '[]'::jsonb,
  rules        jsonb not null default '[]'::jsonb,
  is_active    boolean not null default true,
  created_by   uuid references auth.users(id) on delete set null,
  updated_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index tasks_number_idx on public.tasks (task_number);
create index tasks_title_idx  on public.tasks (lower(title));
create index tasks_active_idx on public.tasks (is_active) where is_active;

-- ============================================================
-- COIN TRANSACTIONS  (append-only ledger)
-- ============================================================
create type public.coin_action as enum ('ADD', 'DEDUCT', 'RESET');

create table public.coin_transactions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles(id) on delete cascade,
  action_type      public.coin_action not null,
  amount           integer not null check (amount >= 0),
  previous_balance integer not null check (previous_balance >= 0),
  new_balance      integer not null check (new_balance >= 0),
  reason           text not null check (char_length(reason) between 1 and 200),
  admin_id         uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now()
);

create index coin_tx_user_idx on public.coin_transactions (user_id, created_at desc);
create index coin_tx_time_idx on public.coin_transactions (created_at desc);

-- ============================================================
-- AUDIT LOGS  (append-only; never store passwords or admin codes)
-- ============================================================
create table public.audit_logs (
  id            uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_role    text not null check (actor_role in ('user', 'admin', 'system')),
  action        text not null,
  target_type   text,
  target_id     text,
  metadata      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

create index audit_actor_idx on public.audit_logs (actor_user_id);
create index audit_time_idx  on public.audit_logs (created_at desc);

-- ============================================================
-- ADMIN AUTH ATTEMPTS  (rate limiting / lockout for the 10-digit code)
-- ============================================================
create table public.admin_auth_attempts (
  id           bigint generated always as identity primary key,
  ip_hash      text not null,             -- sha256 of IP, not the raw IP
  attempted_at timestamptz not null default now(),
  success      boolean not null default false
);

create index admin_attempts_ip_idx on public.admin_auth_attempts (ip_hash, attempted_at);

-- ============================================================
-- updated_at triggers
-- ============================================================
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
create trigger tasks_touch before update on public.tasks
  for each row execute function public.touch_updated_at();

-- ============================================================
-- USERNAME + USER NUMBER generation (backend-owned, never from browser)
-- ============================================================
create or replace function public.assign_profile_identity()
returns trigger language plpgsql security definer
set search_path = public
as $$
declare
  slug text;
  n    integer;
begin
  -- unique numeric user number: U100001, U100002, ...
  new.user_number := 'U' || (100000 + floor(random() * 900000))::int;
  while exists (select 1 from public.profiles where user_number = new.user_number) loop
    new.user_number := 'U' || (100000 + floor(random() * 900000))::int;
  end loop;

  -- unique username slug derived from the display name
  slug := lower(regexp_replace(new.name, '[^a-zA-Z0-9]+', '', 'g'));
  if char_length(slug) < 3 then slug := slug || '_user'; end if;
  new.username := slug;
  n := 0;
  while exists (select 1 from public.profiles where username = new.username) loop
    n := n + 1;
    new.username := slug || n;
  end loop;

  return new;
end;
$$;

create trigger profiles_identity before insert on public.profiles
  for each row execute function public.assign_profile_identity();
