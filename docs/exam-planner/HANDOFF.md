# Exam planner: handoff

Branch `claude/exam-planner-95f92e`, cut from `develop` at `d870c35` (after 2.1.0). For
StudyDesk#154. Built 2026-12-29. Nothing is pushed, no pull request exists, no database was
touched, and no account was signed in to. **No migration is needed for what is built.**

## What it does

Pick one or more exams, tick the topics they cover, set the hours you can study, and get study
blocks up to the day before the exam. The blocks fit around lessons, commitments, other planned
blocks and other exams. Look the plan over, move or remove blocks, then add them. After that,
download them as an `.ics` file for Google, Apple or Outlook calendars.

It opens from "Plan study time" on an exam card (Plan and course pages), and from the header of the
Exams list in Plan.

Accepting writes ordinary `planned_sessions` rows through the same reducer actions and outbox
operations as a block drawn in the Calendar. Nothing goes to `study_sessions`.

## Where the code is

| File | What |
|---|---|
| `src/lib/examPlanner.js` | The planning. Pure and deterministic; `now` is passed in. The algorithm is described at the top. |
| `src/lib/examPlanner.test.js` | 41 tests, including 150 seeded random weeks that check the rules below. |
| `src/lib/ics.js` | New `planned` option. The ordinary Calendar export is unchanged. |
| `src/lib/ics.planned.test.js` | 4 tests, including reading the file back with `parseIcs`. |
| `src/features/plan/ExamPlannerSheet.jsx`, `examPlanner.css` | The screen. Lazy-loaded. |
| `src/i18n/examPlannerStrings.json` | The screen's strings, `xp.*`, ten languages. Two shared ones are in `planFormStrings.json` (`pf.planStudy`, `pf.removeRest`). |
| `PlanView.jsx`, `CourseDetailView.jsx`, `ExamCard.jsx` | The buttons that open it. |
| `CalendarView.jsx` | Editing a planner block says "Remove the rest of this plan" instead of "Stop repeating". |

## How it plans

1. All blocks in a plan have the same length (25, 45, 60 or 90 min). A day holds as many as fit its
   free time and the daily maximum.
2. Each exam asks for topics × blocks per topic, plus review. The starting number comes from the
   exam's difficulty.
3. When there is not room for everything, the exam with the smallest share of what it needs gets
   the next block, as long as every block still fits before its own exam. Exams close together
   share the time instead of the first one taking it all.
4. The last blocks before an exam are review. The rest go on the emptiest days, spread out.
5. Anything that did not fit is explained above the list in plain sentences, for example "Mechanics:
   9h 45m of the suggested 11h 15m fits before the exam."

Rules the tests hold: no overlap with anything, nothing in the past, nothing on or after the exam
day, never over the daily maximum, nothing on free days, same input gives the same plan. Covered
separately: clock changes (Helsinki, both directions), A/B weeks and week start, no free time, exam
today or tomorrow, several exams close together.

## Decisions, and why

| Decision | Why |
|---|---|
| **A plan's blocks carry the exam's id as `series_id`.** | The column is a nullable uuid label with no foreign key, already in production. It syncs, needs no migration, and lets a new plan find and replace the earlier one. Installed versions see a repeating plan, and their "Stop repeating" clears it. **This is the choice most worth checking**, because it gives an existing column a second meaning. |
| Uses the existing exam topics and calls them "Topics". | `exams[].topics` is there and people tick it already. "Chapters" would be a second word for the same thing until #204 exists. |
| The exam day is never planned. | A morning exam leaves nothing useful, and the app does not know how long an exam lasts. A block can still be moved there by hand, with a note. |
| Other exams with a time are kept free for 2 hours. | Exam length is not stored. |
| 15 minutes of rest after lessons, commitments and blocks. | Without it the plan is back to back. Not a setting yet. |
| Warnings for overlaps, but only a past time blocks saving. | The Calendar lets people overlap on purpose. |
| Breaks: lessons are skipped and study is still planned. | Holidays before exams are when many people study. Free weekdays can be excluded. |
| Without a timetable, "Earliest" starts at 16:00 and the screen says so. | The app cannot see the school day. |
| Hours and block length are kept on the device (`localStorage`, key `studydesk-exam-planner`) and written on accept. | It is a small preference, and syncing it needs a column. |
| Replacing removes only blocks still ahead and not logged. | Logged study and its link to the block stay. |

## Checks

Run on the ThinkPad on 2026-12-29, on the final code:

| Check | Result |
|---|---|
| `npm test` | 1550 passed, 173 files |
| `npm run lint` | passed |
| `npm run build`, `check:dist-fresh` | passed |
| `check:bundle-size` | 656.6 KiB of 660.06 KiB, the same as before the feature. The planner loads as its own 53 kB file. |
| `check:boot` | passed, using the installed Chrome (`BOOT_CHECK_CHROMIUM=/usr/bin/google-chrome`), because Playwright's browser is not installed here |
| Line endings, i18n literals, IME, export tables, dependency order, secrets, assets | passed |
| `check:native-plugins` | **fails in this worktree**: it looks for `node_modules` here, and the packages are in the main checkout. No dependency changed. CI will run it properly. |

`plannedSeries.test.js` failed on the first full run, because it wants every `upsert_planned`
payload to name `seriesId`. The payload already had it through a spread; it is now written out.

Looked at in the built-in browser with made-up guest data (two exams, weekday lessons, a weekly
commitment), at 375×812 and 1280×800:

- Setup, plan and done steps. Changing a block's time (overlap warning shown), removing and putting
  back a block, "Pick at least one exam", and the discard question.
- Added a 14-block plan: 14 `plannedSessions`, 0 `studySessions`. Re-planned with two exams: the 14
  were replaced by 22, with no overlaps among them.
- Export: 15 events (14 blocks and the exam), times in UTC.
- Calendar week view on both widths. "Remove the rest of this plan" cleared that exam's later
  blocks and left the other exam's.
- Arabic in dark mode and German on the phone width. No sideways scrolling and no console errors.
  Two faults were found and fixed: Latin titles sat on the wrong side in Arabic, and a German
  sentence ended in two full stops.

## Not done, and not checked

- **Not tried on Android or in the desktop app**, and not against a signed-in account. The outbox
  operations are covered by unit tests only.
- **Export does not work in the Android app.** Its WebView has no file download, the same limit the
  Calendar export has. The screen says so instead of showing a dead button. #118 (a calendar feed)
  is the real fix, and it matters here because many users are on Android.
- The ordinary Calendar export still leaves planned blocks out.
- Deleting an exam or moving its date leaves its blocks where they were. Planning again replaces
  them after a move. After a delete they have to be removed in the Calendar, and there the button
  reads "Stop repeating" again, because the exam is gone.
- Which topics a block covers is only in its title. Ticking a topic done does not change the plan.
- Nothing points to the planner from Next Up or the first-day steps. That is where the 2026-12-27
  finding about deadlines suggests it could help, but it adds to the startup chunk.
- On a phone in German, the Exams header wraps to two lines, because "Lernzeit planen" and
  "Hinzufügen" do not fit side by side.
- The translations need native readers, as with other new strings.

## Questions for Emil

1. Is `series_id = exam.id` acceptable for good, or should `planned_sessions` get an `exam_id`
   column before release? Changing it later means handling both.
2. "Topics" or "Chapters" in the interface?
3. Are the starting amounts right? Per topic: 45, 60, 90, 120 or 150 minutes for difficulty 1 to 5.
   They are a guess, and the user can change them (`TOPIC_MIN` in `examPlanner.js`).
4. Should deleting an exam offer to remove its planned blocks?
5. Should this ship before #118, when Android users cannot export yet?

## How to try it

```bash
npm run dev
```

Continue as a guest. Add a course and an exam about ten days ahead, and give the exam a few topics.
Add some lessons in Plan → Timetable. Open the exam in Plan → List and press "Plan study time". To
see time being shared, add a second exam two days after the first and tick both.

## Proposed migration (not applied, not needed for this branch)

Real chapters belong to the course and are #204. If that is built, the planner could read them
instead of exam topics. This is a draft for that discussion and has not been run anywhere.

```sql
-- PROPOSAL ONLY. Additive: one new table, three nullable columns.
create table if not exists public.course_units (
  id          uuid primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  subject_id  uuid not null references public.subjects (id) on delete cascade,
  parent_id   uuid references public.course_units (id) on delete cascade, -- null = chapter
  title       text not null check (char_length(title) between 1 and 200),
  position    integer not null default 0,
  done_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists course_units_user_idx    on public.course_units (user_id);
create index if not exists course_units_subject_idx on public.course_units (subject_id);
create index if not exists course_units_parent_idx  on public.course_units (parent_id);

alter table public.course_units enable row level security;
drop policy if exists "course_units: own rows" on public.course_units;
create policy "course_units: own rows"
  on public.course_units for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
revoke all on table public.course_units from anon;

drop trigger if exists course_units_set_updated_at on public.course_units;
create trigger course_units_set_updated_at
  before insert or update on public.course_units
  for each row execute function public.set_updated_at();

-- Which chapters an exam covers: a list of course_units ids. Null = use topics.
alter table public.exams            add column if not exists unit_ids uuid[];
-- Replaces the series_id convention, if question 1 goes that way.
alter table public.planned_sessions add column if not exists exam_id uuid references public.exams (id) on delete set null;
-- #204: a session logged to a chapter.
alter table public.study_sessions   add column if not exists unit_id uuid references public.course_units (id) on delete set null;

create index if not exists planned_sessions_exam_idx on public.planned_sessions (exam_id) where exam_id is not null;
create index if not exists study_sessions_unit_idx   on public.study_sessions (unit_id)   where unit_id is not null;
```

It also has to include:

- `course_units` in `purge_soft_deleted()`, in the same migration, starting from the live function.
- `course_units` in "Export my data" in all three apps.
- The new columns treated as optional when writing, as `upsertTolerant` does for others.
- If the realtime channel ever binds the table, it must join `supabase_realtime` in the same
  migration, or the whole channel stops (limecore#24). `study_breaks` avoids this by relying on the
  private hint, and this table can too.

Check the column names and types against production first. This was written from the migration
files, not the live schema.

## Draft comment for #154 (not posted)

> The study schedule is built on a branch and waiting for review.
>
> You pick one or more exams, tick the topics they cover and set the hours you can study. StudyDesk
> then suggests study blocks up to the day before the exam, around your lessons, commitments and
> other planned blocks. Harder exams get more time, and exams close together share it. If something
> does not fit, it says how much.
>
> You can move or remove any block before saving. The blocks land in the Calendar as planned, so
> they do not count as study until you do them. On the web and desktop you can also export them to
> another calendar. That does not work in the Android app yet (#118).
>
> Still open: chapters that belong to a course (#204), and following a change to the exam's date.
