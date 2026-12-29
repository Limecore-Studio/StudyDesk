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
// weeks. Occurrences are grouped by (weekday, times, title); a group that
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

// Week number of a local ISO date, weeks starting on `weekStart` (0 = Sunday,
// as the Timetable resolves it from the locale). Any consistent origin will do.
function weekNo(iso, weekStart = 1) {
  const d = parseLocalDate(iso);
  const first = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() - weekStart + 7) % 7));
  return Math.round(Date.UTC(first.getFullYear(), first.getMonth(), first.getDate()) / (7 * DAY_MS));
}

const oddEven = (n) => ((n % 2) + 2) % 2;

const weekdayOf = (iso) => parseLocalDate(iso).getDay(); // 0 = Sunday, as timetable_entries stores it
const WEEKDAY_CODES = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function parseRrule(rule) {
  const parts = Object.fromEntries(String(rule).split(';').map((p) => p.split('=')));
  if (parts.FREQ !== 'WEEKLY') return null;
  const interval = Math.max(1, parseInt(parts.INTERVAL || '1', 10) || 1);
  if (interval > 2) return null;
  // A set: a repeated day multiplied the dates until the app ran out of memory.
  const days = [...new Set(String(parts.BYDAY || '').split(',').map((d) => WEEKDAY_CODES[d.replace(/^[-+\d]+/, '')]).filter((d) => d !== undefined))];
  const count = parseInt(parts.COUNT || '', 10);
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(parts.UNTIL || '');
  return { interval, days, count: count > 0 ? count : null, until: m ? `${m[1]}-${m[2]}-${m[3]}` : null };
}

const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A weekly rule's dates between `from` and `to` (either may be null), oldest
 *  first and at most a year of them, honouring INTERVAL, BYDAY, COUNT and
 *  UNTIL (StudyDesk#435). */
function ruleDates(startIso, days, rule, from, to) {
  const start = parseLocalDate(startIso);
  const monday = new Date(start.getFullYear(), start.getMonth(), start.getDate() - ((start.getDay() + 6) % 7));
  const ordered = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const out = [];
  let seen = 0;
  for (let week = 0; week < 1040; week += rule.interval) {
    for (const day of ordered) {
      const iso = isoOf(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + week * 7 + ((day + 6) % 7)));
      if (iso < startIso) continue;
      if ((rule.until && iso > rule.until) || (rule.count && seen >= rule.count) || (to && iso > to)) return out;
      seen++;
      if (!from || iso >= from) out.push({ iso, weekday: day });
      if (out.length >= 52 * ordered.length) return out;
    }
  }
  return out;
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

/** `(date) => date` moving a UTC time to `zone`'s wall clock, or null when the
 *  calendar names no zone this device knows. */
function zoneClock(zone) {
  // "UTC" says how the file was written, not where the school is: the device's
  // zone then, as with no zone named (StudyDesk#466).
  if (!zone || /^(etc\/)?(utc|uct|gmt([+-]?0)?|universal|zulu|greenwich)$/i.test(zone.trim())) return null;
  let fmt;
  try {
    fmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch { return null; }
  return (date) => {
    if (date?.utc === undefined) return date;
    const p = Object.fromEntries(fmt.formatToParts(date.utc).map((x) => [x.type, x.value]));
    return { ...date, iso: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  };
}

/** The room a lesson is usually in now (#437, #468): the one whose second
 *  latest date is the most recent, so one week's swap never wins, even in the
 *  last listed week. With no room used twice, the latest. */
function usualRoom(ordered) {
  const uses = new Map(); // room -> its dates, oldest first
  for (const x of ordered) {
    if (!uses.has(x.room)) uses.set(x.room, new Set());
    uses.get(x.room).add(x.iso);
  }
  const rank = (set) => {
    const d = [...set];
    return `${d[d.length - 2] ?? '0000-00-00'} ${d[d.length - 1]}`;
  };
  return [...uses].reduce((best, next) => (rank(next[1]) >= rank(best[1]) ? next : best))[0];
}

/** Whether two of a slot's rooms are used at once: on more than half of the
 *  rarer room's dates. One week that lists both is not (#468). */
function usedAtOnce(dateSets) {
  return dateSets.some((a, i) => dateSets.slice(i + 1).some((b) => (
    [...a].filter((d) => b.has(d)).length > Math.min(a.size, b.size) / 2
  )));
}

/** Whether `x` is the rarer form of the lesson `y`: a double lesson the school
 *  lists as two singles in some weeks (StudyDesk#428). Same title and day, one
 *  inside the other's times, never on the same date, and in the same stretch
 *  of weeks; a lesson that changed length for good follows the old one instead.
 *  A tie goes to the longer one. */
function otherForm(x, y) {
  const [a, b] = [x.lesson, y.lesson];
  if (x === y || a.title !== b.title || a.weekday !== b.weekday || a.weekParity || b.weekParity) return false;
  const inside = a.startsAt >= b.startsAt && a.endsAt <= b.endsAt;
  const around = a.startsAt <= b.startsAt && a.endsAt >= b.endsAt;
  if (inside === around) return false; // apart, or the same times
  if (a.count > b.count || (a.count === b.count && around)) return false;
  if (x.dates.some((d) => y.dates.includes(d))) return false;
  return x.dates[0] <= y.dates[y.dates.length - 1] && y.dates[0] <= x.dates[x.dates.length - 1];
}

/**
 * What counts as a weekly lesson in a feed of dated occurrences (StudyDesk#428).
 *
 *  1. Only occurrences INSIDE the term's dates are read (`termStart`/`termEnd`,
 *     either may be missing). A term without dates uses the latest stretch of
 *     school weeks in the feed. The rest is counted as `outside`. A weekly
 *     rule must have an occurrence in that window (COUNT, UNTIL, #435).
 *  2. Regularity is measured over SCHOOL WEEKS (weeks with any lesson), never
 *     calendar weeks, so holidays and breaks do not dilute it.
 *  3. A lesson is a (weekday, times, title); a room that changes during the
 *     term is the same lesson with the room it is usually in now (#437, #468),
 *     rooms used at once (on more than half of the rarer room's dates) are
 *     separate lessons. It is
 *       - alternating-week (#436) when all its weeks share one parity, there
 *         are at least two of them, it is in most weeks of that parity that
 *         had lessons on that weekday, and at least two of the other parity
 *         had lessons it was not in;
 *       - else weekly when in at least 30% of the school weeks (and at least 2);
 *       - else a one-off (a substitution, an exam), left out and counted.
 *     With a single school week every lesson is a weekly lesson, unless the
 *     file also has weekly rules: its single events in one week are then exams
 *     and evenings, not lessons (#467).
 *     A double lesson that some weeks list as two singles is one lesson, in
 *     the form it has most often.
 *  4. A moved single occurrence (RECURRENCE-ID) of a repeating event is a
 *     one-off, not a second weekly lesson.
 *
 * @param {string} text  the .ics document
 * @param {{termStart?: string|null, termEnd?: string|null, weekStart?: number, today?: string}} opts
 *   the term the lessons go into (its dates bound what is read, its start counts
 *   the alternating weeks), the Timetable's week start, and today (for a term
 *   without dates)
 * @returns {{lessons: Array<{key, title, room, weekday, startsAt, endsAt, weekParity, count}>,
 *            name: string|null, stats: {events, cancelled, allDay, outside, oneOff, unsupported, unusable, errors, tooMany, schoolWeeks}}}
 */
export function lessonsFromIcs(text, { termStart = null, termEnd = null, weekStart = 1, today = isoOf(new Date()) } = {}) {
  const { events, name, timezone, errors } = parseIcs(String(text ?? ''));
  // Times exported in UTC are read in the school's zone when the calendar names
  // it, not the device's (StudyDesk#438).
  const inZone = zoneClock(timezone);
  const stats = { events: events.length, cancelled: 0, allDay: 0, outside: 0, oneOff: 0, unsupported: 0, unusable: 0, errors, tooMany: false, schoolWeeks: 0 };
  const inTerm = (iso) => (!termStart || iso >= termStart) && (!termEnd || iso <= termEnd);
  const repeating = new Set(events.filter((e) => e.rrule).map((e) => e.uid));

  const lessons = new Map(); // key -> lesson
  let singles = [];
  const rules = [];

  for (const raw of events) {
    const e = inZone ? { ...raw, start: inZone(raw.start), end: inZone(raw.end) } : raw;
    if (e.status === 'CANCELLED') { stats.cancelled++; continue; }
    if (!e.start || e.start.allDay) { stats.allDay++; continue; }
    const start = e.start.time;
    const end = e.end && !e.end.allDay && e.end.iso === e.start.iso ? e.end.time : null;
    if (!start || !end || end <= start) { stats.unusable++; continue; }
    const title = norm(e.summary);
    if (!title) { stats.unusable++; continue; }
    const base = { title, room: norm(e.location), startsAt: start, endsAt: end };

    if (e.rrule) {
      const rule = parseRrule(e.rrule);
      if (!rule) { stats.unsupported++; continue; }
      rules.push({ base, rule, iso: e.start.iso });
      continue;
    }
    if (e.recurrenceId && repeating.has(e.uid)) { stats.oneOff++; continue; }
    singles.push({ ...base, iso: e.start.iso });
  }

  // 1. Which occurrences are read: the term's dates, else the latest stretch.
  let windowFrom = termStart;
  if (termStart || termEnd) {
    const kept = singles.filter((x) => inTerm(x.iso));
    stats.outside += singles.length - kept.length;
    singles = kept;
  } else if (singles.length) {
    const stretch = latestStretch([...new Set(singles.map((x) => weekNo(x.iso, weekStart)))].sort((a, b) => a - b));
    const kept = singles.filter((x) => stretch.has(weekNo(x.iso, weekStart)));
    stats.outside += singles.length - kept.length;
    singles = kept;
    windowFrom = kept.map((x) => x.iso).sort()[0] ?? today;
  } else {
    windowFrom = today;
  }

  // Alternating weeks are counted from the term start, as the Timetable does.
  // Without one, from the first lesson read, so A and B still differ (#436).
  const reference = termStart ?? [...singles, ...rules].map((x) => x.iso).sort()[0] ?? null;
  const parityOf = (iso) => (reference ? weekParityOf(iso, reference, weekStart) : null) ?? 1;

  let hasRules = false; // a weekly rule that applies in this term
  const ruleSlots = new Map(); // weekday|times|title|parity -> its rooms
  for (const { base, rule, iso } of rules) {
    const days = rule.days.length ? rule.days : [weekdayOf(iso)];
    const dates = ruleDates(iso, days, rule, windowFrom, termEnd);
    if (!dates.length) { stats.outside++; continue; }
    hasRules = true;
    const weekParity = rule.interval === 2 ? parityOf(iso) : null;
    const { room, ...what } = base;
    for (const weekday of days) {
      const k = [weekday, what.startsAt, what.endsAt, what.title, weekParity ?? 0].join('|');
      if (!ruleSlots.has(k)) ruleSlots.set(k, { ...what, weekday, weekParity, count: 0, rooms: new Map(), uses: [] });
      const slot = ruleSlots.get(k);
      slot.count++;
      if (!slot.rooms.has(room)) slot.rooms.set(room, new Set());
      for (const d of dates) {
        if (d.weekday !== weekday) continue;
        slot.rooms.get(room).add(d.iso);
        slot.uses.push({ room, iso: d.iso });
      }
    }
  }
  // A room changed with "this and following events" arrives as two rules in
  // one slot, one after the other: that is one lesson, in its room now (#483).
  for (const { rooms, uses, ...slot } of ruleSlots.values()) {
    const apart = !uses.length || usedAtOnce([...rooms.values()]);
    const chosen = apart ? [...rooms.keys()] : [usualRoom(uses.sort((a, b) => a.iso.localeCompare(b.iso)))];
    for (const room of chosen) {
      const key = [slot.weekday, slot.startsAt, slot.endsAt, slot.title, room, slot.weekParity ?? 0].join('|');
      lessons.set(key, { key, room, ...slot });
    }
  }

  // 2. School weeks: the weeks that have any lesson (and, per weekday, the
  // weeks that have a lesson on that day).
  const schoolWeeks = new Set(singles.map((x) => weekNo(x.iso, weekStart)));
  stats.schoolWeeks = schoolWeeks.size;
  const dayWeeks = new Map();
  for (const x of singles) {
    const d = weekdayOf(x.iso);
    if (!dayWeeks.has(d)) dayWeeks.set(d, new Set());
    dayWeeks.get(d).add(weekNo(x.iso, weekStart));
  }

  // 3. Group the dated occurrences into lessons.
  const slots = new Map(); // weekday|times|title -> occurrences
  for (const x of singles) {
    const k = [weekdayOf(x.iso), x.startsAt, x.endsAt, x.title].join('|');
    if (!slots.has(k)) slots.set(k, []);
    slots.get(k).push(x);
  }
  const groups = [];
  for (const list of slots.values()) {
    const rooms = new Map();
    for (const x of list) { if (!rooms.has(x.room)) rooms.set(x.room, []); rooms.get(x.room).push(x); }
    const atOnce = usedAtOnce([...rooms.values()].map((xs) => new Set(xs.map((x) => x.iso))));
    // Rooms that take turns by week (odd in one, even in the other) stay two
    // alternating lessons.
    const sides = [...rooms.values()].map((xs) => new Set(xs.map((x) => weekNo(x.iso, weekStart))));
    const turns = sides.length === 2
      && sides.every((w) => w.size >= 2 && new Set([...w].map(oddEven)).size === 1)
      && oddEven([...sides[0]][0]) !== oddEven([...sides[1]][0]);
    if (atOnce || turns) groups.push(...rooms.values());
    else groups.push(list);
  }
  const found = [];
  for (const list of groups) {
    const ordered = [...list].sort((a, b) => a.iso.localeCompare(b.iso));
    const first = ordered[0];
    const room = usualRoom(ordered);
    const weekday = weekdayOf(first.iso);
    const weeks = new Set(ordered.map((x) => weekNo(x.iso, weekStart)));
    const present = weeks.size;
    let weekParity = null;
    if (schoolWeeks.size > 1 || hasRules) {
      const parities = new Set([...weeks].map(oddEven));
      // Measured against the weeks with lessons on this weekday (so holidays
      // don't count), or all school weeks when the weekday has nothing at all
      // in the other weeks.
      const [own] = parities;
      const onDay = [...dayWeeks.get(weekday)];
      const pool = onDay.some((w) => oddEven(w) !== own) ? onDay : [...schoolWeeks];
      const same = pool.filter((w) => oddEven(w) === own).length;
      if (present >= 2 && parities.size === 1 && present / same >= 0.6 && pool.length - same >= 2) weekParity = parityOf(first.iso);
      else if (present < 2 || present / schoolWeeks.size < 0.3) { stats.oneOff++; continue; }
    }
    const { title, startsAt, endsAt } = first;
    const key = [weekday, startsAt, endsAt, title, room, weekParity ?? 0].join('|');
    found.push({ lesson: { key, title, room, weekday, startsAt, endsAt, weekParity, count: list.length }, dates: ordered.map((x) => x.iso) });
  }
  for (const x of found) {
    if (found.some((y) => otherForm(x, y))) { stats.oneOff += 1; continue; }
    if (!lessons.has(x.lesson.key)) lessons.set(x.lesson.key, x.lesson);
  }

  let list = [...lessons.values()].sort((a, b) => sortKey(a) - sortKey(b));
  if (list.length > MAX_LESSONS) { stats.tooMany = true; list = list.slice(0, MAX_LESSONS); }
  return { lessons: list, name, stats };
}

// ── Re-import (StudyDesk#432, #433, #434) ─────────────────────────────────
//
// An imported lesson is recognised without a new column: its id is a hash, so
// it is a version 5 UUID (uuidFromName), while a lesson made by hand gets a
// version 4 one from crypto.randomUUID. The id syncs and never changes, so this
// also holds on another device, after signing out, and after the lesson's own
// fields have changed (StudyDesk#471). This device's list of imported ids stays
// as a second sign. Everything else was made by hand: it can stop a duplicate,
// and is never changed or removed.

const isHashedId = (id) => /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-/i.test(String(id));

const STORE = 'sd-tt-imported';
const MAX_REMEMBERED = 2000;

export function importedIds() {
  try {
    const ids = JSON.parse(localStorage.getItem(STORE) || '[]');
    return new Set(Array.isArray(ids) ? ids : []);
  } catch { return new Set(); }
}

export function rememberImported(ids) {
  try {
    const all = [...new Set([...importedIds(), ...ids])].slice(-MAX_REMEMBERED);
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch { /* private mode: the ids themselves still tell */ }
}

const hm = (t) => String(t ?? '').slice(0, 5);
const lower = (t) => norm(t).toLowerCase();
const minutes = (t) => Number(hm(t).slice(0, 2)) * 60 + Number(hm(t).slice(3, 5));

/**
 * What importing these lessons into one term would do.
 *
 * @param {{lessons, termId: string, userId?: string|null, courses?: Array,
 *          existing?: Array, imported?: Set<string>}} args  `existing` is the
 *   term's live timetable entries, `imported` this device's imported ids
 * @returns {Promise<{add: Array, update: Array, unchanged: Array, mine: Array,
 *          gone: Array, byKey: Map<string, 'new'|'updated'|'same'>}>}
 *   `add` and `update` are rows for ADD_TT_ENTRY / EDIT_TT_ENTRY and the
 *   `upsert_timetable` outbox kind. An added row carries `deletedAt: null`, so
 *   a lesson deleted earlier comes back on the server too (#433). An updated
 *   row keeps the entry's id, colour, course and series (#432). `mine` are
 *   hand-made lessons already in the slot; `gone` are imported entries the
 *   file no longer has (nothing removes them unless the user says so).
 */
export async function planImport({ lessons, termId, userId = null, courses = [], existing = [], imported = new Set(), partial = false }) {
  const feedUrl = `timetable-import:${termId}`;
  const byName = new Map();
  const courseName = new Map();
  // Archived courses are last year's: a lesson links to a current one only.
  for (const c of courses) if (c?.name && !c.deletedAt) {
    courseName.set(c.id, c.name);
    if (!c.archivedAt) byName.set(lower(c.name), c.id);
  }

  const entries = [];
  for (const e of existing) {
    if (!e || e.deletedAt || e.termId !== termId) continue;
    const title = norm(e.title) || norm(courseName.get(e.subjectId));
    entries.push({ e, title: title.toLowerCase(), imported: isHashedId(e.id) || imported.has(e.id) });
  }
  const ids = [];
  for (const l of lessons) {
    ids.push({
      own: await idForEvent(l.key, { userId, feedUrl }),
      guest: userId ? await idForEvent(l.key, { feedUrl }) : null,
    });
  }

  // Match each lesson to at most one entry, the surest way first.
  const match = new Array(lessons.length).fill(null);
  const taken = new Set();
  const pass = (fits, { importedOnly = false } = {}) => {
    lessons.forEach((l, i) => {
      if (match[i]) return;
      const found = entries.filter((x) => !taken.has(x.e.id) && (!importedOnly || x.imported) && fits(l, x, i));
      if (!found.length) return;
      found.sort((a, b) => Math.abs(minutes(a.e.startsAt) - minutes(l.startsAt)) - Math.abs(minutes(b.e.startsAt) - minutes(l.startsAt)));
      match[i] = found[0];
      taken.add(found[0].e.id);
    });
  };
  const sameTitle = (l, x) => x.title === lower(l.title);
  const sameDay = (l, x) => x.e.weekday === l.weekday;
  const sameTimes = (l, x) => hm(x.e.startsAt) === l.startsAt && hm(x.e.endsAt) === l.endsAt;
  pass((l, x, i) => x.e.id === ids[i].own || x.e.id === ids[i].guest);
  for (const m of match) if (m) m.imported = true; // only an import makes that id
  pass((l, x) => sameDay(l, x) && sameTimes(l, x) && sameTitle(l, x) && (x.e.weekParity ?? 0) === (l.weekParity ?? 0));
  pass((l, x) => sameDay(l, x) && sameTimes(l, x) && sameTitle(l, x));
  pass((l, x) => sameDay(l, x) && sameTitle(l, x), { importedOnly: true });   // moved to another time
  pass((l, x) => sameTimes(l, x) && sameTitle(l, x), { importedOnly: true }); // moved to another day

  const plan = { add: [], update: [], unchanged: [], mine: [], gone: [], byKey: new Map() };
  // Every term's ids: a lesson the user moved elsewhere keeps its row.
  const used = new Set(existing.filter((e) => e && !e.deletedAt).map((e) => e.id));
  for (const [i, l] of lessons.entries()) {
    const fields = { title: l.title, weekday: l.weekday, startsAt: l.startsAt, endsAt: l.endsAt, room: l.room, weekParity: l.weekParity ?? null };
    const m = match[i];
    if (!m) {
      let { own } = ids[i];
      for (let n = 2; used.has(own); n++) own = await idForEvent(`${l.key}#${n}`, { userId, feedUrl });
      used.add(own);
      plan.add.push({ id: own, termId, seriesId: null, subjectId: byName.get(lower(l.title)) ?? null, ...fields, color: null, deletedAt: null });
      plan.byKey.set(l.key, 'new');
      continue;
    }
    const { e } = m;
    if (!m.imported) { plan.mine.push(e); plan.byKey.set(l.key, 'same'); continue; }
    const changed = lower(e.title) !== lower(l.title) || e.weekday !== l.weekday || !sameTimes(l, m)
      || norm(e.room) !== l.room || (e.weekParity ?? null) !== fields.weekParity;
    if (!changed) { plan.unchanged.push(e); plan.byKey.set(l.key, 'same'); continue; }
    plan.update.push({ id: e.id, termId, seriesId: e.seriesId ?? null, subjectId: e.subjectId ?? null, ...fields, color: e.color ?? null });
    plan.byKey.set(l.key, 'updated');
  }
  // A file cut at the lesson cap says nothing about what is no longer in it.
  if (!partial) plan.gone = entries.filter((x) => x.imported && !taken.has(x.e.id)).map((x) => x.e);
  return plan;
}

/** Why this text can't be a timetable, as a `tti.err.*` key, or null. A wrong
 *  link usually answers with an HTML login page and a 200 (StudyDesk#439). */
export function calendarProblem(text, maxLength = 2 * 1024 * 1024) {
  if (String(text ?? '').length > maxLength) return 'failed';
  return /BEGIN:VCALENDAR/i.test(text) ? null : 'notCalendar';
}
