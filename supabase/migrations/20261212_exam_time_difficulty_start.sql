-- StudyDesk v1.24 (#389, owner decision 2026-12-11): exams get a time, a 1–5
-- difficulty and an editable "Start studying" date (design pass 2, frame F4).
--
-- ── APPLIED 2026-12-12, with the owner's approval ────────────────────────
-- Live as `exam_time_difficulty_start`, exactly as drafted (applied by the
-- lead). Backfill checked after: easy 196 → 1, medium 530 → 3, hard 212 → 4,
-- brutal 155 → 5; the 34 rows with no difficulty untouched; updated_at kept
-- (no row stamped that day). Security advisors: nothing new.
-- The app keeps its PGRST204-tolerant upsert for these columns anyway.
--
-- ── Additive only, per `P1` ──────────────────────────────────────────────
--
-- Three new nullable columns. Nothing existing is altered, renamed or dropped.
-- In particular `difficulty` (text: easy / medium / hard / brutal) stays:
-- every shipped StudyDesk reads and writes it, and NCC reads exams (v1.22,
-- read-only countdowns). A trigger keeps it and the new 1–5 level in step,
-- whichever one a client writes, so old builds keep working unchanged.
--
--   exam_time         time      Wall-clock, like assignments.due_time: an exam
--                               at 09:00 is at 09:00 local whatever the UTC
--                               offset that week. Null = no time (all day).
--   difficulty_level  smallint  1..5. Null only where `difficulty` is null or
--                               unknown, as today.
--   study_start       date      Null = derived from the difficulty (as today).
--                               Set = the user's own date, which overrides the
--                               derived one everywhere (calendar, Next Up,
--                               reminders). The app ignores a stored date that
--                               falls after the exam (an old build can move the
--                               exam without knowing about this column).
--
-- ── Older clients cannot null the new columns ────────────────────────────
--
-- upsertExam (sync.js) sends a named-column object through supabase-js
-- `.upsert()`. PostgREST turns that into INSERT … ON CONFLICT (id) DO UPDATE
-- SET for the columns in the payload only, so a build that does not know
-- exam_time / difficulty_level / study_start never sends them and never
-- touches them. There is no whole-row replace anywhere in the exam path
-- (pushDiff → upsert_exam → upsertExam; reconcile re-queues the same kind).
--
-- ── The 1–5 scale and the four named levels ──────────────────────────────
--
--   level  lead time  named level (what old builds see)
--     1     3 days    easy
--     2     5 days    medium   (tie between easy and medium: rounds to the
--                               earlier start, so an old build never starts
--                               studying later than the new one)
--     3     7 days    medium
--     4    14 days    hard
--     5    21 days    brutal
--
--   named → level: easy 1, medium 3, hard 4, brutal 5 (the backfill, and any
--   write from an old build).
--
-- The trigger only reacts to a CHANGE, so an old build re-saving an exam with
-- its unchanged `difficulty` leaves a level of 2 alone. If one statement
-- changes both, the level wins (only new builds send it, and they send the
-- matching name anyway).
--
-- Trigger order: BEFORE triggers fire by name, so `exams_difficulty_in_step`
-- runs before `exams_set_updated_at` (the LWW guard). If the guard then
-- rejects a stale write it returns OLD, discarding this trigger's change with
-- the rest of the write, which is what we want.
--
-- The backfill UPDATE keeps each row's updated_at (the guard keeps a stamp
-- that is neither null nor in the future), so it does not make rows look newer
-- to any client. Connected clients get one realtime echo per row; content they
-- know about is unchanged.

alter table public.exams
  add column if not exists exam_time        time,
  add column if not exists difficulty_level smallint,
  add column if not exists study_start      date;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'exams_difficulty_level_1_5') then
    alter table public.exams
      add constraint exams_difficulty_level_1_5 check (difficulty_level between 1 and 5);
  end if;
end;
$$;

create or replace function public.exams_difficulty_in_step()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  level_changed boolean;
  name_changed  boolean;
begin
  if tg_op = 'INSERT' then
    level_changed := new.difficulty_level is not null;
    name_changed  := not level_changed and new.difficulty is not null;
  else
    level_changed := new.difficulty_level is distinct from old.difficulty_level;
    name_changed  := not level_changed and new.difficulty is distinct from old.difficulty;
  end if;

  if level_changed and new.difficulty_level is not null then
    new.difficulty := case new.difficulty_level
      when 1 then 'easy'
      when 2 then 'medium'
      when 3 then 'medium'
      when 4 then 'hard'
      when 5 then 'brutal'
    end;
  elsif name_changed then
    new.difficulty_level := case new.difficulty
      when 'easy'   then 1
      when 'medium' then 3
      when 'hard'   then 4
      when 'brutal' then 5
      else null
    end;
  end if;
  return new;
end;
$function$;

drop trigger if exists exams_difficulty_in_step on public.exams;
create trigger exams_difficulty_in_step
  before insert or update on public.exams
  for each row execute function public.exams_difficulty_in_step();

-- Backfill: existing rows get their level from the name.
update public.exams
   set difficulty_level = case difficulty
     when 'easy'   then 1
     when 'medium' then 3
     when 'hard'   then 4
     when 'brutal' then 5
   end
 where difficulty_level is null
   and difficulty in ('easy', 'medium', 'hard', 'brutal');
