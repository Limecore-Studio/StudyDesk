import { describe, it, expect } from 'vitest';
import { cleanKind, cleanKindWeights, gradeByKind, kindPairs, effectiveWeights, KIND_IDS } from './gradeKinds.js';
import { subjectEffectiveGrade, subjectsWithEffectiveGrades } from './gpa.js';
import { subjectReport, DE15_REPORT } from './reportGrade.js';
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
  it('drops bad entries one by one, and everything when none is positive', () => {
    expect(cleanKindWeights({ exam: 60, test: '30', oral: -1, 'Bad Id': 5, x: 'abc' })).toEqual({ exam: 60, test: 30 });
    expect(cleanKindWeights({ exam: 0 })).toBeNull();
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
    expect(r.uncounted).toBe(2);
  });

  it('with no counted grade at all, it is not used (the caller falls back)', () => {
    expect(gradeByKind([g(8, null)], W)).toMatchObject({ used: false, value: null, uncounted: 1 });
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

  it('SET_COURSE_KIND_WEIGHTS sets, clears, stamps and ignores a missing course', () => {
    const s = reducer(base, { type: 'SET_COURSE_KIND_WEIGHTS', id: 'c', weights: { exam: '60', test: 40 } });
    expect(s.courses.c.kindWeights).toEqual({ exam: 60, test: 40 });
    expect(s.courses.c.updatedAt).not.toBe('2026-01-01T00:00:00.000Z');
    expect(reducer(s, { type: 'SET_COURSE_KIND_WEIGHTS', id: 'c', weights: null }).courses.c.kindWeights).toBeNull();
    expect(reducer(base, { type: 'SET_COURSE_KIND_WEIGHTS', id: 'nope', weights: { exam: 1 } })).toBe(base);
  });

  it('EDIT_COURSE keeps the weights', () => {
    const s = reducer(base, { type: 'SET_COURSE_KIND_WEIGHTS', id: 'c', weights: { exam: 1 } });
    expect(reducer(s, { type: 'EDIT_COURSE', id: 'c', name: 'Maths', color: '#fff' }).courses.c.kindWeights).toEqual({ exam: 1 });
  });
});

describe('effectiveWeights', () => {
  it('is the grade’s own weight without kind weights', () => {
    expect(effectiveWeights([g(8, 'exam', 2), g(6, null, 1)], null)).toEqual([
      { id: '8exam', weight: 2 }, { id: '6null', weight: 1 },
    ]);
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
