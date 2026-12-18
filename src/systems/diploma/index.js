// The final-diploma calculators (StudyDesk#413). A school system's definition
// has `diploma: { engine, params }`; the engine is the arithmetic, the params
// are the rules as data with their sources. A new system with an existing
// kind of calculator needs a JSON file only; a new kind needs one file here.
import * as dia900 from './dia900.js';
import * as ib45 from './ib45.js';
import * as gpa from './gpa.js';
import * as tariff from './tariff.js';

export const ENGINES = Object.freeze({ dia900, ib45, gpa, tariff });

export function engineFor(system) {
  const d = system?.diploma;
  return d && ENGINES[d.engine] ? { id: d.engine, engine: ENGINES[d.engine], params: d.params } : null;
}

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** Problems with a definition's diploma block, as readable strings. */
export function validateDiploma(d) {
  const bad = [];
  if (d == null) return bad;
  const need = (ok, msg) => { if (!ok) bad.push(`diploma: ${msg}`); };
  need(typeof d === 'object' && ENGINES[d.engine], `engine must be one of ${Object.keys(ENGINES).join(', ')}`);
  const p = d?.params;
  need(p && typeof p === 'object', 'params are required');
  if (!ENGINES[d?.engine] || !p) return bad;
  if (d.engine === 'dia900') {
    for (const k of ['halfYears', 'minTotal', 'minQ', 'minA', 'totalMax']) need(Number.isInteger(p[k]) && p[k] > 0, `${k} must be a whole number above 0`);
    need(p.q && num(p.q.minPoints) && num(p.q.minCount) && num(p.q.minSum) && Number.isInteger(p.q.factorNum), 'q needs minPoints, minCount, minSum, factorNum');
    need(p.exams && p.exams.count > 0 && p.exams.factor > 0 && p.exams.minExams <= p.exams.count, 'exams: count, factor, minExams, minCore, minPoints, minSum');
    need(p.note && p.note.step > 0 && p.note.best < p.note.worst, 'note: offset, step, best, worst (tenths)');
    need(Array.isArray(p.targets) && p.targets.every(num), 'targets must be a list of tenths');
  } else if (d.engine === 'ib45') {
    need(Number.isInteger(p.subjects) && Number.isInteger(p.totalMax), 'subjects and totalMax');
    need(p.coreMatrix && Object.keys(p.coreMatrix).length > 0, 'coreMatrix');
    need(p.rules && num(p.rules.minTotal), 'rules');
  } else if (d.engine === 'gpa') {
    need(Array.isArray(p.ladder) && p.ladder.every((s) => num(s.min) && num(s.points)), 'ladder');
    need(Array.isArray(p.levels) && p.levels.length > 0 && p.levels.every((l) => l.id && num(l.bonus)), 'levels');
  } else if (d.engine === 'tariff') {
    need(p.points && Object.values(p.points).every(num), 'points per grade');
    need(Array.isArray(p.grades) && p.grades.every((g) => num(p.points[g])), 'grades must all have points');
  }
  return bad;
}
