// StudyDesk#261 — which terms a course's grades can be combined from, taken
// from the terms set up in the timetable. The maths is courseAverage.js
// (rule 6); this only makes and refreshes the list it works on.

import { cleanTermWeights } from './courseAverage.js';
import { ancestry, levelRank, resolveTermRange, termIndex } from './timetable.js';
import { addDays } from './dates.js';

const YEAR = 330; // days: terms that start further apart are not one year's

/** The sets of terms a course can combine, `[{ key, terms: [{ id, name, from }] }]`:
 *  each school year's semesters (or trimesters), all its periods, and each
 *  semester's own periods. A set needs two terms with different start dates.
 *  Sets that run through a whole year come first, then the newest. */
export function termSets(terms) {
  const byId = termIndex(terms);
  const groups = new Map();
  const add = (parentId, level, item) => {
    const key = `${parentId}|${level}`;
    groups.set(key, [...(groups.get(key) || []), item]);
  };
  for (const term of byId.values()) {
    const { from } = resolveTermRange(term, byId);
    if (!from || term.level === 'year') continue;
    const item = { id: term.id, name: term.name || '', from };
    // Under its parent, and under every term further up. Terms with nothing
    // above them share one group, split into years below.
    const above = ancestry(term, byId).slice(1);
    if (!above.length) add('', term.level, item);
    for (const x of above) add(x.id, term.level, item);
  }
  const sets = new Map();
  for (const [key, list] of groups) {
    const [parentId, level] = key.split('|');
    const whole = !parentId || byId.get(parentId).level === 'year';
    const runs = [];
    for (const term of list.sort((a, b) => a.from.localeCompare(b.from))) {
      const run = runs.at(-1);
      if (!run || (!parentId && term.from > addDays(run[0].from, YEAR))) runs.push([term]);
      else run.push(term);
    }
    for (const run of runs) {
      if (new Set(run.map((x) => x.from)).size < 2) continue;
      const id = run.map((x) => x.id).join();
      if (!sets.has(id) || whole) sets.set(id, { key: id, terms: run, whole, rank: levelRank(level) });
    }
  }
  return [...sets.values()]
    .sort((a, b) => (b.whole - a.whole) || b.terms[0].from.localeCompare(a.terms[0].from) || a.rank - b.rank)
    .map(({ key, terms: run }) => ({ key, terms: run }));
}

/** The set to start from: the one the course uses, else the first that has
 *  begun by `today` (the date of its latest grade works for a past course). */
export function startingSet(sets, termWeights, today) {
  const used = (termWeights || []).map((w) => w.id).join();
  return sets.find((s) => s.key === used) || sets.find((s) => s.terms[0].from <= today) || sets[0] || null;
}

/** The courses whose saved terms no longer match the timetable's names and
 *  dates, as [{ course, termWeights }]. A deleted term keeps what was saved. */
export function followTerms(courses, terms) {
  const byId = termIndex(terms);
  const out = [];
  for (const course of Object.values(courses || {})) {
    if (!course || course.deletedAt || !course.termWeights) continue;
    const next = cleanTermWeights(course.termWeights.map((w) => {
      const term = byId.get(w.id);
      const from = term && resolveTermRange(term, byId).from;
      return from ? { ...w, name: term.name || '', from } : w;
    }));
    if (next && JSON.stringify(next) !== JSON.stringify(course.termWeights)) out.push({ course, termWeights: next });
  }
  return out;
}
