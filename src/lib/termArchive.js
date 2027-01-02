// StudyDesk#351 — archive a term at whatever level the schedule has.
//
// Archiving used to work only by a course's "Period / Jakso" tag (the
// `semester` column): Grades offered "Archive semester" per tag and nothing for
// courses without one. A student whose half-year terms have no jaksot leaves
// that field empty, so their courses sat in "(no semester)" with no way into
// the archive, and Period history had nothing to show.
//
// The schedule already knows the real structure: `academic_terms` is a
// School year > Semester > Period tree, and a schedule attaches at any level.
// So the archive now starts from a TERM. This file decides, without any schema
// change:
//   - which terms can be archived (every live term, plus school-year tags that
//     courses carry but no year term matches, for users without a term tree);
//   - which active courses belong to a term (pre-ticked; the user decides);
//   - what each course's tags become, so Period history files it under that
//     term: an empty Period tag takes the term's name, an empty School year
//     tag takes the year's. A tag the user already set is never overwritten.
//
// Pure: GradesView dispatches and queues.

import { termIndex, ancestry, descendantTermIds, flattenTerms } from './timetable.js';
import { iso } from './bidi.js';

const norm = (s) => String(s ?? '').trim().toLocaleLowerCase();

/** The year term above `term` (or `term` itself), or null. */
function yearOf(term, byId) {
  return ancestry(term, byId).find((t) => t.level === 'year') || null;
}

/**
 * Everything the user can archive, in tree order.
 * `{ key, level, name, depth, termId?, yearName }`. A school-year tag with no
 * matching year term is offered as a level-'year' option keyed `year:<tag>`.
 */
export function archiveOptions(terms, courses) {
  const live = (terms || []).filter((t) => t && !t.deletedAt);
  const byId = termIndex(live);
  const out = flattenTerms(live).map(({ term, depth }) => ({
    key: `term:${term.id}`,
    termId: term.id,
    level: term.level,
    name: term.name || '',
    depth,
    yearName: yearOf(term, byId)?.name || null,
  }));
  const yearTerms = new Set(live.filter((t) => t.level === 'year').map((t) => norm(t.name)));
  const tags = new Map();
  for (const c of Object.values(courses || {})) {
    if (!c || c.deletedAt || c.archivedAt || !c.schoolYear) continue;
    if (!yearTerms.has(norm(c.schoolYear))) tags.set(norm(c.schoolYear), c.schoolYear.trim());
  }
  for (const name of [...tags.values()].sort((a, b) => b.localeCompare(a))) {
    out.push({ key: `year:${name}`, level: 'year', name, depth: 0, yearName: name });
  }
  return out;
}

/**
 * Ids of the active courses that belong to `option`. A course belongs when:
 *   1. its Period tag names this term or a term inside it (and its School
 *      year tag, if any, is this term's year), or
 *   2. it has lessons, and every one of them is in this term or inside it, or
 *   3. the option is a school year and the course's School year tag is it.
 * A course with lessons in a sibling term (a year-long course seen from one
 * semester) is not pre-ticked: archiving it would hide a course still running.
 */
export function termMembers(option, { courses, terms, entries }) {
  const active = Object.values(courses || {}).filter((c) => c && !c.deletedAt && !c.archivedAt);
  const ids = new Set();
  if (!option) return ids;
  if (!option.termId) {
    for (const c of active) if (norm(c.schoolYear) === norm(option.name)) ids.add(c.id);
    return ids;
  }
  const live = (terms || []).filter((t) => t && !t.deletedAt);
  const byId = termIndex(live);
  const inside = new Set([option.termId, ...descendantTermIds(live, option.termId)]);
  const names = new Set([...inside].map((id) => norm(byId.get(id)?.name)).filter(Boolean));
  const year = norm(option.yearName);
  const lessons = new Map();
  for (const e of entries || []) {
    if (!e || e.deletedAt || !e.subjectId) continue;
    if (!lessons.has(e.subjectId)) lessons.set(e.subjectId, []);
    lessons.get(e.subjectId).push(e.termId);
  }
  for (const c of active) {
    const sameYear = !c.schoolYear || !year || norm(c.schoolYear) === year;
    if (option.level === 'year' && norm(c.schoolYear) === norm(option.name)) ids.add(c.id);
    else if (option.level !== 'year' && c.semester && sameYear && names.has(norm(c.semester))) ids.add(c.id);
    else if (lessons.get(c.id)?.length && sameYear && lessons.get(c.id).every((t) => inside.has(t))) ids.add(c.id);
  }
  return ids;
}

/**
 * The tags a course should carry once archived under `option`, or null when
 * they already do. Fills only empty tags: a year fills School year; a
 * semester or period fills Period with its own name and School year with its
 * year's.
 */
export function archiveTags(option, course) {
  if (!option || !course) return null;
  const semester = course.semester || (option.level === 'year' ? null : option.name || null);
  const schoolYear = course.schoolYear || option.yearName || null;
  if ((semester || null) === (course.semester || null) && (schoolYear || null) === (course.schoolYear || null)) return null;
  return { semester, schoolYear };
}

/**
 * Archived courses grouped the way Grades lists them: by School year and
 * Period together, so "Jakso 1" of two different years are two groups and a
 * restore brings back only the one the user pressed. `[key, label parts,
 * courses]`, newest year first.
 */
export function archivedGroups(courses) {
  const groups = new Map();
  for (const c of Object.values(courses || {})) {
    if (!c || c.deletedAt || !c.archivedAt) continue;
    const key = `${c.schoolYear || ''}::${c.semester || ''}`;
    if (!groups.has(key)) groups.set(key, { key, semester: c.semester || null, schoolYear: c.schoolYear || null, courses: [] });
    groups.get(key).courses.push(c);
  }
  return [...groups.values()].sort((a, b) => {
    if (!a.schoolYear !== !b.schoolYear) return a.schoolYear ? -1 : 1;
    return (b.schoolYear || '').localeCompare(a.schoolYear || '') || (a.semester || '￿').localeCompare(b.semester || '￿');
  });
}

/** What a group from `archivedGroups` is called: "Period · School year". */
export const archivedGroupLabel = (g, t) => [g.semester || (g.schoolYear ? t('archive.wholeYear') : t('gv.noSemester')), g.schoolYear]
  .filter(Boolean).map(iso).join(' · ');

/** Open assignments and exams of the courses in `ids`: what archiving them
 *  takes out of Plan's course list. */
export function openWork(ids, assignments, exams) {
  const set = new Set(ids);
  const count = (list) => (list || []).filter((x) => !x.done && !x.deletedAt && set.has(x.courseId)).length;
  return { assignments: count(assignments), exams: count(exams) };
}

/** The sentence about that work, or '' when nothing is open. */
export function openWorkText(t, { assignments, exams }) {
  const a = assignments ? t('archive.openAsgns', { count: assignments }) : '';
  const b = exams ? t('archive.openExams', { count: exams }) : '';
  const work = a && b ? t('archive.openBoth', { a, b }) : a || b;
  return work ? t('archive.openWork', { work }) : '';
}
