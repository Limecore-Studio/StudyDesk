-- StudyDesk v2.1 (#415): work recorded apart from study.
--
-- ── NOT APPLIED. Needs the owner's approval. ─────────────────────────────
-- Apply it before a release that has the feature. Until then the app keeps the
-- mark on the device it was made on: sync.js finds the column missing and saves
-- the session without it, and a pull leaves the device's mark alone.
--
-- ── Additive only, per `P1` ──────────────────────────────────────────────
--
--   study_sessions.activity  text  null = study, as every row is today.
--                                  'work' = recorded, but not study time.
--                                  No CHECK, so a later kind needs no change
--                                  here; a client counts one it does not know
--                                  as study.
--
-- ── Older clients and NCC ────────────────────────────────────────────────
-- Older StudyDesk versions send named columns, so they never send this one and
-- never clear it. They, and NCC up to 2.0.1, do count a work session as study:
-- they cannot be taught otherwise. NCC only reads the table, and leaves work
-- sessions out from 2.1.
--
-- RLS is unchanged: the column is on rows already covered by the owner-only
-- policy. The data export reads the whole row, so it includes it.

ALTER TABLE public.study_sessions
  ADD COLUMN IF NOT EXISTS activity text;

COMMENT ON COLUMN public.study_sessions.activity IS
  'StudyDesk#415: null = study; ''work'' = recorded but left out of study hours, stats, streaks and NCC''s study signals.';
