// GPA + grade-mode helpers. Written to match Nexus's calc so the two apps show
// the same number for the same data. v1.18.1: custom scales and 0-credit
// courses are handled here first; NCC follows in nexus-command-center#160.

import { activeReport, overallReport } from './reportGrade.js';
import { courseAverage } from './courseAverage.js';
import { scaleFor } from './gradeScale.js';
import { convertGrade, courseFigure, scaleOf, shownScale } from './courseScale.js';

/**
 * US percentage → 4.0 grade points (standard letter-grade ladder).
 */
function gradeToPoints(percent) {
  if (percent >= 93) return 4.0;
  if (percent >= 90) return 3.7;
  if (percent >= 87) return 3.3;
  if (percent >= 83) return 3.0;
  if (percent >= 80) return 2.7;
  if (percent >= 77) return 2.3;
  if (percent >= 73) return 2.0;
  if (percent >= 70) return 1.7;
  if (percent >= 67) return 1.3;
  if (percent >= 60) return 1.0;
  return 0;
}

/**
 * Weighted average across courses.
 *   - mode 'us': converts each percent to 4.0 points first, then weights.
 *   - any other mode ('ib', 'custom'): straight weighted mean on the scale's
 *     own numbers, which is right for any "higher is better" scale.
 *
 * v1.18.1 (StudyDesk#147): the straight mean used to be taken only for 'ib',
 * so 'custom' went through the US percent ladder and every grade under 60
 * scored 0 — a Finnish 9 and 8 averaged "0.00".
 *
 * @param {Array<{grade:number, credits:number}>} courses
 * @param {'us'|'ib'|'custom'} mode
 * @returns {number} GPA value, rounded to 2 decimals.
 */
export function calculateGPA(courses, mode = 'ib') {
  if (!courses || courses.length === 0) return 0;
  let totalWeight = courses.reduce((s, c) => s + (Number(c.credits) || 0), 0);
  // Every course at 0 credits (pass/fail only): nothing carries weight, so
  // show the plain mean rather than 0.00.
  if (totalWeight === 0) {
    courses = courses.map((c) => ({ ...c, credits: 1 }));
    totalWeight = courses.length;
  }
  if (mode !== 'us') {
    const sum = courses.reduce((s, c) => s + (Number(c.grade) || 0) * (Number(c.credits) || 0), 0);
    return Math.round((sum / totalWeight) * 100) / 100;
  }
  const sum = courses.reduce(
    (s, c) => s + gradeToPoints(Number(c.grade) || 0) * (Number(c.credits) || 0),
    0,
  );
  return Math.round((sum / totalWeight) * 100) / 100;
}

/**
 * Collapse a subject's multiple grade rows into one effective grade,
 * weighted by per-grade `weight`. If nothing in the subject counts (no
 * grades, or every grade has weight 0), returns null.
 *
 * v2 (StudyDesk#412): with `kindWeights` (the course's weights by kind of
 * grade) the course grade is the kind-weighted mean of the kinds' means
 * (lib/courseAverage.js); without them, or with no grade of a weighted kind, it
 * is the plain weighted mean it always was.
 */
export function subjectEffectiveGrade(grades, kindWeights = null, termWeights = null) {
  // The rules, including "weight 0 does not count", are courseAverage.js.
  return courseAverage(grades, kindWeights, termWeights);
}

/** Credits for the GPA weight. A course with no credits set counts as 1; a
 *  course set to 0 (a pass/fail seminar, PastCourseModal) counts for nothing.
 *  v1.18.1 (StudyDesk#147): `Number(c) || 1` turned that 0 into 1. */
export function gpaCredits(credits) {
  if (credits == null || credits === '') return 1;
  const n = Number(credits);
  return Number.isFinite(n) && n >= 0 ? n : 1;
}

/**
 * v1.19 (#178) — the overall average every screen shows, in one place so the
 * Grades hero, period history and the stats trend cannot disagree.
 *
 * On a custom scale whose report-card rule is on, it is the credit-weighted
 * mean of the subjects' whole report grades (lib/reportGrade.js); otherwise
 * the GPA exactly as before. `projection` is true when a subject is still
 * between two report grades.
 *
 * v2.1 (StudyDesk#225): a course on its own scale takes part with its grade as
 * shown, converted to the account's (lib/courseScale.js).
 */
export function overallAverage(subjects, grades, mode, custom) {
  const scale = scaleFor(mode, custom); // Settings passes the custom scale in every mode
  const report = mode === 'custom' ? activeReport(scale) : null;
  // StudyDesk#442: `value` is null when no grade counts — 0.00 is not an average.
  if (!report) {
    const counted = subjectsWithEffectiveGrades(subjects, grades, scale);
    return { value: counted.length ? calculateGPA(counted, mode) : null, projection: false, report: false };
  }
  const rows = Object.values(subjects)
    .filter((s) => !s.deletedAt)
    .map((s) => {
      const own = (grades || []).filter((g) => g.subjectId === s.id && !g.deletedAt);
      return { report: reportOn(own, s, scale), credits: gpaCredits(s.credits) };
    });
  return { ...overallReport(rows), ...(rows.some((r) => r.report) ? null : { value: null }), report: true };
}

// A course's report grade on the account's report scale: its own, or for a
// course on another scale its converted grade (`whole` stays null while that
// one is between two grades, so the average is still a projection).
function reportOn(own, course, scale) {
  const figure = courseFigure(own, course, scale);
  if (!figure || !course.gradeScale) return figure?.report ?? null;
  const value = convertGrade(figure.value, shownScale(scaleOf(course, scale)), shownScale(scale));
  return { value, whole: figure.report?.between ? null : value };
}

/**
 * Build the per-subject {grade, credits} array the GPA function expects,
 * by collapsing grade rows per subject and discarding subjects with no grades.
 * `scale` is the account's: a course on its own scale is converted to it.
 */
export function subjectsWithEffectiveGrades(subjects, grades, scale) {
  return Object.values(subjects)
    .filter((s) => !s.deletedAt)
    .map((s) => {
      const own = (grades || []).filter((g) => g.subjectId === s.id && !g.deletedAt);
      let eff = subjectEffectiveGrade(own, s.kindWeights, s.termWeights);
      if (eff != null && s.gradeScale && scale) {
        const from = scaleOf(s, scale);
        eff = convertGrade(courseFigure(own, s, scale).value, shownScale(from), scale);
      }
      return eff == null
        ? null
        : { id: s.id, name: s.name, grade: eff, credits: gpaCredits(s.credits) };
    })
    .filter(Boolean);
}
