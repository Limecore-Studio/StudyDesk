// StudyDesk#352 — GPA history, and the official (report-card) GPA a user can
// enter for a past term or school year when the real report card differs from
// what StudyDesk calculates.
//
// Pure: the model, the arithmetic and the id. lib/gpaOfficialStore.js keeps
// the figures on the device and queues their sync; the screen is
// features/grades/PeriodHistory.jsx (in Settings and, from the Grades tab, as
// "GPA history").
//
// ── What a figure is attached to ────────────────────────────────────────────
// The archive groups past courses by their School year + Period tags
// (StudyDesk#351). A figure attaches to one of those groups (scope 'term',
// key (schoolYear, period), '' meaning none), or to a whole school year
// (scope 'year', key (schoolYear, '')). Labels, not term ids, because legacy
// archives have tags and no term, and a group is what the user sees.
//
// ── How a figure is used ───────────────────────────────────────────────────
// Only while the user is on the scale it was entered on (`gradeMode`): a
// report-card 9.40 entered on a Finnish 4–10 scale means nothing on the US
// 4.0 scale, so on another scale it is listed but not used.
//
// Wherever the term's (or the year's) GPA is shown, the official figure is
// shown instead, marked official, with the calculated one beside it.
//
// ── The cumulative GPA across past terms (the documented rule) ──────────────
//   cumulative = Σ w·v / Σ w over the past terms, where for each term
//     v = its official figure if it has one that counts (same scale, and the
//         user left "use in my cumulative GPA" on), else its calculated GPA;
//     w = the credits of its courses that have grades (0-credit courses count
//         for nothing; a term whose graded courses are all 0-credit counts
//         each as 1, as calculateGPA does).
//   A school year with an official figure that counts is ONE entry instead of
//   its terms: v = the year's figure, w = the sum of its terms' w. That makes
//   the year figure win over the term figures inside it, which is what a
//   year-end report card means.
// Weighting by credits makes this the same number calculateGPA would give
// over every past course when no figure is entered: a credit-weighted mean of
// term means, each weighted by its own credits, is the overall credit-weighted
// mean. Terms with no graded course have no weight and drop out.
// The live GPA on the Grades tab is the current (active) courses only and is
// not touched; Stats → GPA trend stays the calculated history of grades.

import { parseDecimal } from './numberText.js';
import { overallAverage, subjectEffectiveGrade } from './gpa.js';

const NAMESPACE = 'b1d6a2e4-5f3c-4a8e-9d27-6c0e1f4b7a93';

/** The stored key of a figure. */
export function officialKey(scope, schoolYear, period) {
  return `${scope}|${(schoolYear || '').trim()}|${scope === 'year' ? '' : (period || '').trim()}`;
}

/** The row id: the same on every device of one account, and different for
 *  every account (limecore#96's lesson: a shared label must not collide). */
export async function officialId(userId, scope, schoolYear, period) {
  const ns = NAMESPACE.replace(/-/g, '').match(/../g).map((h) => parseInt(h, 16));
  const name = new TextEncoder().encode(`${userId}|${officialKey(scope, schoolYear, period)}`);
  const buf = new Uint8Array(16 + name.length);
  buf.set(ns);
  buf.set(name, 16);
  const b = new Uint8Array(await crypto.subtle.digest('SHA-1', buf)).slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A figure as typed: a finite number with at most 2 decimals, or null. */
export function parseOfficial(text) {
  const n = parseDecimal(text); // any keyboard's digits, as in the other number fields
  if (!Number.isFinite(n) || Math.abs(n) > 99999.99) return null;
  return Math.round(n * 100) / 100;
}

export function fromRow(r) {
  return {
    scope: r.scope,
    schoolYear: r.school_year || '',
    period: r.period || '',
    value: r.official_gpa == null ? null : Number(r.official_gpa),
    gradeMode: r.grade_mode || 'ib',
    inCumulative: r.in_cumulative !== false,
    updatedAt: r.updated_at || null,
  };
}

/** Newest write per key wins, as on the server (set_updated_at). */
export function mergeOfficial(local, pulled) {
  const out = new Map((local || []).map((e) => [officialKey(e.scope, e.schoolYear, e.period), e]));
  for (const e of pulled || []) {
    const k = officialKey(e.scope, e.schoolYear, e.period);
    const cur = out.get(k);
    if (!cur || String(e.updatedAt || '') >= String(cur.updatedAt || '')) out.set(k, e);
  }
  return [...out.values()];
}

/** Local figures the server lacks or holds older (pushed after a pull). */
export function unsyncedOfficial(local, pulled) {
  const remote = new Map((pulled || []).map((e) => [officialKey(e.scope, e.schoolYear, e.period), e]));
  return (local || []).filter((e) => {
    const r = remote.get(officialKey(e.scope, e.schoolYear, e.period));
    return !r ? e.value != null : String(e.updatedAt || '') > String(r.updatedAt || '');
  });
}

/** The figure for a term or year that applies on `mode`, or null. */
export function officialFor(entries, scope, schoolYear, period, mode) {
  const k = officialKey(scope, schoolYear, period);
  const e = (entries || []).find((x) => officialKey(x.scope, x.schoolYear, x.period) === k);
  return e && e.value != null && e.gradeMode === mode ? e : null;
}

/** Any stored figure for the key, whatever its scale (for listing). */
export function storedOfficial(entries, scope, schoolYear, period) {
  const k = officialKey(scope, schoolYear, period);
  return (entries || []).find((x) => officialKey(x.scope, x.schoolYear, x.period) === k && x.value != null) || null;
}

function gpaCredits(credits) {
  if (credits == null || credits === '') return 1;
  const n = Number(credits);
  return Number.isFinite(n) && n >= 0 ? n : 1;
}

/** The term's weight: credits of its courses that have a grade that counts
 *  (not only weight 0, or a kind weighted 0: those add nothing to the average). */
export function termWeight(courses, grades) {
  const graded = (courses || []).filter((c) => subjectEffectiveGrade(
    (grades || []).filter((g) => g.subjectId === c.id && !g.deletedAt), c.kindWeights, c.termWeights) != null);
  const w = graded.reduce((s, c) => s + gpaCredits(c.credits), 0);
  return w > 0 ? w : graded.length;
}

/**
 * The past terms and years as GPA history shows them, newest year first:
 * `[{ schoolYear, calc, weight, official, terms: [{ period, courses, calc,
 * weight, official }] }]`. `calc` is null for a term with no grades.
 * `official` is the entry that applies on `mode`, or null.
 */
export function gpaHistory(courses, grades, mode, scale, entries) {
  const archived = Object.values(courses || {}).filter((c) => c && !c.deletedAt && c.archivedAt);
  const years = new Map();
  for (const c of archived) {
    const y = c.schoolYear || '';
    const p = c.semester || '';
    if (!years.has(y)) years.set(y, new Map());
    const terms = years.get(y);
    if (!terms.has(p)) terms.set(p, []);
    terms.get(p).push(c);
  }
  const avg = (list) => {
    const weight = termWeight(list, grades);
    return { weight, calc: weight > 0 ? overallAverage(list, grades, mode, scale).value : null };
  };
  return [...years.entries()]
    .sort(([a], [b]) => (!a !== !b ? (a ? -1 : 1) : b.localeCompare(a)))
    .map(([schoolYear, terms]) => ({
      schoolYear,
      ...avg([...terms.values()].flat()),
      official: schoolYear ? officialFor(entries, 'year', schoolYear, '', mode) : null,
      terms: [...terms.entries()]
        .sort(([a], [b]) => (!a !== !b ? (a ? -1 : 1) : a.localeCompare(b)))
        .map(([period, list]) => ({
          period,
          courses: list,
          ...avg(list),
          official: officialFor(entries, 'term', schoolYear, period, mode),
        })),
    }));
}

/**
 * The cumulative GPA across past terms, by the rule in the header.
 * `{ value, calculated, usesOfficial }`, value null when nothing is graded.
 */
export function cumulativeGpa(history) {
  let sw = 0, sv = 0, cw = 0, cv = 0, usesOfficial = false;
  for (const y of history || []) {
    for (const t of y.terms) {
      if (t.calc == null || !t.weight) continue;
      cw += t.weight;
      cv += t.weight * t.calc;
    }
    if (y.official?.inCumulative && y.weight) {
      sw += y.weight;
      sv += y.weight * y.official.value;
      usesOfficial = true;
      continue;
    }
    for (const t of y.terms) {
      if (!t.weight) continue;
      const own = t.official?.inCumulative ? t.official.value : t.calc;
      if (own == null) continue;
      if (t.official?.inCumulative) usesOfficial = true;
      sw += t.weight;
      sv += t.weight * own;
    }
  }
  const r = (n) => Math.round(n * 100) / 100;
  return { value: sw ? r(sv / sw) : null, calculated: cw ? r(cv / cw) : null, usesOfficial };
}
