-- StudyDesk v2 (#412): kinds of grades, with weights per course.
--
-- ── Applied 2026-12-19, after the owner's approval. ──────────────────────
-- The app already tolerates the columns being absent: sync.js `upsertGrade` /
-- `upsertSubject` retry without them on PGRST204, and a grade or weight set
-- before the migration lands stays local until the next push after it.
--
-- ── Additive only, per `P1` ──────────────────────────────────────────────
--
-- Two new nullable columns. Nothing existing is altered, renamed or dropped.
--
--   grades.kind            text   One of the kind ids the app knows (exam,
--                                 test, quiz, oral, homework, project, other)
--                                 or null = "not set". The CHECK is a shape
--                                 check (lowercase id, ≤ 24 chars), not a list
--                                 of values, so a later app version can add a
--                                 kind without another migration.
--   subjects.kind_weights  jsonb  null = the course is weighted the way it is
--                                 today. Otherwise an object {kind: weight},
--                                 only the ratios matter. Capped at 1 KiB.
--
-- ── Older clients and NCC ────────────────────────────────────────────────
--
-- Every writer of grades/subjects (StudyDesk upsertGrade/upsertSubject, NCC's
-- subject/grade upserts) sends a named-column object through supabase-js
-- `.upsert()`; PostgREST builds INSERT … ON CONFLICT (id) DO UPDATE SET for
-- the columns in the payload only. A build that does not know the new columns
-- never sends them and never nulls them. NCC keeps reading grades/subjects as
-- before; its course averages ignore kinds (tracked as a follow-up issue, an
-- owner decision), so for NCC the numbers stay what they were.
--
-- RLS is unchanged: the new columns live on rows already covered by
-- `user_id = auth.uid()` policies. No new table, so nothing for
-- supabase/user-tables.json or the data export to learn.

ALTER TABLE public.grades
  ADD COLUMN IF NOT EXISTS kind text;

ALTER TABLE public.grades
  DROP CONSTRAINT IF EXISTS grades_kind_shape;
ALTER TABLE public.grades
  ADD CONSTRAINT grades_kind_shape
  CHECK (kind IS NULL OR kind ~ '^[a-z][a-z0-9_]{0,23}$');

ALTER TABLE public.subjects
  ADD COLUMN IF NOT EXISTS kind_weights jsonb;

ALTER TABLE public.subjects
  DROP CONSTRAINT IF EXISTS subjects_kind_weights_shape;
ALTER TABLE public.subjects
  ADD CONSTRAINT subjects_kind_weights_shape
  CHECK (
    kind_weights IS NULL
    OR (jsonb_typeof(kind_weights) = 'object' AND pg_column_size(kind_weights) <= 1024)
  );
