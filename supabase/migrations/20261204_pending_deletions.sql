-- limecore#136 (v1.23) — scheduled account erasure.
--
-- CTO decision 2026-12-04 on limecore#136: no delete-account request erases at
-- once. A request records a row here, 7 days out. The user (or anyone holding
-- their session) can cancel it in any app by deleting the row, and a daily
-- job erases what is due through the delete-account function's worker path.
-- See supabase/functions/delete-account/handler.js.
--
-- Additive only. Applying this needs, in order:
--   1. this migration (it creates the Vault secret itself, see section 3);
--   2. `supabase functions deploy delete-account --no-verify-jwt`.
-- Until both are done the clients treat a missing table as "nothing pending".
--
-- StudyDesk owns this table and its writer (the function). NCC and LimeLog read
-- and delete their user's own row for the cancel banner, as RLS allows.

-- ── 1. The table ────────────────────────────────────────────────────────────
create table if not exists public.pending_deletions (
  -- One pending deletion per user. ON DELETE CASCADE is load-bearing: the
  -- erase deletes the auth user, and the row must go with it (and a cascade
  -- from auth.users is what lets delete-account's admin.deleteUser succeed).
  user_id      uuid primary key references auth.users (id) on delete cascade,
  requested_at timestamptz not null default now(),
  erase_after  timestamptz not null,
  -- 30 days covers the 7-day window with room; a bad clock or a typo in the
  -- function cannot schedule an erase years out, or in the past.
  constraint pending_deletions_window
    check (erase_after > requested_at and erase_after <= requested_at + interval '30 days')
);

-- The worker reads rows by due date.
create index if not exists pending_deletions_erase_after_idx
  on public.pending_deletions (erase_after);

-- ── 2. RLS: read and cancel your own row; nothing else ──────────────────────
-- No INSERT or UPDATE policy, on purpose: only delete-account (service role,
-- which bypasses RLS) writes a row, so a client can neither schedule a
-- deletion without the notice email nor move its date.
alter table public.pending_deletions enable row level security;

drop policy if exists pending_deletions_select on public.pending_deletions;
create policy pending_deletions_select on public.pending_deletions
  for select to authenticated using ((select auth.uid()) = user_id);

-- Cancelling. A token holder can cancel too; that only keeps the account.
drop policy if exists pending_deletions_delete on public.pending_deletions;
create policy pending_deletions_delete on public.pending_deletions
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.pending_deletions from anon;
revoke insert, update, truncate, references, trigger on public.pending_deletions from authenticated;
grant select, delete on public.pending_deletions to authenticated;

-- ── 3. The worker's shared secret, kept in Vault ────────────────────────────
-- Generated here, inside the database: nobody types it, it is not in git,
-- and it never needs to leave Postgres. The cron job (section 5) reads it to
-- call the worker, and the function checks it through
-- erasure_worker_secret_ok() rather than holding a copy of its own.
-- Two v4 UUIDs: 244 random bits, from core Postgres, with no extension needed.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'erasure_worker_secret') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'erasure_worker_secret',
      'limecore#136: shared secret between pg_cron and delete-account''s worker path'
    );
  end if;
end
$$;

-- True only for the exact secret. SECURITY DEFINER so the service role can
-- check without reading Vault; not callable by anon or authenticated, so a
-- client cannot use it to guess.
create or replace function public.erasure_worker_secret_ok(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    length(p_secret) >= 32 and exists (
      select 1 from vault.decrypted_secrets
      where name = 'erasure_worker_secret' and decrypted_secret = p_secret
    ),
    false
  );
$$;
revoke execute on function public.erasure_worker_secret_ok(text) from public, anon, authenticated;
grant execute on function public.erasure_worker_secret_ok(text) to service_role;

-- ── 4. pg_net (not enabled on this project before v1.23) and pg_cron ────────
create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ── 5. The daily job ────────────────────────────────────────────────────────
-- 03:45 UTC daily, clear of NCC's weekly purge-soft-deleted (Sun 03:15).
-- It calls the worker only when something is due, so most days it does
-- nothing. The worker erases up to 25 per call; any rest goes the next day.
-- pg_net is asynchronous: the result is in net._http_response (kept ~6 h),
-- and the function's own logs say what was erased.
-- StudyDesk#338: pg_net keeps each queued request, x-erasure-secret header
-- included, in its request queue until it is sent (seconds). Supabase lets
-- anon and authenticated read net.* inside the database, so what protects it
-- is that the REST API does not expose the net schema (checked 2026-12-23,
-- limecore#150). Never expose it, and never add a caller-rights function in
-- public that reads or uses net.*.
-- Unschedule first, so re-running this file does not add a second job.
do $$
begin
  perform cron.unschedule('erase-due-deletions')
  where exists (select 1 from cron.job where jobname = 'erase-due-deletions');
end
$$;

select cron.schedule(
  'erase-due-deletions',
  '45 3 * * *',
  $job$
  select net.http_post(
    url := 'https://hkktorzhaqnfqsnlstda.supabase.co/functions/v1/delete-account',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-erasure-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'erasure_worker_secret')
    ),
    body := '{"worker": true}'::jsonb,
    timeout_milliseconds := 120000
  )
  where exists (select 1 from public.pending_deletions where erase_after <= now());
  $job$
);
