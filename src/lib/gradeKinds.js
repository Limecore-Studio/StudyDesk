// Kinds of grades with weights (StudyDesk#412, absorbs #261's categories).
//
// A grade can carry a KIND (exam, test, oral, homework, …). A course can carry
// KIND WEIGHTS: how much each kind counts towards the course grade, e.g.
// exam 60 / test 30 / oral 10 ("30% + 60% + 10%", feedback on #261).
//
// The course grade, when a course has kind weights:
//
//   1. group the course's grades by kind;
//   2. each kind's mean is the usual weighted mean of its grades (the grade
//      rows' own `weight` still says how much one test counts within "test");
//   3. the course grade is the mean of those kind means, weighted by the kind
//      weights, over the kinds that HAVE grades. A kind with no grades yet
//      does not drag the course to zero; its weight is shared out among the
//      kinds that have, which is how a school reads a half-finished term.
//
// Without kind weights nothing changes: the course grade is the plain weighted
// mean it always was, so no existing average moves until someone sets weights.
//
// A grade with no kind, or with a kind the course gives no weight, is NOT
// counted while kind weights are on, and the UI says how many are left out
// (`uncounted`). If NO grade has a counted kind, the plain mean is used, so a
// course does not go blank because weights were set before grades were tagged.
//
// Pure: no React, no storage, no registry (it runs at startup).

/** The shared vocabulary. A school system picks a subset and an order
 *  (definition `kinds.ids`); the labels are translated (sys.kind.<id>). */
export const KIND_IDS = ['exam', 'test', 'quiz', 'oral', 'homework', 'project', 'other'];

const ID = /^[a-z][a-z0-9_-]{0,23}$/;
const MAX_WEIGHT = 1000;

const finite = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : null;
};

/** A stored kind id, or null. */
export function cleanKind(raw) {
  return typeof raw === 'string' && ID.test(raw) ? raw : null;
}

/**
 * Stored or typed kind weights as { kind: weight }, or null when there are
 * none worth keeping. Bad entries are dropped one by one; a weight is a
 * non-negative number (percent or any proportion, only the ratios matter).
 * At least one must be positive, or the whole thing is "no weights".
 */
export function cleanKindWeights(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  let positive = false;
  for (const [k, v] of Object.entries(raw).slice(0, 24)) {
    const w = finite(v);
    if (!ID.test(k) || w === null || w < 0) continue;
    out[k] = Math.min(MAX_WEIGHT, Math.round(w * 100) / 100);
    if (out[k] > 0) positive = true;
  }
  return positive ? out : null;
}

function mean(pairs) {
  if (!pairs.length) return null;
  const totalW = pairs.reduce((s, [, w]) => s + w, 0);
  if (totalW === 0) return pairs.reduce((s, [v]) => s + v, 0) / pairs.length;
  return pairs.reduce((s, [v, w]) => s + v * w, 0) / totalW;
}

/**
 * The course grade by kind weights.
 *
 * @param {Array<{grade:number, weight:number, kind?:string|null, deletedAt?:string|null}>} grades
 * @param {object|null} kindWeights  raw (cleaned here)
 * @returns {{ value:number|null, used:boolean, uncounted:number, byKind:Array<{kind,mean,weight,share,count}> }}
 *   `used` is false when kind weights are off or no grade has a counted kind
 *   (then `value` is null: the caller falls back to the plain mean).
 */
export function gradeByKind(grades, kindWeights) {
  const weights = cleanKindWeights(kindWeights);
  const live = (grades || []).filter((g) => !g.deletedAt && finite(g.grade) !== null);
  if (!weights) return { value: null, used: false, uncounted: 0, byKind: [] };

  const groups = new Map();
  let uncounted = 0;
  for (const g of live) {
    const k = cleanKind(g.kind);
    if (k && (weights[k] ?? 0) > 0) {
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push([finite(g.grade), finite(g.weight) ?? 0]);
    } else {
      uncounted++;
    }
  }
  if (!groups.size) return { value: null, used: false, uncounted, byKind: [] };

  const rows = [...groups].map(([kind, pairs]) => ({ kind, mean: mean(pairs), weight: weights[kind], count: pairs.length }));
  const total = rows.reduce((s, r) => s + r.weight, 0);
  const byKind = rows.map((r) => ({ ...r, share: r.weight / total }));
  const value = byKind.reduce((s, r) => s + r.mean * r.weight, 0) / total;
  return { value, used: true, uncounted, byKind };
}

/** Pairs [value, weight] for the report-card method (lib/reportGrade.js): one
 *  pair per kind, so "the subject's report grade" follows the kind weights
 *  too. Null when kind weights are off or unusable (use the rows instead). */
export function kindPairs(grades, kindWeights, valueOf = (v) => v) {
  const weights = cleanKindWeights(kindWeights);
  if (!weights) return null;
  const groups = new Map();
  for (const g of grades || []) {
    if (g.deletedAt || finite(g.grade) === null) continue;
    const k = cleanKind(g.kind);
    if (!k || (weights[k] ?? 0) <= 0) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push([finite(g.grade), finite(g.weight) ?? 0]);
  }
  if (!groups.size) return null;
  return [...groups].map(([k, pairs]) => [valueOf(mean(pairs)), weights[k]]);
}

/**
 * What each grade really counts for, as {id, weight} for the share-of-course
 * readout. Without usable kind weights that is the grade's own weight. With
 * them, a grade's weight is its kind's share, split over the kind's grades by
 * their own weights; a grade with no counted kind weighs 0 (it is left out).
 */
export function effectiveWeights(grades, kindWeights) {
  const live = (grades || []).filter((g) => !g.deletedAt);
  const r = gradeByKind(live, kindWeights);
  if (!r.used) return live.map((g) => ({ id: g.id, weight: finite(g.weight) ?? 0 }));
  const share = new Map(r.byKind.map((k) => [k.kind, k.share]));
  const sums = new Map();
  const counts = new Map();
  for (const g of live) {
    const k = cleanKind(g.kind);
    if (!share.has(k)) continue;
    sums.set(k, (sums.get(k) ?? 0) + (finite(g.weight) ?? 0));
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return live.map((g) => {
    const k = cleanKind(g.kind);
    if (!share.has(k)) return { id: g.id, weight: 0 };
    const own = finite(g.weight) ?? 0;
    return { id: g.id, weight: sums.get(k) > 0 ? (share.get(k) * own) / sums.get(k) : share.get(k) / counts.get(k) };
  });
}
