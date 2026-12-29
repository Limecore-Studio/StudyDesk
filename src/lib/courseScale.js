// StudyDesk#225 (v2.1) — courses on different grade scales in one average.
//
// ── NCC PORTS THIS FILE (src/lib/courseScale.ts) with the same tests. ──────
//
// A course may have its own scale (`subjects.grade_scale`, the same shape as
// the account's custom scale); without one it uses the account's. The course's
// own average is always worked out and shown on its own scale. Only a number
// that mixes courses (the overall average, GPA history, the trends) converts,
// to the account's scale, in this way:
//
//   the worst grade becomes the worst, the pass mark the pass mark, the best
//   the best, and everything between is spread evenly.
//
// Anchoring the pass mark is the point: a Finnish 5 (pass, on 4-10) has to be
// an IB 4 (pass), not the 2 that a plain percentage of the range gives. It is
// a convention, not an official equivalence, and the screens say so. A scale
// whose pass mark is one of its ends has no middle, so there the percentage of
// the range is used. A grade outside its scale counts as the nearest end.

import { activeReport, bandOf, subjectReport } from './reportGrade.js';
import { courseAverage } from './courseAverage.js';
import { cleanCourseScale } from './gradeScale.js';

const ends = (s) => (s.direction === 'down' ? [s.max, s.min] : [s.min, s.max]);
const same = (a, b) => ['min', 'max', 'passMark', 'direction'].every((k) => a[k] === b[k]);

/** `value` on scale `from`, as the matching value on scale `to`. */
export function convertGrade(value, from, to) {
  if (same(from, to)) return value;
  const v = Math.min(from.max, Math.max(from.min, value));
  const [w0, b0] = ends(from);
  const [w1, b1] = ends(to);
  const middle = [[from, w0, b0], [to, w1, b1]].every(([s, w, b]) => s.passMark !== w && s.passMark !== b);
  if (!middle) return w1 + ((v - w0) / (b0 - w0)) * (b1 - w1);
  const passed = (v - from.passMark) / (b0 - from.passMark);
  if (passed >= 0) return to.passMark + passed * (b1 - to.passMark);
  return w1 + ((v - w0) / (from.passMark - w0)) * (to.passMark - w1);
}

/** The scale a course's grade is shown on: the scale itself, or the report
 *  grades (1-6) when its report rule is on. */
export function shownScale(scale) {
  const report = activeReport(scale);
  if (!report) return scale;
  const min = Math.min(report.best, report.worst);
  const max = Math.max(report.best, report.worst);
  return { min, max, passMark: bandOf(scale.passMark, report) ?? report.worst, direction: report.best <= report.worst ? 'down' : 'up' };
}

/** The scale this course's grades are on. */
export const scaleOf = (course, accountScale) => cleanCourseScale(course?.gradeScale) ?? accountScale;

/** A course's grade as shown: { value, report } on shownScale(scaleOf(...)), or
 *  null when nothing counts. `report` is its report grade when there is one. */
export function courseFigure(grades, course, accountScale) {
  const rule = activeReport(scaleOf(course, accountScale));
  if (rule) {
    const report = subjectReport(grades, rule, course?.kindWeights, course?.termWeights);
    return report && { value: report.whole ?? report.value, report };
  }
  const value = courseAverage(grades, course?.kindWeights, course?.termWeights);
  return value === null ? null : { value, report: null };
}
