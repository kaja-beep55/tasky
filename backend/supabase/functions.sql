-- ============================================================
-- Server-side functions — the ONLY paths that change coins,
-- and the shared audit writer. All coin math happens here,
-- in one transaction with a row lock (no race conditions).
-- The frontend can never write coin_balance directly (RLS).
-- ============================================================

-- ---------- shared audit writer ----------
create or replace function public.write_audit(
  p_action text,
  p_target_type text default null,
  p_target_id text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (actor_user_id, actor_role, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    case when public.is_admin() then 'admin' else 'user' end,
    p_action, p_target_type, p_target_id, p_metadata
  );
end;
$$;

-- ---------- atomic coin change (single source of truth) ----------
-- p_amount: positive integer; p_type: ADD | DEDUCT | RESET
create or replace function public.change_coins(
  p_target_user uuid,
  p_type public.coin_action,
  p_amount integer,
  p_reason text
)
returns table (previous_balance integer, new_balance integer)
language plpgsql security definer
set search_path = public
as $$
declare
  v_prev integer;
  v_new  integer;
begin
  -- 1. Authorization — verified server-side, every time.
  if not public.is_admin() then
    raise exception 'not authorized';
  end if;

  -- 2. Validation — never trust the browser.
  if p_reason is null or char_length(trim(p_reason)) = 0 then
    raise exception 'reason is required';
  end if;

  if p_type in ('ADD', 'DEDUCT') and (p_amount is null or p_amount <= 0) then
    raise exception 'amount must be a positive integer';
  end if;

  -- 3. Lock the row so concurrent admin requests cannot corrupt the balance.
  select p.coin_balance into v_prev
  from public.profiles p
  where p.id = p_target_user
  for update;

  if not found then
    raise exception 'user not found';
  end if;

  -- 4. Backend computes the new balance — the frontend never does.
  if p_type = 'ADD' then
    v_new := v_prev + p_amount;
  elsif p_type = 'DEDUCT' then
    if p_amount > v_prev then
      raise exception 'cannot deduct more than the current balance';
    end if;
    v_new := v_prev - p_amount;
  else -- RESET
    v_new := 0;
  end if;

  -- 5. Update balance + append ledger row + audit (all or nothing).
  update public.profiles
  set coin_balance = v_new
  where id = p_target_user;

  insert into public.coin_transactions
    (user_id, action_type, amount, previous_balance, new_balance, reason, admin_id)
  values
    (p_target_user, p_type, coalesce(p_amount, 0), v_prev, v_new, trim(p_reason), auth.uid());

  perform public.write_audit(
    'coins_' || lower(p_type::text),
    'profile', p_target_user::text,
    jsonb_build_object('amount', p_amount, 'previous', v_prev, 'new', v_new)
  );

  return query select v_prev, v_new;
end;
$$;

-- ---------- task search (number or name, DB-side, indexed) ----------
create or replace function public.search_tasks(p_query text)
returns setof public.tasks
language sql stable
security definer
set search_path = public
as $$
  select *
  from public.tasks
  where
    (p_query ~ '^\d+$' and task_number = p_query::integer)
    or lower(title) like '%' || lower(p_query) || '%'
  order by task_number
  limit 50;
$$;

-- ---------- admin user search (number, username, or name) ----------
create or replace function public.search_users(p_query text)
returns table (
  id uuid,
  user_number text,
  username text,
  name text,
  country text,
  state text,
  coin_balance integer,
  is_blocked boolean,
  created_at timestamptz,
  last_login_at timestamptz
)
language sql stable
security definer
set search_path = public
as $$
  select p.id, p.user_number, p.username, p.name, p.country, p.state,
         p.coin_balance, p.is_blocked, p.created_at, p.last_login_at
  from public.profiles p
  where public.is_admin()                    -- admins only
    and (
      p.user_number = upper(p_query)
      or p.username = lower(p_query)
      or lower(p.name) like '%' || lower(p_query) || '%'
    )
  order by p.name
  limit 20;
$$;
-- Note: password credentials live in auth.users and are never selectable
-- from the client or returned by any function.

-- ---------- grant RPC access to the API roles ----------
grant execute on function public.change_coins(uuid, public.coin_action, integer, text) to authenticated;
grant execute on function public.search_tasks(text) to anon, authenticated;
grant execute on function public.search_users(text) to authenticated;
