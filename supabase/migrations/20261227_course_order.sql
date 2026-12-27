-- StudyDesk v2.1 (#568): the user's own course order.
--
-- ── NOT APPLIED. Needs the owner's approval. ─────────────────────────────
-- Apply it before a release that has the feature. Until then the app keeps
-- the order on the device: sync.js `setCourseOrder` finds the column missing
-- and stops there, and nothing else reads or writes it.
--
-- ── Additive only, per `P1` ──────────────────────────────────────────────
--
--   subjects.sort_order  integer  0 = first. null = not arranged: after the
--                                 numbered ones. Not unique: two devices can
--                                 leave a tie, which the app shows in a fixed
--                                 order and the next arrange clears.
--
-- ── Older clients and NCC ────────────────────────────────────────────────
-- Both send named columns (see 20261218_grade_kinds.sql), so they never send
-- this one and never clear it.
--
-- RLS is unchanged: the column is on rows already covered by the owner-only
-- policy. The data export reads the whole row, so it includes it.

ALTER TABLE public.subjects
  ADD COLUMN IF NOT EXISTS sort_order integer;

COMMENT ON COLUMN public.subjects.sort_order IS
  'StudyDesk#568: place in the user''s own course order, 0 first; null = not arranged. Written alone, with updated_at moved by 1 ms, so it never outranks an edit of the course itself.';
