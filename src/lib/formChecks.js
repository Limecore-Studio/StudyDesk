// StudyDesk#528 (SD-8) — what each of the term, lesson, break, study block and
// blocker forms refuses, as { field: string key }. The forms translate the keys
// (`messages`), and the field named gets the focus.
import { timeToMinutes } from './timetable.js';
import { parseWhole } from './numberText.js';
import { breakProblem } from './breaks.js';

/** The keys as texts. */
export const messages = (problems, t) => Object.fromEntries(Object.entries(problems).map(([field, key]) => [field, t(key)]));

export function termProblems({ name, startsOn, endsOn }) {
  const e = {};
  if (!name.trim()) e.name = 'pf.needName';
  // The DB carries the same check. Catching it here means the user gets a
  // sentence instead of a constraint violation surfacing five retries deep
  // in the outbox with no screen to show it on.
  if (startsOn && endsOn && endsOn < startsOn) e.endsOn = 'tt.errDates';
  return e;
}

/** `start` and `end` as HH:MM. */
function timeProblems(start, end) {
  const e = {};
  const from = timeToMinutes(start), to = timeToMinutes(end);
  if (from === null) e.start = 'pf.needStart';
  if (to === null) e.end = 'pf.needEnd';
  else if (from !== null && to <= from) e.end = 'tt.errOrder';
  return e;
}

export function lessonProblems({ subjectId, title, weekdays, start, end }) {
  const e = timeProblems(start, end);
  // The DB requires a subject OR a non-blank title, so a row the server is
  // certain to reject is never queued.
  if (!subjectId && !title.trim()) e.subjectId = 'tt.errIdentity';
  // A lesson on no days is not a lesson. Refused rather than saved as a
  // deletion, which is not what Save means.
  if (weekdays.length === 0) e.weekdays = 'tt.errNoDays';
  return e;
}

export function breakProblems({ name, startDate, endDate }) {
  const e = {};
  if (!name.trim()) e.name = 'pf.needName';
  if (!startDate) e.startDate = 'pf.needFirstDay';
  if (!endDate) e.endDate = 'pf.needLastDay';
  const problem = startDate && endDate ? breakProblem({ name: 'x', startDate, endDate }) : null;
  if (problem === 'order') e.endDate = 'breaks.errOrder';
  if (problem === 'long') e.endDate = 'breaks.errLong';
  return e;
}

export function blockProblems({ date, start, duration }) {
  const e = {};
  if (!date) e.date = 'pf.needDate';
  if (timeToMinutes(start) === null) e.start = 'pf.needStart';
  // StudyDesk#517: a decimal or an empty box used to do nothing, without a word.
  const minutes = parseWhole(duration);
  if (!Number.isFinite(minutes) || minutes < 1) e.duration = 'pf.wholeMinutes';
  else if (minutes > 1440) e.duration = 'pf.maxMinutes';
  return e;
}

export function blockerProblems({ title, startsOn, start, end, repeat, endsOn }) {
  const e = timeProblems(start, end);
  if (!title.trim()) e.title = 'pf.needName';
  if (!startsOn) e.startsOn = 'pf.needDate';
  if (repeat === 'weekly' && endsOn && endsOn < startsOn) e.endsOn = 'tt.errDates';
  return e;
}
