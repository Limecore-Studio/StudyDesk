-- StudyDesk v2.1 (#261, #225): a course's terms, and its own grade scale.
--
-- ── NOT APPLIED. Needs the owner's approval. ─────────────────────────────
-- Apply it before a release that has the features. Until then the app keeps
-- both on the device they were set on: sync.js finds the columns missing and
-- saves the course without them, and a pull leaves the device's values alone.
--
-- ── Additive only, per `P1` ──────────────────────────────────────────────
--
--   subjects.term_weights  jsonb  null = every grade counts together, as today.
--                                 Otherwise [{ id, name, from, weight }], the
--                                 terms that are combined into the course grade.
--                                 `from` is the term's first day. It is a copy,
--                                 so the average needs no other table, and a
--                                 past course keeps its grade when a term is
--                                 deleted.
--   subjects.grade_scale   jsonb  null = the account's scale, as today.
--                                 Otherwise the shape of the custom scale in
--                                 user_preferences.grade_scale: { min, max,
--                                 passMark, direction, name, steps?, report? }.
--
-- The limits are shape and size only. A preset with named steps and report
-- bands is under 2 KiB; the largest scale the client can make is 4.7 KiB
-- (20261116_grade_scale_size.sql).
--
-- ── Older clients and NCC ────────────────────────────────────────────────
-- Every writer of subjects sends named columns, so a version that does not know
-- these never sends them and never clears them. Older StudyDesk and NCC up to
-- 2.0.1 show such a course's plain average, and average its numbers with the
-- others unconverted, as they do today. NCC reads both from 2.1 and never
-- writes either.
--
-- RLS is unchanged: the columns are on rows already covered by the owner-only
-- policy. The data export reads the whole row, so it includes them.

ALTER TABLE public.subjects
  ADD COLUMN IF NOT EXISTS term_weights jsonb,
  ADD COLUMN IF NOT EXISTS grade_scale jsonb;

ALTER TABLE public.subjects
  DROP CONSTRAINT IF EXISTS subjects_term_weights_shape;
ALTER TABLE public.subjects
  ADD CONSTRAINT subjects_term_weights_shape
  CHECK (
    term_weights IS NULL
    OR (jsonb_typeof(term_weights) = 'array' AND pg_column_size(term_weights) <= 8192)
  );

ALTER TABLE public.subjects
  DROP CONSTRAINT IF EXISTS subjects_grade_scale_shape;
ALTER TABLE public.subjects
  ADD CONSTRAINT subjects_grade_scale_shape
  CHECK (
    grade_scale IS NULL
    OR (jsonb_typeof(grade_scale) = 'object' AND pg_column_size(grade_scale) <= 8192)
  );

COMMENT ON COLUMN public.subjects.term_weights IS
  'StudyDesk#261: null = off; otherwise [{id, name, from, weight}], the terms averaged separately and combined into the course grade. NCC reads it and never writes it.';
COMMENT ON COLUMN public.subjects.grade_scale IS
  'StudyDesk#225: null = the account''s grade scale; otherwise this course''s own, in the shape of the custom scale in user_preferences.grade_scale. NCC reads it and never writes it.';
