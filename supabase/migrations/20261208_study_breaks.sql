-- v1.24 (StudyDesk#365, with NCC#379) — holidays and breaks: a named date
-- range ("Summer break", "Autumn holiday") the user marks so the app knows
-- school is off.
--
-- NOT APPLIED. Written for review; the lead gets the owner's approval and
-- applies it (CLAUDE.md §2: schema DDL needs explicit approval). Until then
-- the StudyDesk client keeps breaks on the device: a pull that finds no table
-- returns nothing, and a queued write retries like any write to a table that
-- does not exist yet.
--
-- Ownership (owner decision 2026-12-07, ~/projects/CLAUDE.md §2):
--   StudyDesk owns it and is its only writer.
--   NCC may READ it, read-only, to put Studies "on break" in the Life score
--   for those weeks (NCC#379). NCC never writes or queues it, skips rows with
--   deleted_at, and must work without it (table missing or read failing).
--   LimeLog does not read it. Export my data (limecore#88) in all three apps
--   lists it: StudyDesk in the same PR; NCC and LimeLog must add
--   `{ table: 'study_breaks' }`, and their limecore#133 check fails until then.
--
-- In StudyDesk a break is shown as a band in Calendar, and timetable lessons
-- inside one are not expected: they never count as absences or in the
-- attendance percentage.
--
-- Columns (the contract NCC reads):
--   id          uuid, client-generated
--   user_id     owner; ON DELETE CASCADE from auth.users
--   name        1..80 characters
--   start_date  first day of the break, a local calendar date (no time, no
--   end_date    zone), inclusive; end_date >= start_date. A one-day holiday
--               has start_date = end_date.
--   term_id     optional academic_terms level it belongs to (a school year,
--               semester or period). ON DELETE SET NULL: the break outlives a
--               purged term. Informational; the dates are what count.
--   created_at, updated_at (set_updated_at: last writer wins, delete wins),
--   deleted_at  tombstone; readers skip rows that have one.
--
-- Not in the supabase_realtime publication: devices learn of a change from
-- the private `user:<uid>` hint (limecore#68) and on every full pull, as
-- progress_counters do. The 90-day purge of tombstones is the same follow-up
-- as progress_counters' (purge_soft_deleted() is rewritten by one migration
-- at a time).
--
-- P1: one new table, additive; nothing existing changes. P2: RLS and an
-- owner-only policy in this migration.

create table if not exists public.study_breaks (
  id          uuid primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  start_date  date not null,
  end_date    date not null,
  term_id     uuid references public.academic_terms (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  constraint study_breaks_dates_ordered check (end_date >= start_date),
  -- A year is the longest thing a break can sensibly be; catches a typo'd
  -- year (2062 for 2026) before it greys out decades of the calendar.
  constraint study_breaks_at_most_a_year check (end_date - start_date <= 366)
);

create index if not exists study_breaks_user_idx on public.study_breaks (user_id);
create index if not exists study_breaks_term_idx on public.study_breaks (term_id);

comment on table public.study_breaks is
  'StudyDesk-owned holidays and breaks (StudyDesk#365). StudyDesk writes; NCC reads read-only (NCC#379) and skips deleted_at rows.';

alter table public.study_breaks enable row level security;

drop policy if exists "study_breaks: own rows" on public.study_breaks;
create policy "study_breaks: own rows"
  on public.study_breaks for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on table public.study_breaks from anon;

-- Last writer wins on the edit stamp, and a tombstone always lands: the same
-- trigger every other synced table uses.
drop trigger if exists study_breaks_set_updated_at on public.study_breaks;
create trigger study_breaks_set_updated_at
  before insert or update on public.study_breaks
  for each row execute function public.set_updated_at();
