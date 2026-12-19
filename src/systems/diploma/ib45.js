// IB Diploma: the 45-point total and the passing conditions (StudyDesk#413).
//
// All numbers live in definitions/ib.json (`diploma.params`), read from the
// IB's DP passing criteria (text supplied by the owner 2026-12-19) and the
// General regulations (Articles 2.3, 8, 11); fixing a rule is a data change.
//
//   6 subjects, 1-7 points each (max 42, SL and HL count equally) + core
//   (TOK and EE, A-E, 0-3 points by a matrix) = 45. CAS has no grade: the
//   school says whether it is complete. The diploma needs ALL of:
//     CAS met; at least 24 points; a grade in every subject, TOK and the EE;
//     no subject below 2; at most two 2s; at most three grades of 3 or below;
//     12 points at HL (the best three when four HL are taken); 9 points at SL
//     (5 with only two SL subjects). An E in TOK or the EE fails (matrix).

export function defaultInput() {
  return { subjects: Array.from({ length: 6 }, (_, i) => ({ level: i < 3 ? 'HL' : 'SL', grade: null })), tok: null, ee: null, cas: false };
}

const valid = (g) => Number.isInteger(g) && g >= 1 && g <= 7;

export function corePoints(params, tok, ee) {
  if (!tok || !ee) return null;
  const v = params.coreMatrix?.[tok]?.[ee];
  return typeof v === 'number' ? v : null; // null for the "failing condition" cells
}

export function compute(params, input) {
  const subjects = (input?.subjects ?? []).slice(0, params.subjects);
  const graded = subjects.filter((s) => valid(s.grade));
  const complete = graded.length >= params.subjects;
  const subjectPoints = graded.reduce((s, x) => s + x.grade, 0);
  const tok = input?.tok ?? null;
  const ee = input?.ee ?? null;
  const coreKnown = Boolean(tok && ee);
  const failingCore = coreKnown && corePoints(params, tok, ee) === null;
  const core = coreKnown && !failingCore ? corePoints(params, tok, ee) : 0;
  const total = subjectPoints + core;

  const count = (n) => graded.filter((s) => s.grade === n).length;
  const hlGrades = graded.filter((s) => s.level === 'HL').map((s) => s.grade).sort((a, b) => b - a);
  // With four HL subjects the three highest grades count (r.hlCounted).
  const hlPoints = hlGrades.slice(0, params.rules.hlCounted).reduce((s, g) => s + g, 0);
  const slPoints = graded.filter((s) => s.level === 'SL').reduce((s, x) => s + x.grade, 0);
  const slCount = subjects.filter((s) => s.level === 'SL').length;
  const r = params.rules;

  // Each rule: ok / failing / pending (not enough information yet).
  const rule = (id, failing, pending = false) => ({ id, failing: Boolean(failing), pending: !failing && pending });
  const rules = [
    rule('cas', false, !input?.cas),
    // A grade in every subject, TOK and the EE: not "failing" while it is being filled in.
    rule('allGraded', false, !complete || !coreKnown),
    rule('minTotal', complete && coreKnown && total < r.minTotal, !complete || !coreKnown),
    rule('noGrade1', count(1) > 0),
    rule('max2s', count(2) >= r.maxTwos),
    rule('max3orBelow', graded.filter((s) => s.grade <= 3).length >= r.maxThreesOrBelow),
    rule('coreE', failingCore || tok === 'E' || ee === 'E', !coreKnown),
    rule('hlMin', complete && hlPoints < r.hlMin, !complete),
    rule('slMin', complete && slCount > 0 && slPoints < (slCount <= 2 ? r.slMin2 : r.slMin), !complete),
  ];
  // CAS is a yes/no the student confirms; unconfirmed is "pending", never a pass.
  const failing = rules.filter((x) => x.failing).length;
  const pending = rules.filter((x) => x.pending).length;
  return {
    subjectPoints, core, total, max: params.totalMax, complete, coreKnown,
    rules,
    passed: failing > 0 ? false : (pending === 0 ? true : null),
  };
}
