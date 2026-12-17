-- v1.24 (StudyDesk#352) — the official (report-card) GPA a user enters for a
-- past term or school year, shown next to the calculated one.
--
-- NOT APPLIED. Written for review; the lead gets the owner's approval and
-- applies it (CLAUDE.md §2: schema DDL needs explicit approval). Until it is
-- applied the client keeps the figures on the device: a pull that finds no
-- table returns nothing, and a queued write fails and retries like any other
-- write to a table that does not exist yet.
--
-- StudyDesk-only, like progress_counters: NCC and LimeLog read none of it
-- (NCC#317's export lists it, see below). P1: one new table, additive; no
-- existing column or row changes.
--
-- One row per user per past term or year, keyed by the archive's own labels:
--   scope 'term': a Period history group, (school_year, period) — the same
--                 School year + Period tags the archive groups courses by
--                 (StudyDesk#351). '' stands for "none" (a year archived as a
--                 whole has period = '').
--   scope 'year': a whole school year, period = ''.
-- The client derives `id` from (user, scope, school_year, period), so two
-- devices that set the same term's figure write one row and the newer write
-- wins (set_updated_at), as progress_counter_days does. The unique constraint
-- states the same rule for any other writer.
--
-- Clearing the figure sets official_gpa to NULL rather than deleting the row:
-- with no tombstone there is nothing for delete-wins to lock, so a figure
-- cleared on one device and set again later on another still syncs, and the
-- 90-day purge (limecore#89) has nothing to do here.
--
-- grade_mode: the scale the figure was entered on (ib | us | custom). The
-- client applies a figure only while the user is on that scale; on another
-- it is listed, not used.
-- in_cumulative: whether the figure replaces the calculated one in the
-- cumulative GPA across past terms (the user's choice per figure).
--
-- P2: RLS and an owner-only policy in this migration. ON DELETE CASCADE from
-- auth.users, so delete-account (auth.admin.deleteUser) still erases
-- everything. Not in the supabase_realtime publication: other devices read it
-- when GPA history opens (and on the next full pull of that screen).
--
-- Export (limecore#88): StudyDesk's SERVER_TABLES lists gpa_official in the
-- same PR. NCC and LimeLog must add `{ table: 'gpa_official' }` too; their
-- copy of check-export-tables (limecore#133) fails until they do.

create table if not exists public.gpa_official (
  id            uuid primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  scope         text not null check (scope in ('term', 'year')),
  school_year   text not null default '' check (char_length(school_year) <= 80),
  period        text not null default '' check (char_length(period) <= 80),
  -- NULL = cleared. numeric(7,2) matches grades.grade (20260924), so any
  -- scale a grade can be on, a GPA can be too.
  official_gpa  numeric(7, 2) check (official_gpa is null or official_gpa between -99999.99 and 99999.99),
  grade_mode    text not null default 'ib' check (grade_mode in ('ib', 'us', 'custom')),
  in_cumulative boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint gpa_official_year_has_no_period check (scope <> 'year' or period = ''),
  constraint gpa_official_one_per_term unique (user_id, scope, school_year, period)
);

alter table public.gpa_official enable row level security;

drop policy if exists "gpa_official: own rows" on public.gpa_official;
create policy "gpa_official: own rows"
  on public.gpa_official for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.gpa_official from anon;

-- Last writer wins on the edit stamp: the trigger every other synced table
-- uses (20260925_lww_clamp_delete_wins.sql). It reads deleted_at through
-- to_jsonb, so a table without that column is fine (progress_counter_days).
drop trigger if exists gpa_official_set_updated_at on public.gpa_official;
create trigger gpa_official_set_updated_at
  before insert or update on public.gpa_official
  for each row execute function public.set_updated_at();
