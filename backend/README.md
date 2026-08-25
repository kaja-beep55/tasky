# Tasky Backend — Supabase

Production-grade backend for the existing Tasky frontend (`/index.html`, `/styles.css`, `/app.js`).
The database becomes the single source of truth; the frontend only requests operations,
and the backend decides whether they are allowed.

## What's included

| File | Purpose |
|---|---|
| `supabase/schema.sql` | Tables: `profiles`, `admin_roles`, `tasks`, `coin_transactions`, `audit_logs`, `admin_auth_attempts` + constraints, indexes, identity triggers |
| `supabase/policies.sql` | Row Level Security for every table + `task-images` Storage bucket policies |
| `supabase/functions.sql` | `change_coins()` (atomic ADD/DEDUCT/RESET with row lock), `search_tasks()`, `search_users()`, audit writer |
| `supabase/functions/admin-auth/index.ts` | Edge Function: verifies the 10-digit admin code **server-side**, with rate limiting (5 attempts / 10 min), 15-min lockout, hashed-IP logging, HMAC session token |
| `supabase/seed.sql` | Demo tasks 1001–1003 and two demo profiles |

## Security model (highlights)

- **Passwords** live only in `auth.users`, hashed by Supabase Auth — never in `profiles`,
  never in frontend JS, never in localStorage.
- **Admin role** lives in `admin_roles` with no client-writable path, so a user can never
  escalate themselves via the API.
- **The 10-digit admin code** is stored only as the `ADMIN_CODE` server-side secret;
  `admin-auth` compares it in constant time and rate-limits by hashed IP.
- **Coins** change only inside `change_coins()` — one transaction with `SELECT ... FOR UPDATE`,
  so concurrent requests cannot corrupt balances. The frontend never computes balances.
- **RLS** is enabled on every table; the service-role key is used only inside Edge Functions.
- **URLs** are constrained to `https://` at the database level (no `javascript:` schemes).
- **Images** go to the `task-images` Storage bucket — paths only in the `tasks` table.
- **Audit log** records admin unlocks and every coin change; it never stores secrets.

## Setup

```bash
# 1. Create a Supabase project, then run the SQL in order (SQL Editor):
#    schema.sql → policies.sql → functions.sql → seed.sql

# 2. Deploy the Edge Function
supabase functions deploy admin-auth

# 3. Set server-side secrets (never in the repo or frontend)
supabase secrets set ADMIN_CODE=<your-10-digit-code> \
  ADMIN_SESSION_SECRET=<random-long-string> \
  ALLOWED_ORIGIN=https://kaja-beep55.github.io

# 4. Create your first admin
#    - Sign up a user via Supabase Auth
#    - insert into public.admin_roles (user_id) values ('<that-user-uuid>');
```

## Client calls (from the existing frontend)

- Public tasks: `supabase.from('tasks').select('*').eq('is_active', true)` (RLS-filtered)
- Task search: `supabase.rpc('search_tasks', { p_query: '1003' })`
- Add coins (admin): `supabase.rpc('change_coins', { p_target_user, p_type: 'ADD', p_amount: 100, p_reason })`
- Admin unlock: `POST /functions/v1/admin-auth` with `{ code }` → returns a 30-min `admin_token`

## Notes / honest limitations

- The current frontend (`app.js`) still runs on localStorage mock data until it is rewired
  to the calls above — the backend is complete and standalone, the wiring is the next step.
- No system is "100% unhackable"; this implements defense-in-depth (RLS + least privilege +
  server-side validation + rate limiting + audit logging). Verify RLS and secrets before going live.
