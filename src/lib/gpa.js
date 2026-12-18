// GPA + grade-mode helpers. Written to match Nexus's calc so the two apps show
// the same number for the same data. v1.18.1: custom scales and 0-credit
// courses are handled here first; NCC follows in nexus-command-center#160.

import { activeReport, overallReport, subjectReport } from './reportGrade.js';
import { gradeByKind } from './gradeKinds.js';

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
 * weighted by per-grade `weight`. If a subject has no grades, returns null.
 *
 * v2 (StudyDesk#412): with `kindWeights` (the course's weights by kind of
 * grade) the course grade is the kind-weighted mean of the kinds' means
 * (lib/gradeKinds.js); without them, or with no grade of a weighted kind, it
 * is the plain weighted mean it always was.
 */
export function subjectEffectiveGrade(grades, kindWeights = null) {
  const live = (grades || []).filter((g) => !g.deletedAt);
  if (live.length === 0) return null;
  if (kindWeights) {
    const k = gradeByKind(live, kindWeights);
    if (k.used) return k.value;
  }
  const totalW = live.reduce((s, g) => s + (Number(g.weight) || 0), 0);
  if (totalW === 0) {
    // Equal-weight fallback: simple mean.
    const sum = live.reduce((s, g) => s + (Number(g.grade) || 0), 0);
    return sum / live.length;
  }
  const sum = live.reduce((s, g) => s + (Number(g.grade) || 0) * (Number(g.weight) || 0), 0);
  return sum / totalW;
}

/** Credits for the GPA weight. A course with no credits set counts as 1; a
 *  course set to 0 (a pass/fail seminar, PastCourseModal) counts for nothing.
 *  v1.18.1 (StudyDesk#147): `Number(c) || 1` turned that 0 into 1. */
function gpaCredits(credits) {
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
 */
export function overallAverage(subjects, grades, mode, scale) {
  const report = mode === 'custom' ? activeReport(scale) : null;
  if (!report) {
    return { value: calculateGPA(subjectsWithEffectiveGrades(subjects, grades), mode), projection: false, report: false };
  }
  const rows = Object.values(subjects)
    .filter((s) => !s.deletedAt)
    .map((s) => ({
      report: subjectReport((grades || []).filter((g) => g.subjectId === s.id && !g.deletedAt), report, s.kindWeights),
      credits: gpaCredits(s.credits),
    }));
  return { ...overallReport(rows), report: true };
}

/**
 * Build the per-subject {grade, credits} array the GPA function expects,
 * by collapsing grade rows per subject and discarding subjects with no grades.
 */
export function subjectsWithEffectiveGrades(subjects, grades) {
  return Object.values(subjects)
    .filter((s) => !s.deletedAt)
    .map((s) => {
      const own = (grades || []).filter((g) => g.subjectId === s.id && !g.deletedAt);
      const eff = subjectEffectiveGrade(own, s.kindWeights);
      return eff == null
        ? null
        : { id: s.id, name: s.name, grade: eff, credits: gpaCredits(s.credits) };
    })
    .filter(Boolean);
}
