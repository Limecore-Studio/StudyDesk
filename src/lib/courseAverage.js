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
//  4. KIND WEIGHTS (the course has `kindWeights`, rule 5). A kind is LISTED
//     when `kindWeights` has an entry for it, whatever the number:
//       a. only usable grades with weight > 0 take part;
//       b. a grade whose kind is listed with weight 0 NEVER counts, in no step
//          below: "tests do not count" stays true when tests are all there is;
//       c. if any remaining grade has a kind listed above 0, only those grades
//          count: group them by kind, take each kind's plain average (rule 3),
//          and the course average is
//          sum(kindMean x kindWeight) / sum(kindWeight)
//          over the kinds that HAVE counted grades. A kind with no grades yet
//          shares its weight out; it does not pull the course to zero. Grades
//          with no kind, or a kind that is not listed, are left out;
//       d. if NO remaining grade has a kind listed above 0, the course average
//          is the plain average (rule 3) of the grades with no kind or a kind
//          that is not listed, so a course does not go blank because weights
//          were set before grades were tagged. With none of those either, the
//          average is null.
//  5. A kind id is lowercase `[a-z][a-z0-9_-]{0,23}`; kind weights are
//     non-negative numbers, at most 1000, at most 24 entries. Entries that are
//     negative or not a number are dropped; 0 is kept (rule 4b), also when
//     every entry is 0. A course with no valid entry has no kind weights.
//
//  6. TERM WEIGHTS (v2.1, #261). `termWeights` is null, or the course's terms
//     as [{ id, name, from, weight }], `from` being the day the term starts
//     (`term_weights` in the database). The dates are saved with the course, so
//     the average needs nothing but the course and its grades.
//     a. A grade belongs to the last listed term that had started on its date;
//        one dated before the first term, or not dated, belongs to the first.
//        No grade falls between two terms.
//     b. Each term is averaged on its own by rules 1-5 (kind weights included).
//     c. The course average is the weighted mean of the terms' averages. A term
//        in which nothing counts yet is left out and the others share its
//        weight. A term listed with weight 0 never counts.
//     d. No listed term with a weight above 0 means term weights are off.
//
// OUTPUT of courseAverage(): a number, or null when nothing counts.

/** The shared vocabulary. A school system picks a subset and an order
 *  (definition `kinds.ids`); the labels are translated (sys.kind.<id>). */
export const KIND_IDS = ['exam', 'test', 'quiz', 'oral', 'homework', 'project', 'other'];

const ID = /^[a-z][a-z0-9_-]{0,23}$/;
const MAX_WEIGHT = 1000;
const MAX_TERMS = 12;
const DAY = /^\d{4}-\d\d-\d\d$/;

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
  for (const [k, v] of Object.entries(raw).slice(0, 24)) {
    const w = finite(v);
    if (!ID.test(k) || w === null || w < 0) continue;
    out[k] = Math.min(MAX_WEIGHT, Math.round(w * 100) / 100);
  }
  return Object.keys(out).length ? out : null;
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

/** Rule 4b: the grades that may count at all under these weights, i.e. not of
 *  a kind listed with weight 0. */
function eligible(grades, weights) {
  if (!weights) return grades || [];
  return (grades || []).filter((g) => {
    const kind = cleanKind(g?.kind);
    return !(kind && Object.hasOwn(weights, kind) && weights[kind] === 0);
  });
}

/**
 * Rule 4: the kind-weighted breakdown.
 * @returns {{ value:number|null, used:boolean, noKind:number, leftOut:number,
 *             zeroWeight:number, byKind:Array<{kind,mean,weight,share,count}> }}
 *   `used` is false when the course has no kind weights or no grade has a
 *   kind listed above 0 (then `value` is null; rule 4d applies, use
 *   courseAverage()). `noKind` counts grades with weight > 0 whose kind has no
 *   weight above 0; `leftOut` counts those the course average really leaves
 *   out because of their kind (all of `noKind` when `used`, else only the
 *   kinds listed with 0); `zeroWeight` counts grades with weight 0.
 */
export function gradeByKind(grades, kindWeights) {
  const live = (grades || []).filter((g) => g && !g.deletedAt && valueOf(g) !== null);
  const zeroWeight = live.filter((g) => gradeWeight(g) === 0).length;
  const weights = cleanKindWeights(kindWeights);
  if (!weights) return { value: null, used: false, noKind: 0, leftOut: 0, zeroWeight, byKind: [] };

  const groups = new Map();
  let noKind = 0;
  const counted = countedGrades(grades);
  for (const c of counted) {
    if (c.kind && (weights[c.kind] ?? 0) > 0) {
      if (!groups.has(c.kind)) groups.set(c.kind, []);
      groups.get(c.kind).push([c.value, c.weight]);
    } else {
      noKind++;
    }
  }
  if (!groups.size) {
    const leftOut = counted.length - countedGrades(eligible(grades, weights)).length;
    return { value: null, used: false, noKind, leftOut, zeroWeight, byKind: [] };
  }

  const rows = [...groups].map(([kind, pairs]) => ({ kind, mean: mean(pairs), weight: weights[kind], count: pairs.length }));
  const total = rows.reduce((s, r) => s + r.weight, 0);
  const byKind = rows.map((r) => ({ ...r, share: r.weight / total }));
  const value = byKind.reduce((s, r) => s + r.mean * r.weight, 0) / total;
  return { value, used: true, noKind, leftOut: noKind, zeroWeight, byKind };
}

/** Stored or typed term weights, oldest term first, or null when they are off
 *  (rule 6d). Bad entries are dropped one by one. */
export function cleanTermWeights(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const r of raw.slice(0, MAX_TERMS)) {
    const w = finite(r?.weight);
    if (w === null || w < 0 || typeof r.from !== 'string' || !DAY.test(r.from)) continue;
    out.push({
      id: String(r.id ?? ''),
      name: String(r.name ?? '').slice(0, 60),
      from: r.from,
      weight: Math.min(MAX_WEIGHT, Math.round(w * 100) / 100),
    });
  }
  out.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  return out.some((t) => t.weight > 0) ? out : null;
}

/** Rule 6a: the grades of each term, as [{ ...term, grades }]. Without term
 *  weights, one entry holding every grade. */
export function gradesByTerm(grades, termWeights = null) {
  const terms = cleanTermWeights(termWeights);
  if (!terms) return [{ weight: 1, grades: grades || [] }];
  const out = terms.map((t) => ({ ...t, grades: [] }));
  for (const g of grades || []) {
    if (!g) continue;
    let i = out.length - 1;
    while (i > 0 && !(g.date && out[i].from <= String(g.date).slice(0, 10))) i--;
    out[i].grades.push(g);
  }
  return out;
}

/** Rules 6b and 6c: each term with its average and its share (0-1) of the
 *  course. `mean` is null, and `share` 0, for a term that does not count. */
export function termBreakdown(grades, kindWeights = null, termWeights = null) {
  const rows = gradesByTerm(grades, termWeights).map((t) => ({ ...t, mean: oneTerm(t.grades, kindWeights) }));
  const total = rows.reduce((s, r) => s + (r.mean === null ? 0 : r.weight), 0);
  return rows.map((r) => ({ ...r, share: r.mean === null || !total ? 0 : r.weight / total }));
}

/** THE COURSE AVERAGE (rules 1-6): a number, or null when nothing counts. */
export function courseAverage(grades, kindWeights = null, termWeights = null) {
  if (!cleanTermWeights(termWeights)) return oneTerm(grades, kindWeights);
  return mean(termBreakdown(grades, kindWeights, termWeights).filter((r) => r.share > 0).map((r) => [r.mean, r.weight]));
}

// Rules 1-5: the average of one term, or of a course without term weights.
function oneTerm(grades, kindWeights) {
  const weights = cleanKindWeights(kindWeights);
  if (weights) {
    const k = gradeByKind(grades, weights);
    if (k.used) return k.value;
  }
  return plainAverage(eligible(grades, weights));
}

/** Pairs [value, weight] for a report-card method that works on the grades
 *  that count: one pair per kind when kind weights are in use (the kind's mean
 *  at the kind's weight), else one per counted grade. Null when nothing counts. */
export function averagePairs(grades, kindWeights = null, valueMap = (v) => v) {
  const weights = cleanKindWeights(kindWeights);
  if (weights) {
    const k = gradeByKind(grades, weights);
    if (k.used) return k.byKind.map((r) => [valueMap(r.mean), r.weight]);
  }
  const counted = countedGrades(eligible(grades, weights));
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
 * that does not count has weight 0.
 */
export function effectiveWeights(grades, kindWeights = null, termWeights = null) {
  if (cleanTermWeights(termWeights)) {
    const weight = new Map();
    for (const t of termBreakdown(grades, kindWeights, termWeights)) {
      for (const w of effectiveWeights(t.grades, kindWeights)) weight.set(w.id, w.weight * t.share);
    }
    return (grades || []).filter((g) => g && !g.deletedAt).map((g) => ({ id: g.id, weight: weight.get(g.id) }));
  }
  const live = (grades || []).filter((g) => g && !g.deletedAt);
  const weights = cleanKindWeights(kindWeights);
  const k = weights ? gradeByKind(live, weights) : null;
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
  const counted = countedGrades(eligible(live, weights));
  const total = counted.reduce((s, c) => s + c.weight, 0);
  return live.map((g) => {
    const c = counted.find((x) => x.grade === g);
    return { id: g.id, weight: c && total > 0 ? c.weight / total : 0 };
  });
}
