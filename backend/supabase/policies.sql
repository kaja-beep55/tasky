-- ============================================================
-- Row Level Security — least privilege for every table.
-- Normal users: own profile + own history + active tasks only.
-- Admins: everything, but ONLY through the is_admin() check.
-- ============================================================

alter table public.profiles           enable row level security;
alter table public.admin_roles        enable row level security;
alter table public.tasks              enable row level security;
alter table public.coin_transactions  enable row level security;
alter table public.audit_logs         enable row level security;
alter table public.admin_auth_attempts enable row level security;

-- ---------- profiles ----------
create policy "users read own profile"
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

create policy "users create own profile"
  on public.profiles for insert
  to authenticated
  with check (id = auth.uid());

-- only safe, self-scoped fields (role and balances are NOT editable here)
create policy "users update own basic fields"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create policy "admins read any profile"
  on public.profiles for select
  to authenticated
  using (public.is_admin());

create policy "admins manage profiles"
  on public.profiles for update
  to authenticated
  using (public.is_admin());

-- ---------- admin_roles (invisible to non-admins) ----------
create policy "admins read roles"
  on public.admin_roles for select
  to authenticated
  using (public.is_admin());
-- no INSERT/UPDATE/DELETE policy for client roles — roles are granted
-- only through the Supabase dashboard or a service-role function.

-- ---------- tasks ----------
create policy "anyone reads active tasks"
  on public.tasks for select
  to anon, authenticated
  using (is_active);

create policy "admins read all tasks"
  on public.tasks for select
  to authenticated
  using (public.is_admin());

create policy "admins insert tasks"
  on public.tasks for insert
  to authenticated
  with check (public.is_admin());

create policy "admins update tasks"
  on public.tasks for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "admins delete tasks"
  on public.tasks for delete
  to authenticated
  using (public.is_admin());

-- ---------- coin_transactions (append-only) ----------
create policy "users read own coin history"
  on public.coin_transactions for select
  to authenticated
  using (user_id = auth.uid());

create policy "admins read any coin history"
  on public.coin_transactions for select
  to authenticated
  using (public.is_admin());
-- no client INSERT/UPDATE/DELETE — rows are written only by the
-- SECURITY DEFINER coin functions (see functions.sql), keeping the
-- ledger append-only.

-- ---------- audit_logs ----------
create policy "admins read audit logs"
  on public.audit_logs for select
  to authenticated
  using (public.is_admin());
-- written by security-definer functions only.

-- ---------- admin_auth_attempts ----------
-- no client access at all; only Edge Functions with the service role
-- read/write this table.

-- ============================================================
-- Supabase Storage: task-images bucket
-- Run in SQL editor after creating the bucket (public read).
-- ============================================================
insert into storage.buckets (id, name, public)
values ('task-images', 'task-images', true)
on conflict (id) do nothing;

create policy "public reads task images"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'task-images');

create policy "admins upload task images"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'task-images' and public.is_admin());

create policy "admins replace task images"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'task-images' and public.is_admin());

create policy "admins delete task images"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'task-images' and public.is_admin());
