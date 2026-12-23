import { describe, it, expect } from 'vitest';
import { getSystem, SYSTEMS } from '../index.js';
import { engineFor, validateDiploma } from './index.js';
import * as dia from './dia900.js';
import * as ib from './ib45.js';
import * as gpa from './gpa.js';
import * as tariff from './tariff.js';

const P = (id) => getSystem(id).diploma.params;

describe('diploma blocks', () => {
  it('every system with a calculator is sound and has an engine', () => {
    for (const s of SYSTEMS) {
      if (s.diploma) {
        expect(validateDiploma(s.diploma)).toEqual([]);
        expect(engineFor(s)).not.toBeNull();
      }
    }
    expect(SYSTEMS.map((s) => [s.id, Boolean(s.diploma)])).toEqual([['dia', true], ['ib', true], ['alevel', true], ['us', true]]);
  });
  it('rejects a broken block', () => {
    expect(validateDiploma({ engine: 'nope', params: {} })).not.toEqual([]);
    expect(validateDiploma({ engine: 'tariff', params: { points: { A: 1 }, grades: ['A', 'B'] } })).not.toEqual([]);
  });
  it('IB and DIA rules are read in the official texts, and cited', () => {
    expect(getSystem('ib').verification.diploma).toBe('official');
    expect(getSystem('dia').verification.diploma).toBe('official');
    const src = getSystem('ib').sources.find((x) => x.id === 'ib-dp-passing');
    expect(src.covers).toContain('diploma');
  });
});

describe('DIA 900 points (DIA-PO §6-7, Anlage 3-4)', () => {
  const p = P('dia');
  const course = (v, n = 4) => ({ halves: Array(n).fill(v) });
  const nine = (v) => Array.from({ length: 9 }, () => course(v));
  const exams = (vals, core = [true, true, true, false, false]) => vals.map((w, i) => ({ written: w, core: core[i] }));

  it('top marks make 900 points and note 1,0', () => {
    const r = dia.compute(p, { courses: nine(15), exams: exams([15, 15, 15, 15, 15]) });
    expect(r.q.eI).toBe(600);
    expect(r.a.eII).toBe(300);
    expect(r.total).toBe(900);
    expect(r.tenths).toBe(10);
    expect(r.passed).toBe(true);
  });

  it('the pass line: five points throughout is 200 + 100 = 300 points, note 4,0', () => {
    // 36 × 5 = 180 -> E I 200; five exams of 5 = 25 -> E II 100.
    const r = dia.compute(p, { courses: nine(5), exams: exams([5, 5, 5, 5, 5]) });
    expect([r.q.eI, r.a.eII, r.total, r.tenths, r.passed]).toEqual([200, 100, 300, 40, true]);
  });

  it('E I rounds n,5 up (Anlage 3 rule applied to 40/36)', () => {
    // sum 181 -> 181 × 40 / 36 = 201.11 -> 201; sum 182 -> 202.22; sum 187 -> 207.78 -> 208
    const mk = (sum) => {
      const halves = Array(36).fill(5); let extra = sum - 180;
      for (let i = 0; extra > 0; i++, extra--) halves[i] += 1;
      return [{ halves }];
    };
    expect(dia.compute(p, { courses: mk(181), exams: [] }).q.eI).toBe(201);
    expect(dia.compute(p, { courses: mk(187), exams: [] }).q.eI).toBe(208);
    // exactly .5: 9 × 40 / 36 = 10 (no half); use a synthetic 8-year param to hit a tie
    expect(dia.compute({ ...p, halfYears: 8, q: { ...p.q, factorNum: 5 } }, { courses: [{ halves: [1, 0, 0, 0, 0, 0, 0, 0] }], exams: [] }).q.eI).toBe(1); // 5/8 = .625
    expect(dia.compute({ ...p, halfYears: 8, q: { ...p.q, factorNum: 5 } }, { courses: [{ halves: [1, 1, 0, 0, 0, 0, 0, 0] }], exams: [] }).q.eI).toBe(1); // 10/8 = 1.25
  });

  it('Block I fails on a zero, on fewer than 29 half-years of 5+, or on a sum under 180', () => {
    const zero = dia.compute(p, { courses: [{ halves: [0, ...Array(35).fill(15)] }], exams: [] });
    expect(zero.q.fulfilled).toBe(false);
    expect(zero.q.checks.find((c) => c.id === 'noZero').ok).toBe(false);
    const eight = dia.compute(p, { courses: [{ halves: [...Array(8).fill(4), ...Array(28).fill(15)] }], exams: [] });
    expect(eight.q.checks.find((c) => c.id === 'minCount')).toMatchObject({ ok: false, have: 28 });
    const seven = dia.compute(p, { courses: [{ halves: [...Array(7).fill(4), ...Array(29).fill(15)] }], exams: [] });
    expect(seven.q.fulfilled).toBe(true);
  });

  it('stays undecided while half-years are missing, but fails early when it can no longer be met', () => {
    const some = dia.compute(p, { courses: [course(10)], exams: [] });
    expect(some.q.fulfilled).toBeNull();
    expect(some.q.eI).toBeNull();
    expect(some.q.eIProjected).toBe(Math.round(10 * 40)); // mean 10 -> 400
    expect(dia.compute(p, { courses: [{ halves: Array(8).fill(3) }], exams: [] }).q.fulfilled).toBe(false);
  });

  it('Block II needs three exams of 5+ (one a core subject) and a sum of 25', () => {
    const q = nine(15);
    const ok = dia.compute(p, { courses: q, exams: exams([4, 4, 15, 15, 15]) }); // third is core
    expect(ok.a.fulfilled).toBe(true);
    const noCore = dia.compute(p, { courses: q, exams: exams([4, 4, 15, 15, 15], [false, false, false, false, false]) });
    expect(noCore.a.checks.find((c) => c.id === 'coreExam').ok).toBe(false);
    expect(noCore.a.fulfilled).toBe(false);
    const two = dia.compute(p, { courses: q, exams: exams([4, 4, 4, 15, 15]) });
    expect(two.a.checks.find((c) => c.id === 'minExams')).toMatchObject({ ok: false, have: 2 });
    const lowSum = dia.compute(p, { courses: q, exams: exams([5, 5, 5, 5, 4]) }); // sum 24
    expect(lowSum.a.checks.find((c) => c.id === 'minSum').ok).toBe(false);
  });

  it('written and oral combine 2:1, halves up', () => {
    expect(dia.examResult({ written: 12, oral: 9 }, p)).toBe(11); // 33/3
    expect(dia.examResult({ written: 10, oral: 11 }, p)).toBe(10); // 31/3 = 10.33
    expect(dia.examResult({ written: 10, oral: 13 }, p)).toBe(11); // 33/3 = 11
    expect(dia.examResult({ written: 14, oral: 12 }, p)).toBe(13); // 40/3 = 13.33
    expect(dia.examResult({ written: 13, oral: 12 }, p)).toBe(13); // 38/3 = 12.67
    expect(dia.examResult({ written: 9, oral: null }, p)).toBe(9);
    expect(dia.examResult({ written: null, oral: 9 }, p)).toBeNull();
  });

  it('the note follows Anlage 4: truncated, not rounded; 823 is the 1,0 line; 300 is 4,0', () => {
    expect(dia.noteTenths(900, p)).toBe(10);
    expect(dia.noteTenths(823, p)).toBe(10);
    expect(dia.noteTenths(822, p)).toBe(11);
    expect(dia.noteTenths(805, p)).toBe(11);
    expect(dia.noteTenths(804, p)).toBe(12);
    expect(dia.noteTenths(301, p)).toBe(39);
    expect(dia.noteTenths(300, p)).toBe(40);
    expect(dia.minTotalFor(10, p)).toBe(823);
    expect(dia.minTotalFor(40, p)).toBe(300);
  });

  it('says what the exams must reach once Block I is known', () => {
    const r = dia.compute(p, { courses: nine(13), exams: [] }); // sum 468, E I = 520
    expect(r.q.eI).toBe(520);
    const t10 = r.targets.find((t) => t.tenths === 10);
    // 823 - 520 = 303 -> E II 303 -> sum of five ceil(303/4) = 76 > 75: out of reach
    expect(t10).toMatchObject({ minTotal: 823, needSum: 76, reachable: false });
    const t20 = r.targets.find((t) => t.tenths === 20);
    expect(t20.reachable).toBe(true);
    expect(520 + 4 * t20.needSum).toBeGreaterThanOrEqual(t20.minTotal);
    expect(520 + 4 * (t20.needSum - 1)).toBeLessThan(t20.minTotal);
  });

  it('no compensation between the blocks', () => {
    // Block I fulfilled but exams fail: the total can still be high, the result is not passed.
    const r = dia.compute(p, { courses: nine(15), exams: exams([4, 4, 4, 15, 15]) });
    expect(r.a.fulfilled).toBe(false);
    expect(r.passed).toBe(false);
  });
});

describe('IB 45 points (DP passing criteria, General regulations Art. 2.3, 8, 11)', () => {
  const p = P('ib');
  const subj = (grades, levels = ['HL', 'HL', 'HL', 'SL', 'SL', 'SL']) => grades.map((grade, i) => ({ level: levels[i], grade }));
  const run = (grades, over = {}, levels) => ib.compute(p, { subjects: subj(grades, levels), tok: 'B', ee: 'B', cas: true, ...over });
  const rule = (r, id) => r.rules.find((x) => x.id === id);
  const failing = (r) => r.rules.filter((x) => x.failing).map((x) => x.id);

  it('totals six subjects (1-7, SL and HL equal) plus the core points: 45 at most', () => {
    const r = run([7, 7, 7, 7, 7, 7], { tok: 'A', ee: 'A' });
    expect([r.subjectPoints, r.core, r.total, r.max, r.passed]).toEqual([42, 3, 45, 45, true]);
    // SL and HL count the same in the total
    expect(run([5, 5, 5, 5, 5, 5], {}, ['SL', 'SL', 'SL', 'HL', 'HL', 'HL']).subjectPoints).toBe(30);
  });

  it('the TOK/EE matrix, every cell (rows EE, columns TOK, A to E)', () => {
    const M = { A: [3, 3, 2, 2, null], B: [3, 2, 2, 1, null], C: [2, 2, 1, 0, null], D: [2, 1, 0, 0, null], E: [null, null, null, null, null] };
    const L = ['A', 'B', 'C', 'D', 'E'];
    for (const ee of L) L.forEach((tok, i) => expect(ib.corePoints(p, tok, ee), `EE ${ee} / TOK ${tok}`).toBe(M[ee][i]));
    expect(ib.corePoints(p, 'D', 'D')).toBe(0);
    expect(ib.corePoints(p, null, 'A')).toBeNull();
  });

  it('1. CAS: not met is pending, never a pass', () => {
    const r = run([7, 7, 7, 7, 7, 7], { cas: false });
    expect(rule(r, 'cas')).toMatchObject({ failing: false, pending: true });
    expect(r.passed).toBeNull();
  });

  it('2. at least 24 points: 23 fails, 24 passes', () => {
    const c = { tok: 'C', ee: 'C' };                     // core 1
    expect(rule(run([4, 4, 4, 4, 4, 2], c), 'minTotal').failing).toBe(true);   // 22 + 1 = 23
    expect(rule(run([4, 4, 4, 4, 4, 3], c), 'minTotal').failing).toBe(false);  // 23 + 1 = 24
  });

  it('3. a grade in every subject, TOK and the EE: pending until entered', () => {
    expect(rule(ib.compute(p, ib.defaultInput()), 'allGraded').pending).toBe(true);
    expect(rule(run([7, 7, 7, 7, 7, null]), 'allGraded').pending).toBe(true);
    expect(rule(run([7, 7, 7, 7, 7, 7], { ee: null }), 'allGraded').pending).toBe(true);
    expect(rule(run([7, 7, 7, 7, 7, 7]), 'allGraded')).toMatchObject({ failing: false, pending: false });
    expect(run([7, 7, 7, 7, 7, null]).passed).toBeNull();
  });

  it('4. at least a 2 in every subject (a 1 fails)', () => {
    expect(rule(run([7, 7, 7, 7, 7, 1]), 'noGrade1').failing).toBe(true);
    expect(run([7, 7, 7, 7, 7, 1]).passed).toBe(false);
    expect(rule(run([7, 7, 7, 7, 7, 2]), 'noGrade1').failing).toBe(false);
  });

  it('5. no more than two grade 2s, SL or HL', () => {
    expect(rule(run([7, 7, 7, 7, 2, 2]), 'max2s').failing).toBe(false);
    expect(rule(run([7, 7, 7, 2, 2, 2]), 'max2s').failing).toBe(true);
    expect(rule(run([2, 2, 2, 7, 7, 7]), 'max2s').failing).toBe(true);  // HL twos count too
  });

  it('6. no more than three grades of 3 or below, SL or HL', () => {
    expect(rule(run([7, 7, 3, 3, 3, 7]), 'max3orBelow').failing).toBe(false);
    expect(rule(run([7, 3, 3, 3, 2, 7]), 'max3orBelow').failing).toBe(true);
    expect(rule(run([3, 3, 3, 3, 7, 7]), 'max3orBelow').failing).toBe(true);
    expect(rule(run([2, 3, 3, 1, 7, 7]), 'max3orBelow').failing).toBe(true); // 1s and 2s are "3 or below"
  });

  it('an E in TOK or the EE fails, whatever the rest', () => {
    for (const over of [{ tok: 'E', ee: 'A' }, { tok: 'A', ee: 'E' }, { tok: 'E', ee: 'E' }]) {
      const r = run([7, 7, 7, 7, 7, 7], over);
      expect(rule(r, 'coreE').failing).toBe(true);
      expect(r.passed).toBe(false);
    }
  });

  it('7. HL: at least 12 points, and the best three when four HL are taken', () => {
    expect(rule(run([3, 3, 5, 7, 7, 7]), 'hlMin').failing).toBe(true);   // 11
    expect(rule(run([3, 4, 5, 7, 7, 7]), 'hlMin').failing).toBe(false);  // 12
    const four = ['HL', 'HL', 'HL', 'HL', 'SL', 'SL'];
    expect(rule(run([2, 4, 4, 4, 7, 7], {}, four), 'hlMin').failing).toBe(false); // best three: 12 (the 2 does not count)
    expect(rule(run([2, 3, 4, 4, 7, 7], {}, four), 'hlMin').failing).toBe(true);  // best three: 11
  });

  it('8. SL: at least 9 points, or 5 with only two SL subjects', () => {
    expect(rule(run([7, 7, 7, 3, 3, 2]), 'slMin').failing).toBe(true);   // three SL: 8
    expect(rule(run([7, 7, 7, 3, 3, 3]), 'slMin').failing).toBe(false);  // 9
    const two = ['HL', 'HL', 'HL', 'HL', 'SL', 'SL'];
    expect(rule(run([7, 7, 7, 7, 3, 2], {}, two), 'slMin').failing).toBe(false); // two SL: 5
    expect(rule(run([7, 7, 7, 7, 2, 2], {}, two), 'slMin').failing).toBe(true);  // two SL: 4
  });

  it('a clean diploma passes and lists no failing condition', () => {
    const r = run([6, 5, 5, 6, 5, 4], { tok: 'B', ee: 'B' });
    expect(failing(r)).toEqual([]);
    expect([r.total, r.passed]).toEqual([31 + 2, true]);
  });

  it('is undecided, not passed, until everything is entered', () => {
    expect(ib.compute(p, ib.defaultInput()).passed).toBeNull();
  });
});

describe('US GPA (convention)', () => {
  const p = P('us');
  const courses = [
    { id: 'a', name: 'Maths', credits: 1, percent: 95 },
    { id: 'b', name: 'History', credits: 0.5, percent: 85 },
    { id: 'c', name: 'Art', credits: 0.5, percent: 40 },
  ];
  it('weights by credits, same ladder as the app', () => {
    const r = gpa.compute(p, gpa.defaultInput(), courses);
    // (4.0 × 1 + 3.0 × .5 + 0 × .5) / 2 = 2.75
    expect(r.unweighted).toBeCloseTo(2.75, 10);
    expect(r.weighted).toBeCloseTo(2.75, 10);
    expect(r.credits).toBe(2);
  });
  it('honors and AP add to a passing grade only', () => {
    const r = gpa.compute(p, { levels: { a: 'ap', b: 'honors', c: 'ap' } }, courses);
    // (5.0 × 1 + 3.5 × .5 + 0 × .5) / 2 = 3.375
    expect(r.weighted).toBeCloseTo(3.375, 10);
    expect(r.unweighted).toBeCloseTo(2.75, 10);
  });
  it('has no GPA without credits', () => {
    expect(gpa.compute(p, gpa.defaultInput(), []).unweighted).toBeNull();
    expect(gpa.compute(p, gpa.defaultInput(), [{ id: 'x', credits: 0, percent: 90 }]).unweighted).toBeNull();
  });
  it('matches the ladder lib/gpa.js uses', async () => {
    const { calculateGPA } = await import('../../lib/gpa.js');
    for (const percent of [100, 93, 92, 90, 87, 83, 80, 77, 73, 70, 67, 66, 60, 59, 0]) {
      expect(gpa.pointsFor(percent, p)).toBe(calculateGPA([{ grade: percent, credits: 1 }], 'us'));
    }
  });
});

describe('UCAS tariff', () => {
  const p = P('alevel');
  it('adds the published points', () => {
    const r = tariff.compute(p, { entries: [{ grade: 'A*' }, { grade: 'A' }, { grade: 'B' }] });
    expect(r.total).toBe(56 + 48 + 40);
    expect(r.count).toBe(3);
  });
  it('ignores unknown grades and caps the list', () => {
    expect(tariff.compute(p, { entries: [{ grade: 'Z' }, { grade: 'E' }] }).total).toBe(16);
    expect(tariff.compute(p, { entries: Array(9).fill({ grade: 'A' }) }).count).toBe(6);
  });
});

describe('strings', () => {
  it('every key the calculator sheet asks for exists in English', async () => {
    const { readFileSync } = await import('node:fs');
    const en = JSON.parse(readFileSync(new URL('../../i18n/diplomaStrings.json', import.meta.url), 'utf8')).en;
    const src = readFileSync(new URL('../../features/systems/DiplomaSheet.jsx', import.meta.url), 'utf8');
    const get = (path) => path.split('.').reduce((o, k) => o?.[k], en);
    const literal = [...src.matchAll(/t\('dip\.([a-zA-Z.]+)'/g)].map((m) => m[1]);
    for (const key of literal) expect(get(key), key).toBeTypeOf('string');
    // the keys built at run time
    for (const c of ['noZero', 'minCount', 'minSumQ', 'minExams', 'coreExam', 'minSumA']) expect(get(`dia.ck.${c}`), c).toBeTypeOf('string');
    for (const r of ['cas', 'minTotal', 'noGrade1', 'max2s', 'max3', 'coreE', 'hlMin', 'slMin']) expect(get(`ib.rule.${r}`), r).toBeTypeOf('string');
    for (const x of ['ok', 'fail', 'open']) expect(get(`st.${x}`)).toBeTypeOf('string');
    for (const x of ['passed', 'failed', 'open']) expect(get(`res.${x}`)).toBeTypeOf('string');
    for (const x of ['vOfficial', 'vSecondary', 'vConvention', 'estimate']) expect(get(x)).toBeTypeOf('string');
    for (const x of ['regular', 'honors', 'ap']) expect(get(`us.${x}`)).toBeTypeOf('string');
  });
});

describe('the estimate line', () => {
  it('is shown on every calculator and in all ten languages', async () => {
    const { readFileSync } = await import('node:fs');
    const all = JSON.parse(readFileSync(new URL('../../i18n/diplomaStrings.json', import.meta.url), 'utf8'));
    expect(Object.keys(all)).toHaveLength(10);
    for (const lng of Object.keys(all)) expect(all[lng].estimate, lng).toMatch(/StudyDesk/);
    const sheet = readFileSync(new URL('../../features/systems/DiplomaSheet.jsx', import.meta.url), 'utf8');
    expect(sheet).toContain("t('dip.estimate')"); // above the body, so it applies to every engine
    const grades = readFileSync(new URL('../../features/grades/GradesView.jsx', import.meta.url), 'utf8');
    expect(grades).toContain("t('dip.estimate')");
  });
});

// StudyDesk#441 — no compensation between the blocks (DIA-PO §7(3)).
describe('DIA targets once something has failed (#441)', () => {
  const p = P('dia');
  const halves = (vals) => ({ courses: [{ halves: vals }] });
  const exams = (vals) => vals.map((w, i) => ({ written: w, core: i < 3 }));
  const none = (r) => r.targets.every((t) => !t.reachable);

  it('a half-year with 0 points: no target, even with 35 full ones', () => {
    const r = dia.compute(p, { ...halves([0, ...Array(35).fill(15)]), exams: [] });
    expect(r.q.fulfilled).toBe(false);
    expect(none(r)).toBe(true);
    expect(r.targets[0].why).toBe('q');
  });
  it('a Block I sum of 179 (E I 199): no target', () => {
    const r = dia.compute(p, { ...halves([...Array(35).fill(5), 4]), exams: [] });
    expect([r.q.sum, r.q.eI]).toEqual([179, 199]);
    expect(none(r)).toBe(true);
  });
  it('already failed before all half-years are in: no target either', () => {
    expect(none(dia.compute(p, { ...halves([0, 15, 15]), exams: [] }))).toBe(true);
  });
  it('exams failed beyond repair (three under 5): no target', () => {
    const r = dia.compute(p, { ...halves(Array(36).fill(12)), exams: exams([2, 2, 2]) });
    expect(r.a.fulfilled).toBe(false);
    expect(none(r)).toBe(true);
    expect(r.targets.at(-1).why).toBe('exams');
  });
  it('results already entered bound what is left', () => {
    // E I 400: grade 2.0 (643) needs 243 in Block II = sum 61. Three exams at 6 leave 18 + 30 = 48.
    const r = dia.compute(p, { ...halves(Array(36).fill(10)), exams: exams([6, 6, 6]) });
    const by = Object.fromEntries(r.targets.map((t) => [t.tenths, t]));
    expect([by[20].needSum, by[20].reachable, by[20].why]).toEqual([61, false, 'exams']);
    expect(by[30].reachable).toBe(true);
    // Nothing entered: the same target is reachable.
    expect(dia.compute(p, { ...halves(Array(36).fill(10)), exams: [] }).targets.find((t) => t.tenths === 20).reachable).toBe(true);
  });
});
