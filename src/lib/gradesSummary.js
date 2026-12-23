// StudyDesk#377 (v1.24 polish) — the figures the Grades page leads with, and
// where each comes from (design pass 2, "Where each figure comes from"):
//  - the delta and sparkline compare against archived terms (GPA history's
//    own averages, lib/gpaOfficial.js gpaHistory), hidden when there is none;
//  - "better" follows the scale's direction, so a German 1–6 average going
//    down reads as better;
//  - "1 CR" shows only when the active courses' credits differ.

import { termsOn } from './timetable.js';
import { iso } from './bidi.js';

/** Archived terms with an average, oldest first: { label, value, at }. */
export function archivedTermAverages(history) {
  const out = [];
  for (const y of history || []) {
    for (const t of y.terms || []) {
      if (t.calc == null) continue;
      const at = (t.courses || []).reduce((m, c) => (c.archivedAt && c.archivedAt > m ? c.archivedAt : m), '');
      const label = [t.period, y.schoolYear].filter(Boolean).map(iso).join(' ');
      out.push({ label, value: t.calc, at });
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** Which way is better for the averages shown: 'up' or 'down'. With report
 *  grades on they are report grades, so it is theirs, not the points scale's
 *  (2.0.1; as in lib/gradeTrend.js). */
export function betterDirection(mode, scale, report) {
  if (report) return report.best < report.worst ? 'down' : 'up';
  return mode === 'custom' ? (scale.direction || 'up') : 'up';
}

/**
 * Current average against the newest archived term:
 * { delta (absolute), better: true | false | null (equal), term } or null.
 * `direction` is the scale's: 'up' (higher is better) or 'down'.
 */
export function deltaVsLastTerm(current, archived, direction = 'up') {
  const last = archived?.[archived.length - 1];
  if (current == null || !Number.isFinite(current) || !last) return null;
  const diff = current - last.value;
  const delta = Math.round(Math.abs(diff) * 100) / 100;
  if (delta === 0) return { delta: 0, better: null, term: last.label };
  return { delta, better: direction === 'down' ? diff < 0 : diff > 0, term: last.label };
}

/** Sparkline points for archived averages plus the current one, scaled so better is up. */
export function sparkPoints(values, direction = 'up', w = 72, h = 28, pad = 3) {
  const vals = values.filter((v) => Number.isFinite(v));
  if (vals.length < 2) return null;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || 1;
  return vals.map((v, i) => {
    const x = pad + (i * (w - 2 * pad)) / (vals.length - 1);
    const r = (v - lo) / span; // 0 at the lowest value
    const up = direction === 'down' ? 1 - r : r; // 1 = better
    return [Math.round(x * 10) / 10, Math.round((h - pad - up * (h - 2 * pad)) * 10) / 10];
  });
}

/** Whether the course rows show credits: only when they differ. */
export function creditsDiffer(courses) {
  const set = new Set((courses || []).map((c) => (c.credits != null ? Number(c.credits) : 1)));
  return set.size > 1;
}

/** The term the page is about: the most specific academic term covering today, or null. */
export function currentTerm(terms, todayIso) {
  return termsOn((terms || []).filter((t) => !t.deletedAt), todayIso)[0] || null;
}
