// The exam planner (#154): study blocks for chosen exams, fitted around lessons,
// commitments and blocks already planned.
//
// Pure and deterministic: `now` comes in, nothing is saved, and the same input
// gives the same plan. The result is a PROPOSAL. Accepting it writes ordinary
// `planned_sessions` rows (acceptSteps), never `study_sessions`.
//
// How it works. Every study block has the same length, so each day has a fixed
// number of slots: the free time cut into blocks, capped by the daily maximum.
//   1. How many blocks each exam gets. The exam with the smallest share of what
//      it needs gets the next one, for as long as every block can still go
//      before its own exam (`feasible`). When time is short, exams close
//      together therefore share it instead of the first one taking it all.
//   2. Which day each block goes on: the last ones just before the exam (they
//      become review), the rest on the emptiest day furthest from this exam's
//      other blocks, inside the exam's usual study window where possible.
//   3. What each block is for: topics in the user's order, then review.
//
// What did not fit comes back as `issues`: codes and numbers, which the screen
// turns into sentences (xp.issue.* in i18n/examPlannerStrings.json).

import { addDays, toLocalISO } from './dates.js';
import { examLevel } from './examDifficulty.js';
import { studyStartDate } from './deadlines.js';
import { lessonsOn, localTimestamp, dayAndMinuteOf } from './timetable.js';
import { commitmentsOn } from './commitments.js';
import { breakOn } from './breaks.js';
import { timeToMinutes } from './timeOfDay.js';
import { earlierPlan } from './plannedForExam.js';
import { isWork } from './sessionActivity.js';

export { earlierPlan };

// Study time per topic, and for review, by difficulty level (1–5). A starting
// point the user can change per exam, not a claim about how long a topic takes.
export const TOPIC_MIN = [0, 45, 60, 90, 120, 150];
export const REVIEW_MIN = [0, 45, 60, 90, 120, 180];
/** An exam with no topics listed is planned as if it had this many. */
export const TOPICS_IF_NONE = 4;
/** How far before the usual study start a plan may begin when time is short. */
export const EARLY_DAYS = 28;
/** Another exam's length is not stored; its time is kept free for this long. */
export const EXAM_LENGTH_MIN = 120;
/** Rest after a lesson, a commitment or a study block. */
export const GAP_MIN = 15;
/** Blocks start on the quarter hour. */
export const STEP_MIN = 15;

export const BLOCK_CHOICES = [25, 45, 60, 90];
export const DAILY_MIN = 30;
export const DAILY_MAX = 480;

const DAY = 24 * 60;

/** What the screen starts from. Without a timetable the app cannot see the
 *  school day, so study starts in the afternoon. */
export function defaultPrefs(state) {
  const hasLessons = (state?.timetableEntries || []).some((e) => e && !e.deletedAt);
  const from = hasLessons ? 9 * 60 : 16 * 60;
  const until = state?.studyUntil ?? 21 * 60;
  return { dailyMax: 120, blockMin: 45, from, to: until - from >= 60 ? until : 21 * 60, freeDays: [] };
}

/** Stored preferences, with anything unusable replaced by the default. */
export function cleanPrefs(raw, defaults) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const num = (v, lo, hi, d) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d);
  const from = num(p.from, 0, DAY - 1, defaults.from);
  const to = num(p.to, 1, DAY, defaults.to);
  return {
    dailyMax: num(p.dailyMax, DAILY_MIN, DAILY_MAX, defaults.dailyMax),
    blockMin: BLOCK_CHOICES.includes(p.blockMin) ? p.blockMin : defaults.blockMin,
    ...(to > from ? { from, to } : { from: defaults.from, to: defaults.to }),
    freeDays: Array.isArray(p.freeDays) ? [...new Set(p.freeDays)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort() : defaults.freeDays,
  };
}

const wholeBlocks = (minutes, blockMin) => Math.max(1, Math.round(minutes / blockMin));
export const defaultBlocksPerTopic = (exam, blockMin) => wholeBlocks(TOPIC_MIN[examLevel(exam)], blockMin);

/** Exams that can be planned for: open, dated, not over. Earliest first. */
export function plannableExams(exams, today) {
  return (exams || [])
    .filter((e) => e && !e.done && !e.deletedAt && e.dueDate && e.dueDate >= today)
    .sort(byDue);
}

function byDue(a, b) {
  return a.dueDate.localeCompare(b.dueDate) || examLevel(b) - examLevel(a) || String(a.id).localeCompare(String(b.id));
}

/** What has been studied from the exam's planned blocks: { count, minutes }.
 *  The logged session's own length counts, as it does everywhere else. */
export function loggedFor({ plannedSessions, studySessions }, examId) {
  const sessions = new Map((studySessions || []).map((s) => [s.id, s]));
  const out = { count: 0, minutes: 0 };
  for (const p of plannedSessions || []) {
    if (!p || p.seriesId !== examId || p.deletedAt || !p.fulfilledBy) continue;
    const s = sessions.get(p.fulfilledBy);
    if (s && (s.deletedAt || isWork(s))) continue;
    out.count += 1;
    out.minutes += Number(s?.durationMinutes ?? p.durationMinutes) || 0;
  }
  return out;
}

// ── Busy time ──────────────────────────────────────────────────────────────

/** Existing blocks by day, as wall-clock minutes. One that runs past midnight
 *  is on both days. A dropped block takes no time. */
function plannedByDay(plannedSessions, skip) {
  const out = new Map();
  const add = (iso, x) => out.set(iso, [...(out.get(iso) || []), x]);
  for (const p of plannedSessions || []) {
    if (!p || p.deletedAt || p.dismissedAt || skip.has(p.id) || !p.startsAt) continue;
    const at = dayAndMinuteOf(p.startsAt);
    const minutes = Number(p.durationMinutes) || 0;
    if (!at || minutes <= 0) continue;
    const base = { kind: 'planned', id: p.id, title: p.title || '', courseId: p.subjectId || null };
    const end = at.minutes + minutes;
    add(at.iso, { ...base, from: at.minutes, to: Math.min(DAY, end), counts: minutes });
    if (end > DAY) add(addDays(at.iso, 1), { ...base, from: 0, to: Math.min(DAY, end - DAY), counts: 0 });
  }
  return out;
}

/**
 * `(iso) => busy[]`: everything with a time on that day, as
 * `{ kind, title, from, to }` in minutes past midnight, earliest first.
 * `skipPlanned` are block ids to ignore (an earlier plan being replaced).
 */
export function busyDays(state, { weekStart = 1, breaks = [], skipPlanned = [] } = {}) {
  const planned = plannedByDay(state.plannedSessions, new Set(skipPlanned));
  const cache = new Map();
  return (iso) => {
    if (cache.has(iso)) return cache.get(iso);
    const list = [
      ...(breakOn(breaks, iso) ? [] : lessonsOn(state, iso, weekStart))
        .map((l) => ({ kind: 'lesson', id: l.id, title: l.title || '', from: l.startMin, to: l.endMin })),
      ...commitmentsOn(state, iso)
        .map((c) => ({ kind: 'commitment', id: c.id, title: c.title || '', from: c.startMin, to: c.endMin })),
      ...(planned.get(iso) || []),
      ...(state.exams || []).filter((e) => e && !e.done && !e.deletedAt && e.dueDate === iso)
        .map((e) => ({ e, from: timeToMinutes(e.examTime) })).filter((x) => x.from !== null)
        .map(({ e, from }) => ({ kind: 'exam', id: e.id, title: e.title || '', from, to: Math.min(DAY, from + EXAM_LENGTH_MIN) })),
    ].sort((a, b) => a.from - b.from || a.to - b.to);
    cache.set(iso, list);
    return list;
  };
}

// ── Slots ──────────────────────────────────────────────────────────────────

const snapUp = (m) => Math.ceil(m / STEP_MIN) * STEP_MIN;

/** Do these wall-clock times exist, once, on this day? When the clocks change,
 *  an hour is missing or happens twice, and a block across it would move or
 *  change length. */
export function timesExist(iso, from, minutes) {
  const start = localTimestamp(iso, from);
  const at = dayAndMinuteOf(start);
  const end = new Date(start.getTime() + minutes * 60000);
  const endWall = end.getHours() * 60 + end.getMinutes();
  return at.iso === iso && at.minutes === from && endWall === (from + minutes) % DAY;
}

/** Every block start that fits on a day, earliest first, ignoring the daily maximum. */
function startsOn(iso, busy, prefs, notBefore) {
  const { blockMin, to } = prefs;
  const out = [];
  let at = snapUp(Math.max(prefs.from, notBefore));
  while (at + blockMin <= to) {
    const from = at, end = at + blockMin;
    // Rest after everything, and before a block already planned.
    const hit = busy.find((b) => from < b.to + GAP_MIN && end + (b.kind === 'planned' ? GAP_MIN : 0) > b.from);
    if (hit) at = Math.max(at + STEP_MIN, snapUp(hit.to + GAP_MIN));
    else if (!timesExist(iso, from, blockMin)) at += STEP_MIN;
    else { out.push(at); at = snapUp(end + GAP_MIN); }
  }
  return out;
}

function buildDays({ from, until, now, prefs, busyOn }) {
  const today = toLocalISO(now);
  const free = new Set(prefs.freeDays || []);
  const days = [];
  for (let iso = from; iso < until; iso = addDays(iso, 1)) {
    const busy = busyOn(iso);
    const isFree = free.has(localTimestamp(iso, 12 * 60).getDay());
    // Today starts a quarter of an hour from now: there is a plan to read first.
    const notBefore = iso === today ? now.getHours() * 60 + now.getMinutes() + STEP_MIN : 0;
    const all = isFree ? [] : startsOn(iso, busy, prefs, notBefore);
    const already = busy.reduce((n, b) => n + (b.counts || 0), 0);
    const cap = Math.max(0, Math.floor((prefs.dailyMax - already) / prefs.blockMin));
    days.push({ iso, starts: all.slice(0, cap), room: all.length, already, used: 0 });
  }
  return days;
}

// ── Sharing the slots ──────────────────────────────────────────────────────

/** Can every exam still get `left` more blocks before its date? Filling each
 *  day with the exam that is due first is optimal for equal-length blocks, so
 *  a "no" here is certain. */
function feasible(days, jobs) {
  const left = jobs.map((j) => j.left);
  for (const d of days) {
    let slots = d.starts.length - d.used;
    for (let i = 0; i < jobs.length && slots > 0; i += 1) {
      if (!left[i] || d.iso < jobs[i].from || d.iso >= jobs[i].until) continue;
      const n = Math.min(slots, left[i]);
      left[i] -= n;
      slots -= n;
    }
  }
  return left.every((n) => n === 0);
}

/** Step 1: how many blocks each job gets (`got`). Jobs are in due order. */
function shareOut(days, jobs) {
  const got = jobs.map(() => 0);
  const full = jobs.map((j) => j.need === 0);
  while (full.includes(false)) {
    let pick = -1;
    for (let i = 0; i < jobs.length; i += 1) {
      if (!full[i] && (pick < 0 || got[i] / jobs[i].need < got[pick] / jobs[pick].need)) pick = i;
    }
    got[pick] += 1;
    if (!feasible(days, jobs.map((j, i) => ({ ...j, left: got[i] })))) { got[pick] -= 1; full[pick] = true; }
    else if (got[pick] === jobs[pick].need) full[pick] = true;
  }
  return got;
}

const dayNumber = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };

/** Step 2: put one block of `job` on the best day that leaves every other
 *  block a place. `better(a, b)` orders the days. */
function place(days, jobs, job, better) {
  const open = days.filter((d) => d.iso >= job.from && d.iso < job.until && d.used < d.starts.length).sort(better);
  job.left -= 1;
  for (const d of open) {
    d.used += 1;
    if (feasible(days, jobs)) { job.days.push(d.iso); return d; }
    d.used -= 1;
  }
  // Not reached: shareOut only hands out what is feasible.
  job.left += 1;
  return null;
}

/** Step 3: `topics` over `n` blocks, in order. More blocks than topics gives
 *  the first topics one more; fewer puts neighbouring topics together. */
export function topicsOverBlocks(topics, n) {
  const m = topics.length;
  if (!m || n <= 0) return Array.from({ length: Math.max(0, n) }, () => []);
  const out = Array.from({ length: n }, () => []);
  if (n >= m) {
    let k = 0;
    topics.forEach((topic, i) => {
      const times = Math.floor(n / m) + (i < n % m ? 1 : 0);
      for (let x = 0; x < times; x += 1) out[k++].push(topic);
    });
  } else topics.forEach((topic, i) => out[Math.floor((i * n) / m)].push(topic));
  return out;
}

// ── The plan ───────────────────────────────────────────────────────────────

/**
 * @param {object[]} exams   exams to plan for: app exams, each with `topics`
 *                           (the ones to study, in order) and optionally
 *                           `blocksPerTopic`
 * @param {object}  state    app state: lessons, terms, commitments, exams and
 *                           plannedSessions are read, nothing else
 * @param {object}  prefs    { dailyMax, blockMin, from, to } in minutes, and
 *                           freeDays (weekdays 0–6, Sunday = 0) without study
 * @param {Date}    now
 * @param {number}  weekStart   the user's first weekday: A/B weeks count from it
 * @param {object[]} breaks     holidays; no lessons on those days
 * @param {string[]} skipPlanned  ids of blocks the new plan replaces
 * @returns {{ blocks, issues }}
 *   blocks: { key, examId, courseId, iso, startMin, durationMinutes,
 *             kind: 'topics' | 'review' | 'study', topics: { id, title }[] }
 *   issues: { code, examId?, ... }, see the codes below
 */
export function planExams({ exams, state, prefs, now, weekStart = 1, breaks = [], skipPlanned = [] }) {
  const today = toLocalISO(now);
  const issues = [];
  const blockMin = prefs.blockMin;
  if (prefs.to - prefs.from < blockMin) return { blocks: [], issues: [{ code: 'window' }] };
  if (prefs.dailyMax < blockMin) return { blocks: [], issues: [{ code: 'dailyMax' }] };

  const jobs = [];
  for (const exam of [...(exams || [])].filter(Boolean).sort((a, b) => (a.dueDate && b.dueDate ? byDue(a, b) : a.dueDate ? -1 : b.dueDate ? 1 : 0))) {
    if (!exam.dueDate) { issues.push({ code: 'noDate', examId: exam.id }); continue; }
    if (exam.dueDate < today) { issues.push({ code: 'past', examId: exam.id }); continue; }
    // The day you sit an exam is not a day you study for it, as in the calendar.
    if (exam.dueDate === today) { issues.push({ code: 'examToday', examId: exam.id }); continue; }
    const topics = exam.topics || [];
    const per = Math.max(1, Math.round(exam.blocksPerTopic) || defaultBlocksPerTopic(exam, blockMin));
    const study = per * (topics.length || TOPICS_IF_NONE);
    const review = wholeBlocks(REVIEW_MIN[examLevel(exam)], blockMin);
    const usual = studyStartDate(exam);
    // A start date the user picked holds. The one difficulty gives is a habit,
    // so a plan that needs more time may begin before it.
    const picked = Boolean(exam.studyStart) && usual === exam.studyStart;
    const from = picked ? usual : addDays(usual, -EARLY_DAYS);
    jobs.push({ exam, topics, review, study, usual: usual < today ? today : usual, from: from < today ? today : from, until: exam.dueDate, need: study + review, left: 0, days: [] });
  }
  if (!jobs.length) return { blocks: [], issues };

  const busyOn = busyDays(state, { weekStart, breaks, skipPlanned });
  const days = buildDays({
    from: jobs.map((j) => j.from).sort()[0],
    until: jobs[jobs.length - 1].until,
    now, prefs, busyOn,
  });
  const byIso = new Map(days.map((d) => [d.iso, d]));

  const got = shareOut(days, jobs);
  jobs.forEach((j, i) => {
    j.got = got[i];
    j.left = got[i];
    // Short on time: review shrinks with the rest, but a plan never ends
    // without one. A single block is a review of everything.
    j.reviews = j.got === 0 ? 0 : j.got === j.need ? j.review : j.got === 1 ? 1 : Math.max(1, Math.floor((j.review * j.got) / j.need));
  });

  const count = (job, iso) => job.days.reduce((n, d) => n + (d === iso), 0);
  for (const job of jobs) {
    for (let i = 0; i < job.reviews; i += 1) {
      place(days, jobs, job, (a, b) => count(job, a.iso) - count(job, b.iso) || b.iso.localeCompare(a.iso));
    }
  }
  for (const job of jobs) {
    while (job.left > 0) {
      const at = job.days.map(dayNumber);
      const usual = dayNumber(job.usual);
      const score = new Map(days.map((d) => {
        const n = dayNumber(d.iso);
        return [d.iso, {
          early: Math.max(0, usual - n),
          load: d.already + d.used * blockMin,
          near: at.length ? Math.min(...at.map((x) => Math.abs(x - n))) : 0,
        }];
      }));
      const done = place(days, jobs, job, (a, b) => {
        const x = score.get(a.iso), y = score.get(b.iso);
        return x.early - y.early || x.load - y.load || y.near - x.near || a.iso.localeCompare(b.iso);
      });
      if (!done) break;
    }
  }

  // Hand each day's times out, the exam that is due first taking the earliest.
  const next = new Map();
  const blocks = [];
  for (const job of jobs) {
    const slots = [...job.days].sort().map((iso) => {
      const i = next.get(iso) || 0;
      next.set(iso, i + 1);
      return { iso, startMin: byIso.get(iso).starts[i] };
    });
    const studyBlocks = slots.length - job.reviews;
    const parts = topicsOverBlocks(job.topics, studyBlocks);
    slots.forEach((s, i) => {
      const isReview = i >= studyBlocks;
      blocks.push({
        key: `${job.exam.id}#${i}`,
        examId: job.exam.id,
        courseId: job.exam.courseId || null,
        ...s,
        durationMinutes: blockMin,
        kind: isReview ? 'review' : job.topics.length ? 'topics' : 'study',
        topics: (isReview ? [] : parts[i]).map(({ id, title }) => ({ id, title })),
      });
    });

    const examId = job.exam.id;
    if (job.got < job.need) {
      const range = days.filter((d) => d.iso >= job.from && d.iso < job.until);
      issues.push({
        code: job.got === 0 ? 'none' : 'short',
        examId,
        planned: job.got * blockMin,
        needed: job.need * blockMin,
        // Which limit it ran into: the daily maximum, or the hours themselves.
        reason: range.some((d) => d.room > d.starts.length) ? 'dailyMax' : 'busy',
      });
    }
    if (job.got === 1 && job.need > 1) issues.push({ code: 'reviewOnly', examId });
    else if (studyBlocks > 0 && studyBlocks < job.topics.length) issues.push({ code: 'shared', examId, topics: job.topics.length, blocks: studyBlocks });
    if (slots.length && slots[0].iso < job.usual) issues.push({ code: 'early', examId, from: slots[0].iso, usual: job.usual });
  }
  blocks.sort((a, b) => a.iso.localeCompare(b.iso) || a.startMin - b.startMin);
  return { blocks, issues };
}

/**
 * planExams, replacing the blocks an earlier plan left for these exams.
 * Only an exam that gets at least one new block gives up its old ones: they
 * keep their time otherwise, and the rest is planned around them.
 * `replacing` are the ids of the exams whose earlier blocks make way.
 */
export function planReplacing({ exams, state, now, ...rest }) {
  let replacing = exams.map((e) => e.id);
  for (;;) {
    const skipPlanned = replacing.flatMap((id) => earlierPlan(state.plannedSessions, id, now).map((p) => p.id));
    const plan = planExams({ ...rest, exams, state, now, skipPlanned });
    const got = replacing.filter((id) => plan.blocks.some((b) => b.examId === id));
    if (got.length === replacing.length) return { ...plan, replacing };
    replacing = got;
  }
}

// ── Changing and accepting ─────────────────────────────────────────────────

/**
 * What is wrong with a block the user moved, or null:
 *   { code: 'past' }                it has already started; cannot be saved
 *   { code: 'overlap', with }       `with` is a busy item or another block
 *   { code: 'afterExam' }           on the exam day or later
 * The last two are the user's call.
 */
export function blockProblem(block, { blocks, exam, busyOn, now }) {
  const start = localTimestamp(block.iso, block.startMin);
  if (start.getTime() <= now.getTime()) return { code: 'past' };
  const end = block.startMin + block.durationMinutes;
  const hits = (x) => x.from < end && x.to > block.startMin;
  const other = blocks.map((b) => ({ ...b, from: b.startMin, to: b.startMin + b.durationMinutes }))
    .find((b) => b.key !== block.key && b.iso === block.iso && hits(b));
  // A block can run past midnight into the next day's first hours.
  const busy = busyOn(block.iso).find(hits)
    || (end > DAY ? busyOn(addDays(block.iso, 1)).find((x) => x.from < end - DAY) : null);
  if (busy || other) return { code: 'overlap', with: busy || other };
  if (exam?.dueDate && block.iso >= exam.dueDate) return { code: 'afterExam' };
  return null;
}

/**
 * Accepting a plan, as data: reducer actions in dispatch order and outbox
 * operations in enqueue order (queued only while signed in), like planRun.js.
 *
 * Each block is an ordinary planned block. `series_id` carries the exam's id:
 * it is a label with no foreign key, it syncs, and every shipped version treats
 * such blocks as one repeating plan, so "Stop repeating" there clears the rest.
 *
 * @param {object[]} blocks    with `title` and `notes` filled in
 * @param {string[]} replace   ids of the earlier plan's blocks to remove
 * @param {{examId, title}[]} newTopics  typed in the planner; saved on the exam
 */
export function acceptSteps({ blocks, replace = [], newTopics = [], newId }) {
  const rows = blocks.map((b) => ({
    id: newId(),
    subjectId: b.courseId || null,
    startsAt: localTimestamp(b.iso, b.startMin).toISOString(),
    durationMinutes: b.durationMinutes,
    title: b.title || '',
    notes: b.notes || '',
    seriesId: b.examId,
  }));
  return {
    ids: rows.map((r) => r.id),
    actions: [
      // Exams have their own pusher, so a new topic needs no operation here.
      ...newTopics.map((x) => ({ type: 'ADD_EXAM_TOPIC', examId: x.examId, title: x.title })),
      ...(replace.length ? [{ type: 'DELETE_PLANNED_MANY', ids: replace }] : []),
      ...rows.map((r) => ({ type: 'ADD_PLANNED', ...r })),
    ],
    outbox: [
      ...replace.map((id) => ['delete_planned', { id }]),
      ...rows.map((r) => ['upsert_planned', { ...r, seriesId: r.seriesId, fulfilledBy: null, dismissedAt: null }]),
    ],
  };
}
