import { describe, it, expect } from 'vitest';
import { overallAverage } from '../../lib/gpa.js';
import { draftShare } from '../../lib/gradeWeight.js';
import { overallSeries } from '../../lib/analytics.js';
import { draftFrom } from './kindDraft.js';

// StudyDesk#442 — the numbers next to the average agree with it.
const course = (id, extra = {}) => ({ id, name: id, credits: 1, ...extra });
const grade = (id, subjectId, value, extra = {}) => ({ id, subjectId, grade: value, weight: 1, date: '2026-12-01', ...extra });

describe('grade figures', () => {
  it('has no overall average when no grade counts', () => {
    const report = { enabled: true, method: 'convertThenAverage', bands: [{ min: 1, max: 15, grade: 1 }], best: 1, worst: 6 };
    const courses = { a: course('a') };
    const none = [grade('g', 'a', 6, { weight: 0 })];
    expect(overallAverage(courses, none, 'ib', { min: 1, max: 7 }).value).toBeNull();
    expect(overallAverage(courses, none, 'custom', { min: 0, max: 15, report }).value).toBeNull();
  });

  it('shows a new grade’s share with the weights by kind', () => {
    const siblings = [grade('1', 'a', 2, { kind: 'exam' }), grade('2', 'a', 3, { kind: 'exam' })];
    expect(draftShare(1, siblings, 'test', { exam: 50, test: 50 })).toBe(0.5);
    expect(draftShare(1, siblings, null, null)).toBeCloseTo(1 / 3);
    expect(draftShare(0, [], null, null)).toBeNull();
  });

  it('leaves a 0-credit course out of the trend, as the headline does', () => {
    const state = { courses: { a: course('a', { credits: 0 }), b: course('b', { credits: 3 }) }, grades: [grade('1', 'a', 2), grade('2', 'b', 6)] };
    expect(overallSeries(state)[0].points.at(-1).mean).toBe(6);
    const allZero = { courses: { a: course('a', { credits: 0 }) }, grades: [grade('1', 'a', 2)] };
    expect(overallSeries(allZero)[0].points.at(-1).mean).toBe(2);
  });

  it('keeps a weighted kind the school system does not offer in the form', () => {
    expect(draftFrom({ quiz: 20, exam: 80 }, ['exam', 'test'])).toEqual({ exam: '80', test: '', quiz: '20' });
  });
});
