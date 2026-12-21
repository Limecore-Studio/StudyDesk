// DIA / Abitur: the 900-point Gesamtqualifikation (StudyDesk#413).
//
// Every number comes from the system definition (definitions/dia.json,
// `diploma.params`), which cites DIA-PO §6-7 and Anlage 3-4. This file is only
// the arithmetic. All sums and roundings are done on whole numbers so that
// "n,5 rounds up" cannot be bent by floating point.
//
//   Q  Block I  (Qualifikationsphase): `halfYears` Halbjahresergebnisse, each
//      0-15 points, sum S.  E I = S / halfYears × 40, rounded half up.
//   A  Block II (Abschlussprüfung): five Prüfungsfächer, each ending 0-15
//      points (written and oral combined 2:1 when there is an oral part).
//      E II = 4 × the sum of the five end results.
//   Total E = E I + E II (max 900). Passed only if both blocks are fulfilled
//      and E ≥ 300 (E I ≥ 200 and E II ≥ 100). No compensation between blocks.
//   Note N = (1020 − E) / 180, truncated to one decimal, kept in 1.0-4.0.

const POINTS_MAX = 15;

const whole = (v) => (Number.isInteger(v) && v >= 0 && v <= POINTS_MAX ? v : null);

/** Round a non-negative fraction num/den to a whole number, halves up. */
const roundHalfUp = (num, den) => Math.floor((2 * num + den) / (2 * den));

/** The end result of one Prüfungsfach: written, or written and oral at 2:1
 *  (DIA-PO Anlage 3). Null while the written part is missing. */
export function examResult({ written, oral }, params) {
  const w = whole(written);
  if (w === null) return null;
  const o = whole(oral);
  if (o === null) return w;
  const [ww, ow] = params.examWeights ?? [2, 1];
  return roundHalfUp(ww * w + ow * o, ww + ow);
}

/** Note (tenths: 10 = 1.0 … 40 = 4.0) for a total of E points. */
export function noteTenths(total, params) {
  const { offset, step, best, worst } = params.note;
  return Math.min(worst, Math.max(best, Math.floor((offset - total) / step)));
}

/** The least total that still gives `tenths` or better, or null if even the
 *  highest total cannot. */
export function minTotalFor(tenths, params) {
  for (let e = params.minTotal; e <= params.totalMax; e++) {
    if (noteTenths(e, params) <= tenths) return e;
  }
  return null;
}

export function defaultInput() {
  return { courses: [], exams: [] };
}

/**
 * @param {object} params  the definition's diploma.params
 * @param {{courses: Array<{id?:string, name?:string, halves:Array<number|null>}>,
 *          exams: Array<{name?:string, written:number|null, oral?:number|null, core?:boolean}>}} input
 */
export function compute(params, input) {
  const courses = input?.courses ?? [];
  const exams = (input?.exams ?? []).slice(0, params.exams.count);

  // ── Block I ──
  const halves = courses.flatMap((c) => (c.halves ?? []).map(whole)).filter((v) => v !== null);
  const need = params.halfYears;
  const counted = halves.slice(0, need);
  const sum = counted.reduce((s, v) => s + v, 0);
  const q = params.q;
  const qComplete = counted.length >= need;
  const zeros = counted.filter((v) => v === 0).length;
  const atLeast = counted.filter((v) => v >= q.minPoints).length;
  const below = counted.length - atLeast;
  const qChecks = [
    { id: 'noZero', ok: zeros === 0, pending: false, have: zeros, need: 0 },
    // Fails early when too many are below the line, whatever is still to come.
    { id: 'minCount', ok: qComplete ? atLeast >= q.minCount : below <= need - q.minCount, pending: !qComplete && below <= need - q.minCount, have: atLeast, need: q.minCount },
    { id: 'minSum', ok: qComplete ? sum >= q.minSum : true, pending: !qComplete, have: sum, need: q.minSum },
  ];
  const meanQ = counted.length ? sum / counted.length : null;
  const eI = counted.length ? (qComplete ? roundHalfUp(sum * q.factorNum, need) : null) : null;
  const eIProjected = meanQ === null ? null : roundHalfUp(Math.round(meanQ * need * 1000) * q.factorNum, need * 1000);
  const qFailed = qChecks.some((c) => !c.ok && !c.pending);
  const qFulfilled = qFailed ? false : (qComplete ? true : null);

  // ── Block II ──
  const a = params.exams;
  const results = exams.map((e) => examResult(e, params));
  const done = results.filter((r) => r !== null);
  const aComplete = exams.length >= a.count && done.length >= a.count;
  const aSum = done.reduce((s, v) => s + v, 0);
  const passedExams = exams.filter((e, i) => results[i] !== null && results[i] >= a.minPoints);
  const corePassed = passedExams.filter((e) => e.core).length;
  const belowA = done.length - done.filter((r) => r >= a.minPoints).length;
  const aChecks = [
    { id: 'minExams', ok: aComplete ? passedExams.length >= a.minExams : belowA <= a.count - a.minExams, pending: !aComplete && belowA <= a.count - a.minExams, have: passedExams.length, need: a.minExams },
    { id: 'coreExam', ok: aComplete ? corePassed >= a.minCore : true, pending: !aComplete, have: corePassed, need: a.minCore },
    { id: 'minSum', ok: aComplete ? aSum >= a.minSum : true, pending: !aComplete, have: aSum, need: a.minSum },
  ];
  const eII = aComplete ? a.factor * aSum : null;
  const aFailed = aChecks.some((c) => !c.ok && !c.pending);
  const aFulfilled = aFailed ? false : (aComplete ? true : null);

  // ── Total ──
  const total = eI !== null && eII !== null ? eI + eII : null;
  const minOk = total === null ? null : total >= params.minTotal && eI >= params.minQ && eII >= params.minA;
  const passed = qFulfilled === false || aFulfilled === false || minOk === false
    ? false
    : (qFulfilled && aFulfilled && minOk ? true : null);
  const tenths = total === null ? null : noteTenths(total, params);

  // What the five exams must reach for each target note, once Block I is known.
  // StudyDesk#441: no compensation between the blocks (DIA-PO §7(3)), so once
  // either has failed nothing is reachable; and results already entered count,
  // so the exams still open must be able to make up the difference.
  const stillOpen = (a.count - done.length) * POINTS_MAX;
  const targets = params.targets.map((t) => {
    const min = minTotalFor(t, params);
    const needSum = min === null || eI === null ? null : Math.ceil(Math.max(params.minA, min - eI) / a.factor);
    // why it is out of reach: 'q' = Block I (failed, or too low for this note),
    // 'exams' = the exam results entered so far.
    let why = null;
    if (qFailed || min === null || (needSum !== null && needSum > a.count * POINTS_MAX)) why = 'q';
    else if (aFailed || (needSum !== null && needSum > aSum + stillOpen)) why = 'exams';
    return { tenths: t, minTotal: min, needSum, reachable: why === null, why };
  });

  return {
    q: { count: counted.length, need, sum, mean: meanQ, eI, eIProjected, checks: qChecks, fulfilled: qFulfilled, extra: halves.length - counted.length },
    a: { count: done.length, need: a.count, sum: aSum, results, eII, checks: aChecks, fulfilled: aFulfilled },
    total, minTotal: params.minTotal, passed, tenths, targets,
    max: params.totalMax,
  };
}
