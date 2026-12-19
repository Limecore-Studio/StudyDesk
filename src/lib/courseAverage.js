// The course-average rules, in one pure module (StudyDesk#412, #261).
//
// ── THIS FILE IS THE SPEC. NCC ports it as is. ───────────────────────────
// No React, no storage, no registry, no imports. Everything a course average
// depends on is in the arguments, so a port is a copy and the tests in
// courseAverage.test.js are the conformance suite.
//
// INPUT
//   grades        [{ grade | value, weight, kind, deletedAt }]
//                 `grade` (StudyDesk's name) and `value` are the same thing.
//   kindWeights   null, or { kindId: weight } for the course (`kind_weights`
//                 in the database). Only the ratios matter (60/30/10 equals
//                 6/3/1).
//
// RULES
//  1. A grade is USABLE when it is not deleted (`deletedAt` empty) and its
//     value is a finite number.
//  2. A grade's WEIGHT is its `weight`, with these cases:
//       - missing, null, '' or not a number  -> 1   (a grade nobody weighted
//         counts normally; this is what the app has always done)
//       - negative                           -> 0
//       - 0                                  -> 0   DOES NOT COUNT
//     A grade with weight 0 is left out of every average and every share:
//     the word test that "doesn't count". A weight of 0.1 (10% in percent
//     entry) counts at 10 / (the sum of the course's weights).
//  3. PLAIN AVERAGE (no kind weights): sum(value x weight) / sum(weight) over
//     the usable grades with weight > 0. Nothing is rounded here. When no
//     grade counts, the average is null (there is no fallback to "everything
//     equal": a course whose grades all have weight 0 has no average).
//  4. KIND WEIGHTS (the course has `kindWeights` with a weight above 0):
//       a. only usable grades with weight > 0 take part;
//       b. group them by kind; a grade counts only if its kind has a weight
//          above 0 in `kindWeights` (no kind, or an unlisted kind, is "left
//          out": reported as `noKind`, not averaged);
//       c. each kind's mean is the plain average (rule 3) of its grades;
//       d. the course average is sum(kindMean x kindWeight) / sum(kindWeight)
//          over the kinds that HAVE counted grades. A kind with no grades
//          yet shares its weight out; it does not pull the course to zero;
//       e. if NO grade has a counted kind, the course falls back to the plain
//          average, so a course does not go blank because weights were set
//          before grades were tagged.
//  5. A kind id is lowercase `[a-z][a-z0-9_-]{0,23}`; kind weights are
//     non-negative numbers, at most 1000, at most 24 entries; at least one
//     must be above 0 or the course has no kind weights.
//
// OUTPUT of courseAverage(): a number, or null when nothing counts.

/** The shared vocabulary. A school system picks a subset and an order
 *  (definition `kinds.ids`); the labels are translated (sys.kind.<id>). */
export const KIND_IDS = ['exam', 'test', 'quiz', 'oral', 'homework', 'project', 'other'];

const ID = /^[a-z][a-z0-9_-]{0,23}$/;
const MAX_WEIGHT = 1000;

const finite = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : null;
};

const valueOf = (g) => finite(g?.grade ?? g?.value);

/** Rule 2: the weight a grade counts with. */
export function gradeWeight(g) {
  const w = finite(g?.weight);
  if (w === null) return 1;
  return w > 0 ? w : 0;
}

/** Rule 1 and 2: the grades that take part in an average, as
 *  { grade, value, weight, kind } with weight > 0. */
export function countedGrades(grades) {
  const out = [];
  for (const g of grades || []) {
    if (!g || g.deletedAt) continue;
    const value = valueOf(g);
    if (value === null) continue;
    const weight = gradeWeight(g);
    if (weight > 0) out.push({ grade: g, value, weight, kind: cleanKind(g.kind) });
  }
  return out;
}

/** A stored kind id, or null. */
export function cleanKind(raw) {
  return typeof raw === 'string' && ID.test(raw) ? raw : null;
}

/**
 * Stored or typed kind weights as { kind: weight }, or null when there are
 * none worth keeping (rule 5). Bad entries are dropped one by one.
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

// Rule 3 on [value, weight] pairs with weight > 0.
function mean(pairs) {
  if (!pairs.length) return null;
  const totalW = pairs.reduce((s, [, w]) => s + w, 0);
  return pairs.reduce((s, [v, w]) => s + v * w, 0) / totalW;
}

/** Rule 3: the plain weighted average, or null when nothing counts. */
export function plainAverage(grades) {
  return mean(countedGrades(grades).map((c) => [c.value, c.weight]));
}

/**
 * Rule 4: the kind-weighted breakdown.
 * @returns {{ value:number|null, used:boolean, noKind:number, zeroWeight:number,
 *             byKind:Array<{kind,mean,weight,share,count}> }}
 *   `used` is false when the course has no kind weights or no grade has a
 *   counted kind (then `value` is null and the caller uses the plain average).
 *   `noKind` counts grades left out for having no counted kind;
 *   `zeroWeight` counts usable grades left out for having weight 0.
 */
export function gradeByKind(grades, kindWeights) {
  const live = (grades || []).filter((g) => g && !g.deletedAt && valueOf(g) !== null);
  const zeroWeight = live.filter((g) => gradeWeight(g) === 0).length;
  const weights = cleanKindWeights(kindWeights);
  if (!weights) return { value: null, used: false, noKind: 0, zeroWeight, byKind: [] };

  const groups = new Map();
  let noKind = 0;
  for (const c of countedGrades(grades)) {
    if (c.kind && (weights[c.kind] ?? 0) > 0) {
      if (!groups.has(c.kind)) groups.set(c.kind, []);
      groups.get(c.kind).push([c.value, c.weight]);
    } else {
      noKind++;
    }
  }
  if (!groups.size) return { value: null, used: false, noKind, zeroWeight, byKind: [] };

  const rows = [...groups].map(([kind, pairs]) => ({ kind, mean: mean(pairs), weight: weights[kind], count: pairs.length }));
  const total = rows.reduce((s, r) => s + r.weight, 0);
  const byKind = rows.map((r) => ({ ...r, share: r.weight / total }));
  const value = byKind.reduce((s, r) => s + r.mean * r.weight, 0) / total;
  // `uncounted` is the old name of `noKind`; kept so callers need not change.
  return { value, used: true, noKind, uncounted: noKind, zeroWeight, byKind };
}

/** THE COURSE AVERAGE (rules 1-5): a number, or null when nothing counts. */
export function courseAverage(grades, kindWeights = null) {
  if (kindWeights) {
    const k = gradeByKind(grades, kindWeights);
    if (k.used) return k.value;
  }
  return plainAverage(grades);
}

/** Pairs [value, weight] for a report-card method that works on the grades
 *  that count: one pair per kind when kind weights are in use (the kind's mean
 *  at the kind's weight), else one per counted grade. Null when nothing counts. */
export function averagePairs(grades, kindWeights = null, valueMap = (v) => v) {
  if (kindWeights) {
    const k = gradeByKind(grades, kindWeights);
    if (k.used) return k.byKind.map((r) => [valueMap(r.mean), r.weight]);
  }
  const counted = countedGrades(grades);
  return counted.length ? counted.map((c) => [valueMap(c.value), c.weight]) : null;
}

/** Pairs for kind weights only (null when they are off or unusable); the
 *  report-card rule converts these itself. */
export function kindPairs(grades, kindWeights, valueMap = (v) => v) {
  const weights = cleanKindWeights(kindWeights);
  if (!weights) return null;
  const k = gradeByKind(grades, weights);
  return k.used ? k.byKind.map((r) => [valueMap(r.mean), r.weight]) : null;
}

/**
 * What each grade really counts for, as {id, weight} for the share-of-course
 * readout: its share of the course average (0-1, they add up to 1). A grade
 * that does not count (weight 0, or no counted kind under kind weights) has
 * weight 0.
 */
export function effectiveWeights(grades, kindWeights = null) {
  const live = (grades || []).filter((g) => g && !g.deletedAt);
  const k = kindWeights ? gradeByKind(live, kindWeights) : null;
  if (k?.used) {
    const share = new Map(k.byKind.map((r) => [r.kind, r.share]));
    const sums = new Map();
    for (const c of countedGrades(live)) if (share.has(c.kind)) sums.set(c.kind, (sums.get(c.kind) ?? 0) + c.weight);
    return live.map((g) => {
      const kind = cleanKind(g.kind);
      const w = gradeWeight(g);
      if (valueOf(g) === null || w === 0 || !share.has(kind)) return { id: g.id, weight: 0 };
      return { id: g.id, weight: (share.get(kind) * w) / sums.get(kind) };
    });
  }
  const counted = countedGrades(live);
  const total = counted.reduce((s, c) => s + c.weight, 0);
  return live.map((g) => {
    const c = counted.find((x) => x.grade === g);
    return { id: g.id, weight: c && total > 0 ? c.weight / total : 0 };
  });
}
