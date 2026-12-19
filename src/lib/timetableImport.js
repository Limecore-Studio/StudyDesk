// StudyDesk#414 — lessons from a school timetable's iCalendar export.
//
// WebUntis (the student's own "publish the calendar" link), ManageBac, Wilma,
// EduPage, Google and Outlook can all give a student an .ics of their lessons,
// without a password, so this is the one import path (research:
// side-session-notes/studydesk-v2-timetable-import-research.md). It reads the
// file; nothing here logs in anywhere.
//
// WHAT GOES WHERE. Lessons become `timetable_entries` rows (weekly lessons of
// a term) and NOTHING ELSE. A lesson is not a study session: it must never
// reach `study_sessions`, which would inflate every study statistic in both
// apps. That is why this module returns timetable rows only.
//
// A feed lists dated occurrences (one VEVENT per lesson, the usual shape of a
// school export) or weekly rules (RRULE). Both end up as the same thing: a
// weekly lesson with a weekday, a start and an end, optionally on alternating
// weeks. Occurrences are grouped by (weekday, times, title, room); a group that
// shows up in most weeks is weekly, one that shows up in every other week is
// an alternating-week lesson (weekParity 1 or 2, counted from the term start
// as the Timetable does), and one that shows up once in a multi-week feed is a
// one-off (a substitution, an exam) that is counted and left out. Regularity
// is judged over school weeks inside the term (StudyDesk#428), not over the
// calendar span of a year-long feed.

import { parseIcs } from './icsParse.js';
import { weekParityOf } from './timetable.js';
import { parseLocalDate } from './dates.js';
import { idForEvent } from './feedImport.js';

const DAY_MS = 86400000;
const MAX_LESSONS = 200;

const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');

// Monday-based week number of a local ISO date (any consistent origin will do).
function weekNo(iso) {
  const d = parseLocalDate(iso);
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  return Math.round(Date.UTC(monday.getFullYear(), monday.getMonth(), monday.getDate()) / (7 * DAY_MS));
}

const weekdayOf = (iso) => parseLocalDate(iso).getDay(); // 0 = Sunday, as timetable_entries stores it
const WEEKDAY_CODES = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function parseRrule(rule) {
  const parts = Object.fromEntries(String(rule).split(';').map((p) => p.split('=')));
  if (parts.FREQ !== 'WEEKLY') return null;
  const interval = Math.max(1, parseInt(parts.INTERVAL || '1', 10) || 1);
  if (interval > 2) return null;
  const days = String(parts.BYDAY || '').split(',').map((d) => WEEKDAY_CODES[d.replace(/^[-+\d]+/, '')]).filter((d) => d !== undefined);
  return { interval, days };
}

const sortKey = (l) => ((l.weekday + 6) % 7) * 10000 + Number(l.startsAt.slice(0, 2)) * 60 + Number(l.startsAt.slice(3, 5));

// How many school weeks the "latest stretch" covers when the term has no dates
// (about a jakso and a bit), and how long a gap of empty weeks ends a stretch
// (a two-week holiday does not; a summer does).
const STRETCH_WEEKS = 8;
const STRETCH_GAP = 3;

/** The latest run of school weeks in a sorted list of week numbers. */
function latestStretch(weekNos) {
  const out = [];
  for (let i = weekNos.length - 1; i >= 0 && out.length < STRETCH_WEEKS; i--) {
    if (out.length && out[out.length - 1] - weekNos[i] > STRETCH_GAP) break;
    out.push(weekNos[i]);
  }
  return new Set(out);
}

const untilIso = (rrule) => {
  const m = /(?:^|;)UNTIL=(\d{4})(\d{2})(\d{2})/.exec(String(rrule));
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};

/**
 * What counts as a weekly lesson in a feed of dated occurrences (StudyDesk#428).
 *
 *  1. Only occurrences INSIDE the term's dates are read (`termStart`/`termEnd`,
 *     either may be missing). A term without dates uses the latest stretch of
 *     school weeks in the feed. The rest is counted as `outside`.
 *  2. Regularity is measured over SCHOOL WEEKS (weeks with any lesson), never
 *     calendar weeks, so holidays and breaks do not dilute it.
 *  3. A lesson (same weekday, times, title, room) is
 *       - weekly when it is in at least 30% of the school weeks;
 *       - alternating-week when all its weeks share one calendar parity, it
 *         appears at least three times and in most weeks of that parity;
 *       - a one-off otherwise (a substitution, an exam), left out and counted.
 *     With a single school week every lesson is a weekly lesson.
 *
 * @param {string} text  the .ics document
 * @param {{termStart?: string|null, termEnd?: string|null}} opts  the term the lessons go into: its dates bound
 *   what is read, and its start counts the alternating weeks
 * @returns {{lessons: Array<{key, title, room, weekday, startsAt, endsAt, weekParity, count}>,
 *            name: string|null, stats: {events, cancelled, allDay, outside, oneOff, unsupported, unusable, errors, tooMany, schoolWeeks}}}
 */
export function lessonsFromIcs(text, { termStart = null, termEnd = null } = {}) {
  const { events, name, errors } = parseIcs(String(text ?? ''));
  const stats = { events: events.length, cancelled: 0, allDay: 0, outside: 0, oneOff: 0, unsupported: 0, unusable: 0, errors, tooMany: false, schoolWeeks: 0 };
  const parityOf = (iso) => (termStart ? weekParityOf(iso, termStart) : null) ?? 1;
  const inTerm = (iso) => (!termStart || iso >= termStart) && (!termEnd || iso <= termEnd);

  const lessons = new Map(); // key -> lesson
  let singles = [];

  for (const e of events) {
    if (e.status === 'CANCELLED') { stats.cancelled++; continue; }
    if (!e.start || e.start.allDay) { stats.allDay++; continue; }
    const start = e.start.time;
    const end = e.end && !e.end.allDay && e.end.iso === e.start.iso ? e.end.time : null;
    if (!start || !end || end <= start) { stats.unusable++; continue; }
    const title = norm(e.summary);
    if (!title) { stats.unusable++; continue; }
    const room = norm(e.location);
    const base = { title, room, startsAt: start, endsAt: end };

    if (e.rrule) {
      const rule = parseRrule(e.rrule);
      if (!rule) { stats.unsupported++; continue; }
      // A rule that ended before the term started, or starts after it ends, is not this term's.
      const until = untilIso(e.rrule);
      if ((termStart && until && until < termStart) || (termEnd && e.start.iso > termEnd)) { stats.outside++; continue; }
      const days = rule.days.length ? rule.days : [weekdayOf(e.start.iso)];
      const weekParity = rule.interval === 2 ? parityOf(e.start.iso) : null;
      for (const weekday of days) {
        const key = [weekday, start, end, title, room, weekParity ?? 0].join('|');
        if (!lessons.has(key)) lessons.set(key, { key, ...base, weekday, weekParity, count: 0 });
        lessons.get(key).count++;
      }
      continue;
    }
    singles.push({ ...base, iso: e.start.iso });
  }

  // 1. Which occurrences are read: the term's dates, else the latest stretch.
  if (termStart || termEnd) {
    const kept = singles.filter((x) => inTerm(x.iso));
    stats.outside += singles.length - kept.length;
    singles = kept;
  } else if (singles.length) {
    const stretch = latestStretch([...new Set(singles.map((x) => weekNo(x.iso)))].sort((a, b) => a - b));
    const kept = singles.filter((x) => stretch.has(weekNo(x.iso)));
    stats.outside += singles.length - kept.length;
    singles = kept;
  }

  // 2. School weeks: the weeks that have any lesson.
  const schoolWeeks = new Set(singles.map((x) => weekNo(x.iso)));
  stats.schoolWeeks = schoolWeeks.size;

  // 3. Group the dated occurrences into lessons.
  const groups = new Map();
  for (const x of singles) {
    const weekday = weekdayOf(x.iso);
    const gkey = [weekday, x.startsAt, x.endsAt, x.title, x.room].join('|');
    if (!groups.has(gkey)) groups.set(gkey, { lesson: { ...x, weekday }, weeks: new Set(), firstIso: x.iso, count: 0 });
    const g = groups.get(gkey);
    g.weeks.add(weekNo(x.iso));
    g.count++;
    if (x.iso < g.firstIso) g.firstIso = x.iso;
  }
  for (const g of groups.values()) {
    const present = g.weeks.size;
    let weekParity = null;
    if (schoolWeeks.size > 1) {
      if (present < 2) { stats.oneOff++; continue; }
      const parities = new Set([...g.weeks].map((w) => ((w % 2) + 2) % 2));
      const sameParity = [...schoolWeeks].filter((w) => ((w % 2) + 2) % 2 === [...parities][0]).length;
      const ratio = present / schoolWeeks.size;
      if (schoolWeeks.size >= 5 && present >= 3 && parities.size === 1 && present / sameParity >= 0.6 && ratio <= 0.65) weekParity = parityOf(g.firstIso);
      else if (ratio < 0.3) { stats.oneOff++; continue; }
    }
    const { title, room, weekday, startsAt, endsAt } = g.lesson;
    const key = [weekday, startsAt, endsAt, title, room, weekParity ?? 0].join('|');
    if (!lessons.has(key)) lessons.set(key, { key, title, room, weekday, startsAt, endsAt, weekParity, count: g.count });
  }

  let list = [...lessons.values()].sort((a, b) => sortKey(a) - sortKey(b));
  if (list.length > MAX_LESSONS) { stats.tooMany = true; list = list.slice(0, MAX_LESSONS); }
  return { lessons: list, name, stats };
}

/**
 * Lessons → timetable rows for one term, ready for ADD_TT_ENTRY / EDIT_TT_ENTRY
 * and the `upsert_timetable` outbox kind. The id is derived from the account,
 * the term and the lesson, so importing the same file again lands on the same
 * rows (an update, not a second copy) on every device. A lesson whose title
 * matches a course name (ignoring case) is linked to that course.
 *
 * @returns {Promise<Array>} rows; `known` is true when the id already exists
 */
export async function planImport({ lessons, termId, userId = null, courses = [], existingIds = new Set() }) {
  const byName = new Map();
  for (const c of courses) if (c?.name && !c.deletedAt) byName.set(norm(c.name).toLowerCase(), c.id);
  const rows = [];
  for (const l of lessons) {
    const id = await idForEvent(l.key, { userId, feedUrl: `timetable-import:${termId}` });
    rows.push({
      id, termId, seriesId: null,
      subjectId: byName.get(norm(l.title).toLowerCase()) ?? null,
      title: l.title, weekday: l.weekday, startsAt: l.startsAt, endsAt: l.endsAt,
      room: l.room, color: null, weekParity: l.weekParity ?? null,
      known: existingIds.has(id),
    });
  }
  return rows;
}
