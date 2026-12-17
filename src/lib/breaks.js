// StudyDesk#365 (v1.24) — holidays and breaks: a named date range the user
// marks ("Summer break", "Autumn holiday"), optionally under a school year,
// semester or period. Pure: the model and the rules. The device copy and its
// sync are lib/breakStore.js; the table is study_breaks
// (supabase/migrations/20261208_study_breaks.sql), which NCC reads read-only
// for its Life score (NCC#379).
//
// What a break changes in StudyDesk:
//   - Calendar: a band over its days.
//   - Timetable lessons on its days are not expected: the attendance week
//     shows the break instead of the lessons, and an attendance row on a
//     break day (marked before the break was added) counts in neither the
//     numerator nor the denominator, like a cancelled lesson.
//   - The study streak (Stats): a break day with no study neither counts nor
//     ends the streak. A day studied during a break still counts.
//   Plan has no penalty to waive: nothing in it is "missed" for a day off.
//
// Dates are local calendar dates, 'YYYY-MM-DD', inclusive at both ends, and
// compare as strings.

export const MAX_BREAK_DAYS = 366;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const live = (list) => (list || []).filter((b) => b && !b.deletedAt);

/** Breaks still in force, earliest first. */
export function liveBreaks(list) {
  return live(list).sort((a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate));
}

/** The break covering a local date, or null. */
export function breakOn(list, iso) {
  if (!iso) return null;
  return live(list).find((b) => b.startDate <= iso && iso <= b.endDate) || null;
}

/** A predicate for many lookups (a month of calendar cells, a streak walk). */
export function breakDays(list) {
  const ranges = live(list).map((b) => [b.startDate, b.endDate]);
  return (iso) => ranges.some(([s, e]) => s <= iso && iso <= e);
}

/** Days from `startDate` to `endDate`, inclusive, or NaN if either is bad. */
function spanDays(startDate, endDate) {
  const a = Date.UTC(...startDate.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0)));
  const b = Date.UTC(...endDate.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0)));
  return Math.round((b - a) / 86400000);
}

/** How many days a break covers, both ends included. */
export function breakLength({ startDate, endDate }) {
  return spanDays(startDate, endDate) + 1;
}

/**
 * Why a draft cannot be saved, or null. Mirrors the table's checks so a save
 * never fails on the server: 'name' | 'dates' | 'order' | 'long'.
 */
export function breakProblem({ name, startDate, endDate }) {
  const n = (name || '').trim();
  if (!n || n.length > 80) return 'name';
  if (!ISO.test(startDate || '') || !ISO.test(endDate || '')) return 'dates';
  if (endDate < startDate) return 'order';
  if (spanDays(startDate, endDate) > MAX_BREAK_DAYS) return 'long';
  return null;
}

/** Attendance rows that count: none on a break day. */
export function rowsOutsideBreaks(rows, list) {
  const on = breakDays(list);
  return (rows || []).filter((r) => r && !on(r.date));
}

/**
 * The study streak with breaks waived.
 *   days     Set of study-day keys ('YYYY-MM-DD') that have a session
 *   today    today's study-day key
 *   shift    (key, n) => the key n days earlier
 *   isBreak  (key) => boolean
 * Returns { count, last14: [{ on, rest }] } where `rest` marks a break day.
 * As before, the streak is still alive if today has nothing yet but the day
 * before does; a break day with no study is stepped over, not counted.
 */
export function breakAwareStreak(days, today, shift, isBreak = () => false) {
  let cursor = today;
  if (!days.has(cursor)) cursor = shift(cursor, 1);
  let count = 0;
  // A streak cannot outlast a year of breaks; the bound keeps a bad range
  // from walking forever.
  for (let guard = 0; guard < 4000; guard++) {
    if (days.has(cursor)) count += 1;
    else if (!isBreak(cursor)) break;
    cursor = shift(cursor, 1);
  }
  const last14 = [];
  for (let i = 13; i >= 0; i--) {
    const k = shift(today, i);
    last14.push({ on: days.has(k), rest: !days.has(k) && isBreak(k) });
  }
  return { count, last14 };
}

export function fromRow(r) {
  return {
    id: r.id,
    name: r.name || '',
    startDate: r.start_date,
    endDate: r.end_date,
    termId: r.term_id || null,
    updatedAt: r.updated_at || null,
    deletedAt: r.deleted_at || null,
  };
}

/** Newest write per id wins, as on the server; a tombstone is a write. */
export function mergeBreaks(local, pulled) {
  const out = new Map((local || []).map((b) => [b.id, b]));
  for (const b of pulled || []) {
    const cur = out.get(b.id);
    if (!cur || String(b.updatedAt || '') >= String(cur.updatedAt || '')) out.set(b.id, b);
  }
  return [...out.values()];
}

/** Local writes the server lacks or holds older. */
export function unsyncedBreaks(local, pulled) {
  const remote = new Map((pulled || []).map((b) => [b.id, b]));
  return (local || []).filter((b) => {
    const r = remote.get(b.id);
    return !r ? !b.deletedAt : String(b.updatedAt || '') > String(r.updatedAt || '');
  });
}
