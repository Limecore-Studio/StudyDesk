import { describe, it, expect } from 'vitest';
import { cleanKind, cleanKindWeights, gradeByKind, kindPairs, effectiveWeights, courseAverage, averagePairs, gradeWeight, KIND_IDS, cleanTermWeights, gradesByTerm, termBreakdown } from './courseAverage.js';
import { getSystem, validateSystem } from '../systems/index.js';
import { subjectEffectiveGrade, subjectsWithEffectiveGrades } from './gpa.js';
import { subjectReport, DE15_REPORT } from './reportGrade.js';
import { gradeSeries } from './analytics.js';
import { reducer, INITIAL } from './appReducer.js';

const g = (grade, kind, weight = 1, extra = {}) => ({ id: `${grade}${kind}`, subjectId: 'c', grade, weight, kind, ...extra });

describe('cleanKind / cleanKindWeights', () => {
  it('keeps well-formed ids only', () => {
    expect(cleanKind('exam')).toBe('exam');
    expect(cleanKind('Exam')).toBeNull();
    expect(cleanKind('')).toBeNull();
    expect(cleanKind(5)).toBeNull();
    expect(KIND_IDS).toContain('other');
  });
  it('drops bad entries one by one, keeps zeros, and is null when nothing is left', () => {
    expect(cleanKindWeights({ exam: 60, test: '30', oral: -1, 'Bad Id': 5, x: 'abc' })).toEqual({ exam: 60, test: 30 });
    expect(cleanKindWeights({ exam: 0 })).toEqual({ exam: 0 });
    expect(cleanKindWeights({ exam: -1 })).toBeNull();
    expect(cleanKindWeights(null)).toBeNull();
    expect(cleanKindWeights([1, 2])).toBeNull();
    expect(cleanKindWeights({ exam: 99999 }).exam).toBe(1000);
  });
});

describe('gradeByKind', () => {
  const W = { exam: 60, test: 30, oral: 10 };

  it('weights each kind’s mean by the kind weight (30% + 60% + 10%)', () => {
    const grades = [g(8, 'exam'), g(10, 'exam'), g(6, 'test'), g(10, 'oral')];
    const r = gradeByKind(grades, W);
    // exam mean 9 × .6 + test 6 × .3 + oral 10 × .1 = 5.4 + 1.8 + 1 = 8.2
    expect(r.used).toBe(true);
    expect(r.value).toBeCloseTo(8.2, 10);
    expect(r.byKind.map((k) => [k.kind, Math.round(k.share * 100)])).toEqual([['exam', 60], ['test', 30], ['oral', 10]]);
  });

  it('the grade rows’ own weights still count within a kind', () => {
    const r = gradeByKind([g(10, 'exam', 3), g(4, 'exam', 1)], { exam: 1 });
    expect(r.value).toBeCloseTo(8.5, 10);
  });

  it('a kind with no grades yet shares its weight out instead of counting zero', () => {
    const r = gradeByKind([g(8, 'exam'), g(6, 'test')], W);
    // exam 60 and test 30 only: (8×60 + 6×30) / 90
    expect(r.value).toBeCloseTo((8 * 60 + 6 * 30) / 90, 10);
  });

  it('proportions only: 60/30/10 equals 6/3/1', () => {
    const grades = [g(8, 'exam'), g(6, 'test'), g(10, 'oral')];
    expect(gradeByKind(grades, W).value).toBeCloseTo(gradeByKind(grades, { exam: 6, test: 3, oral: 1 }).value, 10);
  });

  it('grades with no counted kind are left out and counted as such', () => {
    const r = gradeByKind([g(8, 'exam'), g(2, null), g(3, 'homework'), g(1, 'exam', 1, { deletedAt: 'x' })], W);
    expect(r.value).toBe(8);
    expect(r.noKind).toBe(2);
  });

  it('with no counted grade at all, it is not used (the caller falls back)', () => {
    expect(gradeByKind([g(8, null)], W)).toMatchObject({ used: false, value: null, noKind: 1 });
    expect(gradeByKind([g(8, 'exam')], null).used).toBe(false);
  });
});

describe('the course grade', () => {
  const grades = [g(8, 'exam'), g(10, 'exam'), g(6, 'test'), g(10, 'oral')];

  it('is unchanged without kind weights', () => {
    expect(subjectEffectiveGrade(grades)).toBeCloseTo((8 + 10 + 6 + 10) / 4, 10);
    expect(subjectEffectiveGrade(grades, null)).toBeCloseTo(8.5, 10);
  });

  it('follows the weights when set, and falls back when no grade has a counted kind', () => {
    expect(subjectEffectiveGrade(grades, { exam: 60, test: 30, oral: 10 })).toBeCloseTo(8.2, 10);
    expect(subjectEffectiveGrade([g(8, null), g(6, null)], { exam: 1 })).toBeCloseTo(7, 10);
  });

  it('reaches the overall GPA through the course', () => {
    const subjects = { c: { id: 'c', name: 'Maths', credits: 1, kindWeights: { exam: 1, test: 1 } } };
    const rows = subjectsWithEffectiveGrades(subjects, [g(10, 'exam'), g(2, 'test'), g(2, 'test')]);
    expect(rows[0].grade).toBeCloseTo(6, 10); // (10 + 2) / 2, not (10 + 2 + 2) / 3
  });

  it('feeds the report-card method one pair per kind', () => {
    expect(kindPairs([g(15, 'exam'), g(3, 'test')], { exam: 1, test: 1 })).toEqual([[15, 1], [3, 1]]);
    expect(kindPairs([g(15, null)], { exam: 1 })).toBeNull();
    const plain = subjectReport([g(15, 'exam'), g(15, 'exam'), g(3, 'test')], DE15_REPORT);
    const byKind = subjectReport([g(15, 'exam'), g(15, 'exam'), g(3, 'test')], DE15_REPORT, { exam: 1, test: 1 });
    // plain: two 1s and a 5 -> 2.33; by kind: a 1 and a 5 -> 3
    expect(plain.value).toBeCloseTo(7 / 3, 10);
    expect(byKind.value).toBe(3);
  });
});

describe('reducer', () => {
  const base = { ...INITIAL, courses: { c: { id: 'c', name: 'M', updatedAt: '2026-01-01T00:00:00.000Z' } } };

  it('ADD_GRADE / EDIT_GRADE carry the kind (junk becomes null)', () => {
    let s = reducer(base, { type: 'ADD_GRADE', id: 'g1', subjectId: 'c', grade: 8, kind: 'exam' });
    expect(s.grades[0].kind).toBe('exam');
    s = reducer(s, { type: 'EDIT_GRADE', id: 'g1', grade: 9 });
    expect(s.grades[0].kind).toBe('exam'); // untouched when not sent
    s = reducer(s, { type: 'EDIT_GRADE', id: 'g1', kind: 'Not Valid' });
    expect(s.grades[0].kind).toBeNull();
    expect(reducer(base, { type: 'ADD_GRADE', id: 'g2', subjectId: 'c', grade: 1 }).grades[0].kind).toBeNull();
  });

  it('SET_COURSE_GRADING sets, clears, stamps and ignores a missing course', () => {
    const s = reducer(base, { type: 'SET_COURSE_GRADING', id: 'c', grading: { kindWeights: { exam: 60, test: 40 } } });
    expect(s.courses.c.kindWeights).toEqual({ exam: 60, test: 40 });
    expect(s.courses.c.updatedAt).not.toBe('2026-01-01T00:00:00.000Z');
    expect(reducer(s, { type: 'SET_COURSE_GRADING', id: 'c', grading: { kindWeights: null } }).courses.c.kindWeights).toBeNull();
    expect(reducer(base, { type: 'SET_COURSE_GRADING', id: 'nope', grading: { kindWeights: { exam: 1 } } })).toBe(base);
  });

  it('EDIT_COURSE keeps the weights', () => {
    const s = reducer(base, { type: 'SET_COURSE_GRADING', id: 'c', grading: { kindWeights: { exam: 1 } } });
    expect(reducer(s, { type: 'EDIT_COURSE', id: 'c', name: 'Maths', color: '#fff' }).courses.c.kindWeights).toEqual({ exam: 1 });
  });
});

describe('effectiveWeights', () => {
  it('is each grade’s share of the course without kind weights, and 0 for a grade that does not count', () => {
    const w = effectiveWeights([g(8, 'exam', 2), g(6, null, 1), g(3, null, 0)], null);
    expect(w.map((x) => x.id)).toEqual(['8exam', '6null', '3null']);
    expect(w[0].weight).toBeCloseTo(2 / 3, 10);
    expect(w[1].weight).toBeCloseTo(1 / 3, 10);
    expect(w[2].weight).toBe(0);
  });
  it('splits a kind’s share over its grades, and gives left-out grades 0', () => {
    const w = effectiveWeights([g(8, 'exam', 3), g(10, 'exam', 1), g(6, 'test'), g(2, null)], { exam: 60, test: 40 });
    const by = Object.fromEntries(w.map((x) => [x.id, x.weight]));
    expect(by['8exam']).toBeCloseTo(0.45, 10);
    expect(by['10exam']).toBeCloseTo(0.15, 10);
    expect(by['6test']).toBeCloseTo(0.4, 10);
    expect(by['2null']).toBe(0);
    expect(w.reduce((s, x) => s + x.weight, 0)).toBeCloseTo(1, 10);
  });
});

// The owner's example (2026-12-19): a word test that does not count, an essay
// worth 10%, and the rest. In percent entry, 0% and 10% mean exactly that.
describe('grades that do not count, and grades that count a little', () => {
  const wordTest = { id: 'w', grade: 1, weight: 0, kind: 'test' };       // 0%: must be ignored
  const essay = { id: 'e', grade: 10, weight: 0.1, kind: 'project' };    // 10%
  const exam = { id: 'x', grade: 6, weight: 0.5, kind: 'exam' };         // 50%
  const tests = { id: 't', grade: 8, weight: 0.4, kind: 'test' };        // 40%
  const all = [wordTest, essay, exam, tests];

  it('without kind weights: the 0% word test is left out, the 10% essay counts at 10%', () => {
    // (10 × .1 + 6 × .5 + 8 × .4) / 1.0 = 7.2; the word test's 1 changes nothing.
    expect(courseAverage(all)).toBeCloseTo(7.2, 10);
    expect(courseAverage([essay, exam, tests])).toBeCloseTo(7.2, 10);
  });

  it('with kind weights: the 0% word test is still left out, and not reported as "no kind"', () => {
    const kw = { exam: 50, test: 40, project: 10 };
    // test kind = just the 8 (the word test has weight 0), exam 6, project 10.
    expect(courseAverage(all, kw)).toBeCloseTo(0.5 * 6 + 0.4 * 8 + 0.1 * 10, 10);
    const r = gradeByKind(all, kw);
    expect(r.zeroWeight).toBe(1);
    expect(r.noKind).toBe(0);
    expect(r.byKind.find((k) => k.kind === 'test').count).toBe(1);
  });

  it('a kind whose only grades have weight 0 shares its weight out like a kind with no grades', () => {
    expect(courseAverage([wordTest, exam], { exam: 50, test: 50 })).toBe(6);
  });

  it('every shape agrees: GPA, report-card method, series and share readout', () => {
    expect(subjectEffectiveGrade(all)).toBeCloseTo(7.2, 10);
    const sh = effectiveWeights(all, null);
    expect(sh.find((x) => x.id === 'w').weight).toBe(0);
    expect(sh.find((x) => x.id === 'e').weight).toBeCloseTo(0.1, 10);
    const dia = { ...DE15_REPORT };
    const withWord = subjectReport([{ grade: 15, weight: 1 }, { grade: 3, weight: 0 }], dia);
    const without = subjectReport([{ grade: 15, weight: 1 }], dia);
    expect(withWord.value).toBe(without.value);
    const series = gradeSeries({ courses: { c: { id: 'c', name: 'C', kindWeights: null } }, grades: all.map((x, i) => ({ ...x, subjectId: 'c', date: `2026-01-0${i + 1}` })) });
    expect(series[0].points.at(-1).mean).toBeCloseTo(7.2, 10);
  });

  it('weight rules: missing is 1, zero and negative do not count, text numbers are read', () => {
    expect(gradeWeight({})).toBe(1);
    expect(gradeWeight({ weight: null })).toBe(1);
    expect(gradeWeight({ weight: '' })).toBe(1);
    expect(gradeWeight({ weight: 'abc' })).toBe(1);
    expect(gradeWeight({ weight: 0 })).toBe(0);
    expect(gradeWeight({ weight: -2 })).toBe(0);
    expect(gradeWeight({ weight: '0.1' })).toBeCloseTo(0.1, 10);
    expect(courseAverage([{ grade: 4, weight: 0 }, { grade: 6, weight: 0 }])).toBeNull();
    expect(courseAverage([])).toBeNull();
    expect(courseAverage([{ value: 4 }, { value: 8, weight: 3 }])).toBeCloseTo(7, 10);
  });
});

describe('the same example through the overall GPA and percent entry', () => {
  it('a 0% grade is stored as weight 0 and a 10% grade as 0.1', async () => {
    const { toFactor } = await import('./gradeWeight.js');
    expect(toFactor('percent', '0')).toBe(0);
    expect(toFactor('percent', '10')).toBeCloseTo(0.1, 10);
  });
  it('overallAverage ignores the 0-weight grade in the course it belongs to', async () => {
    const { overallAverage } = await import('./gpa.js');
    const courses = { c: { id: 'c', name: 'C', credits: 1 } };
    const base = [{ id: 'a', subjectId: 'c', grade: 6, weight: 0.5 }, { id: 'b', subjectId: 'c', grade: 10, weight: 0.1 }];
    const withWord = overallAverage(courses, [...base, { id: 'w', subjectId: 'c', grade: 1, weight: 0 }], 'ib', { min: 1, max: 7 });
    const without = overallAverage(courses, base, 'ib', { min: 1, max: 7 });
    expect(withWord.value).toBe(without.value);
  });
});

// StudyDesk#430 — NCC ports these cases with the module.
describe('a kind listed with weight 0 never counts (#430)', () => {
  const t = (grade, kind, weight = 1) => ({ id: `${grade}${kind}`, grade, kind, weight });
  const W = { exam: 100, test: 0 };

  it('a course with only such grades has no average', () => {
    expect(courseAverage([t(4, 'test'), t(6, 'test')], W)).toBeNull();
    expect(gradeByKind([t(4, 'test'), t(6, 'test')], W)).toMatchObject({ used: false, value: null, leftOut: 2 });
    expect(averagePairs([t(4, 'test'), t(6, 'test')], W)).toBeNull();
    expect(effectiveWeights([t(4, 'test')], W)).toEqual([{ id: '4test', weight: 0 }]);
  });
  it('every kind set to 0 counts none of them', () => {
    expect(courseAverage([t(2, 'exam'), t(6, 'test')], { exam: 0, test: 0 })).toBeNull();
  });
  it('the fallback keeps only grades with no kind or an unlisted kind', () => {
    expect(courseAverage([t(4, 'test'), t(8, null)], W)).toBe(8);
    expect(courseAverage([t(4, 'test'), t(8, 'oral'), t(6, null)], W)).toBe(7);
    expect(gradeByKind([t(4, 'test'), t(8, null)], W).leftOut).toBe(1);
  });
  it('once a weighted kind has a grade, only weighted kinds count (unchanged)', () => {
    expect(courseAverage([t(4, 'test'), t(8, null), t(9, 'oral'), t(6, 'exam')], W)).toBe(6);
  });
  it('a report grade follows the same rule', () => {
    expect(subjectReport([t(4, 'test')], DE15_REPORT, W)).toBeNull();
    expect(subjectReport([t(4, 'test'), t(12, null)], DE15_REPORT, W).fine).toBe(12);
  });
  it('the trend has no point while nothing counts', () => {
    const state = { courses: { c: { id: 'c', name: 'C', kindWeights: W } }, grades: [{ ...t(4, 'test'), subjectId: 'c', date: '2026-01-01' }, { ...t(8, 'exam'), subjectId: 'c', date: '2026-02-01' }] };
    expect(gradeSeries(state)[0].points.map((p) => p.mean)).toEqual([8]);
    expect(gradeSeries({ ...state, grades: [state.grades[0]] })).toEqual([]);
  });
  it('a system default must still have a positive weight', () => {
    const ib = getSystem('ib');
    expect(validateSystem({ ...ib, verification: { ...ib.verification, kinds: 'secondary' }, kinds: { ...ib.kinds, defaultWeights: { exam: 0 } } })).not.toEqual([]);
  });
});

// StudyDesk#261 — rule 6. NCC ports these cases with the module.
describe('term weights (#261)', () => {
  const T = (weights) => ['2026-09-01', '2027-01-07', '2027-04-01'].map((from, i) => ({ id: `t${i + 1}`, name: `T${i + 1}`, from, weight: weights[i] }));
  const on = (grade, date, kind = null, weight = 1) => ({ id: `${grade}@${date}`, grade, date, kind, weight });
  const YEAR = [on(10, '2026-10-01'), on(14, '2026-11-01'), on(16, '2027-02-01'), on(8, '2027-05-01')];

  it('averages each term and then combines them, equally or by weight', () => {
    expect(courseAverage(YEAR, null, T([1, 1, 1]))).toBe(12); // (12 + 16 + 8) / 3
    expect(courseAverage(YEAR, null, T([1, 1, 2]))).toBe(11);
    expect(courseAverage(YEAR)).toBe(12); // (10 + 14 + 16 + 8) / 4
    expect(courseAverage([...YEAR, on(20, '2026-12-01')], null, T([1, 1, 1]))).toBeCloseTo((44 / 3 + 16 + 8) / 3, 12);
  });
  it('the request: 30 / 60 / 10 inside each trimester, then the trimesters together', () => {
    const W = { homework: 30, exam: 60, oral: 10 };
    const t1 = [on(10, '2026-10-01', 'homework'), on(15, '2026-11-01', 'exam'), on(20, '2026-12-01', 'oral')];
    const t2 = [on(12, '2027-02-01', 'exam')];
    expect(courseAverage(t1, W, T([1, 1, 1]))).toBe(14);
    expect(courseAverage([...t1, ...t2], W, T([1, 1, 1]))).toBe(13);
  });
  it('leaves out a term with nothing in it yet, and never counts a term set to 0', () => {
    expect(courseAverage(YEAR.slice(0, 3), null, T([1, 1, 1]))).toBe(14);
    expect(courseAverage(YEAR, null, T([1, 1, 0]))).toBe(14);
    expect(courseAverage(YEAR.slice(3), null, T([1, 1, 0]))).toBeNull();
    expect(termBreakdown(YEAR, null, T([1, 3, 0])).map((r) => [r.mean, r.share])).toEqual([[12, 0.25], [16, 0.75], [8, 0]]);
  });
  it('a grade goes to the last term that had started; before the first, or undated, to the first', () => {
    const edge = [on(1, '2026-08-01'), on(2, undefined), on(3, '2027-01-06'), on(4, '2027-01-07'), on(5, '2028-01-01')];
    expect(gradesByTerm(edge, T([1, 1, 1])).map((x) => x.grades.map((g) => g.grade))).toEqual([[1, 2, 3], [4], [5]]);
  });
  it('sorts and cleans what is stored, and is off without a weight above 0', () => {
    const [a, b] = T([1, 2, 3]);
    expect(cleanTermWeights([b, { ...a, weight: '1' }, { id: 'x', from: 'soon', weight: 1 }, { ...a, weight: -1 }, null])).toEqual([a, b]);
    expect(cleanTermWeights(T([0, 0, 0]))).toBeNull();
    expect(cleanTermWeights({ a: 1 })).toBeNull();
    expect(courseAverage(YEAR, null, T([0, 0, 0]))).toBe(12);
  });
  it('the shares add up to 1 and follow the terms', () => {
    const w = effectiveWeights(YEAR, null, T([1, 1, 2]));
    expect(w.map((x) => x.weight)).toEqual([0.125, 0.125, 0.25, 0.5]);
  });
  it('a report grade is worked out per term, not rounded in between', () => {
    const g15 = [on(13, '2026-10-01'), on(12, '2026-11-01'), on(9, '2027-02-01')]; // 1, 2 | 3
    const r = subjectReport(g15, DE15_REPORT, null, T([1, 1, 1]));
    expect(r).toMatchObject({ fine: 10.75, value: 2.25, whole: 2 });
    expect(subjectReport(g15, { ...DE15_REPORT, method: 'averageThenConvert' }, null, T([1, 1, 1]))).toMatchObject({ fine: 10.75, whole: 2 });
    expect(subjectReport(g15, DE15_REPORT, null, null)).toMatchObject({ value: 2 });
  });
});
