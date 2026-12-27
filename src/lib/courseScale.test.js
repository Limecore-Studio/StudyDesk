import { describe, it, expect } from 'vitest';
import { convertGrade, courseFigure, shownScale } from './courseScale.js';
import { SCALE_PRESETS, cleanCourseScale, normalizeScale, scaleFor } from './gradeScale.js';
import { overallAverage } from './gpa.js';
import { gradeSeries, overallSeries } from './analytics.js';

// StudyDesk#225. NCC ports the first two blocks with the module.
const preset = (id) => normalizeScale(SCALE_PRESETS.find((p) => p.id === id).scale);
const IB = scaleFor('ib'); const US = scaleFor('us');
const FR = preset('fr20'); const FI = preset('fi410'); const GPA4 = preset('usgpa'); const DE15 = preset('de15');
const CZ = normalizeScale({ min: 1, max: 5, passMark: 4, direction: 'down' });

describe('converting between scales', () => {
  it('worst, pass and best keep their places, whichever way a scale runs', () => {
    for (const [from, w, p, b] of [[FI, 4, 5, 10], [FR, 0, 10, 20], [CZ, 5, 4, 1], [US, 0, 60, 100]]) {
      expect([w, p, b].map((v) => convertGrade(v, from, IB))).toEqual([1, 4, 7]);
      expect([1, 4, 7].map((v) => convertGrade(v, IB, from))).toEqual([w, p, b]);
    }
  });
  it('is even in between, unchanged on the same scale, and stays inside the scale', () => {
    expect(convertGrade(15, FR, IB)).toBe(5.5);
    expect(convertGrade(5, FR, IB)).toBe(2.5);
    expect(convertGrade(6.35, IB, { ...IB, name: 'x' })).toBe(6.35);
    expect(convertGrade(23, FR, IB)).toBe(7);
  });
  it('US 4.0 points land on the matching percentages', () => {
    expect([1, 2, 3, 4].map((v) => Math.round(convertGrade(v, GPA4, US)))).toEqual([60, 73, 87, 100]);
  });
  it('a pass mark at the end of a scale has no middle: the plain share of the range', () => {
    expect(convertGrade(5, normalizeScale({ min: 0, max: 10, passMark: 0 }), IB)).toBe(4);
  });
  it('report grades are their own scale, 1 best', () => {
    expect(shownScale(DE15)).toEqual({ min: 1, max: 6, passMark: 4, direction: 'down' });
    expect(shownScale(IB)).toBe(IB);
  });
  it('a stored scale without bounds is no scale', () => {
    expect([null, undefined, {}, 'x', { min: 1 }].map(cleanCourseScale)).toEqual([null, null, null, null, null]);
    expect(cleanCourseScale({ min: 0, max: 20, passMark: 10 })).toEqual(FR);
  });
});

describe('the overall average with mixed scales', () => {
  const course = (id, extra) => ({ id, name: id, credits: 1, ...extra });
  const g = (subjectId, grade, date = '2026-10-01') => ({ id: `${subjectId}${grade}`, subjectId, grade, weight: 1, date });
  const of = (courses, grades, mode, custom) => overallAverage(Object.fromEntries(courses.map((c) => [c.id, c])), grades, mode, custom);

  it('converts a course on another scale to the account scale', () => {
    expect(of([course('a'), course('b', { gradeScale: FR })], [g('a', 6), g('b', 15)], 'ib').value).toBe(5.75);
    expect(of([course('a'), course('b', { gradeScale: null })], [g('a', 6), g('b', 5)], 'ib').value).toBe(5.5);
  });
  it('US points: converted to a percentage first', () => {
    expect(of([course('a'), course('b', { gradeScale: IB })], [g('a', 95), g('b', 4)], 'us').value).toBe(2.5); // 4.0 and 1.0
  });
  it('an account that shows report grades', () => {
    const r = of([course('a'), course('b', { gradeScale: IB })], [g('a', 14), g('b', 7)], 'custom', DE15);
    expect(r).toEqual({ value: 1, projection: false, report: true });
    expect(of([course('b', { gradeScale: IB })], [g('b', 5.5)], 'custom', DE15)).toMatchObject({ value: 2.5, projection: false });
  });
  it('a course that shows report grades, in an account that does not', () => {
    expect(courseFigure([g('b', 14)], course('b', { gradeScale: DE15 }), IB)).toMatchObject({ value: 1 });
    expect(of([course('b', { gradeScale: DE15 })], [g('b', 14)], 'ib').value).toBe(7);
  });
  it('a course on the account scale is untouched by the custom scale kept in Settings', () => {
    expect(of([course('a'), course('b', { gradeScale: FR })], [g('a', 6), g('b', 20)], 'ib', FI).value).toBe(6.5);
  });
  it('the trends share the account axis', () => {
    const state = { gradeMode: 'ib', courses: { a: course('a'), b: course('b', { gradeScale: FR }) }, grades: [g('a', 6), g('b', 15)] };
    expect(gradeSeries(state).map((s) => s.latest)).toEqual([6, 5.5]);
    expect(overallSeries(state)[0].points).toEqual([{ date: '2026-10-01', mean: 5.75 }]);
  });
});
