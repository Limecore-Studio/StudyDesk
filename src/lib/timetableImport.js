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
// one-off (a substitution, an exam) that is counted and left out.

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

/**
 * @param {string} text  the .ics document
 * @param {{termStart?: string|null}} opts  the term the lessons go into: its start counts the alternating weeks
 * @returns {{lessons: Array<{key, title, room, weekday, startsAt, endsAt, weekParity, count}>,
 *            name: string|null, stats: {events, cancelled, allDay, oneOff, unsupported, unusable, errors, tooMany}}}
 */
export function lessonsFromIcs(text, { termStart = null } = {}) {
  const { events, name, errors } = parseIcs(String(text ?? ''));
  const stats = { events: events.length, cancelled: 0, allDay: 0, oneOff: 0, unsupported: 0, unusable: 0, errors, tooMany: false };
  const parityOf = (iso) => (termStart ? weekParityOf(iso, termStart) : null) ?? 1;

  const lessons = new Map(); // key -> lesson
  const groups = new Map();  // key -> { lesson, weeks:Set, firstIso }
  const singles = [];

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

  // Dated occurrences.
  const allWeeks = new Set(singles.map((s) => weekNo(s.iso)));
  const feedWeeks = allWeeks.size ? Math.max(...allWeeks) - Math.min(...allWeeks) + 1 : 0;
  for (const s of singles) {
    const weekday = weekdayOf(s.iso);
    const gkey = [weekday, s.startsAt, s.endsAt, s.title, s.room].join('|');
    if (!groups.has(gkey)) groups.set(gkey, { lesson: { ...s, weekday }, weeks: new Set(), firstIso: s.iso, count: 0 });
    const g = groups.get(gkey);
    g.weeks.add(weekNo(s.iso));
    g.count++;
    if (s.iso < g.firstIso) g.firstIso = s.iso;
  }
  for (const g of groups.values()) {
    const present = g.weeks.size;
    let weekParity = null;
    if (feedWeeks > 1) {
      if (present < 2) { stats.oneOff++; continue; }
      const parities = new Set([...g.weeks].map((w) => ((w % 2) + 2) % 2));
      const ratio = present / feedWeeks;
      if (feedWeeks >= 6 && present >= 3 && parities.size === 1 && ratio >= 0.35 && ratio <= 0.65) weekParity = parityOf(g.firstIso);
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
