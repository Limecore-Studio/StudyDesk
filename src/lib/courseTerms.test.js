import { describe, it, expect } from 'vitest';
import { followTerms, startingSet, termSets } from './courseTerms.js';

const term = (id, level, parentId, startsOn, name = id) => ({ id, level, parentId, startsOn, endsOn: '', name });
const YEAR = [
  term('y', 'year', null, '2026-08-10'),
  term('s1', 'semester', 'y', ''), // takes the year's start
  term('s2', 'semester', 'y', '2027-01-07'),
  term('p1', 'period', 's1', '2026-08-10'), term('p2', 'period', 's1', '2026-10-05'),
  term('p3', 'period', 's2', '2027-01-07'), term('p4', 'period', 's2', '2027-03-15'),
];
const ids = (sets) => sets.map((s) => s.terms.map((x) => x.id).join());

describe('the sets of terms a course can combine (#261)', () => {
  it('a year offers its semesters, all its periods, and each semester its own', () => {
    expect(ids(termSets(YEAR))).toEqual(['s1,s2', 'p1,p2,p3,p4', 'p3,p4', 'p1,p2']);
    expect(termSets(YEAR)[0].terms[0]).toEqual({ id: 's1', name: 's1', from: '2026-08-10' });
  });
  it('needs two terms with different dates, and skips deleted ones', () => {
    expect(termSets([])).toEqual([]);
    expect(termSets(undefined)).toEqual([]);
    expect(termSets([term('y', 'year', null, '2026-08-10'), term('a', 'semester', 'y', ''), term('b', 'semester', 'y', '')])).toEqual([]);
    expect(termSets(YEAR.map((x) => (x.id === 's2' ? { ...x, deletedAt: 'x' } : x))).map((s) => s.key)).toContain('p1,p2');
  });
  it('terms with no year above them are split by date', () => {
    const loose = [['a', '2025-09-01'], ['b', '2026-01-10'], ['c', '2026-09-01'], ['d', '2027-01-10']].map(([id, d]) => term(id, 'semester', null, d));
    expect(ids(termSets(loose))).toEqual(['c,d', 'a,b']);
  });
  it('starts from the set in use, else the newest that has begun', () => {
    const sets = termSets([...YEAR, ...YEAR.map((x) => ({ ...x, id: `n${x.id}`, parentId: x.parentId && `n${x.parentId}`, startsOn: x.startsOn && x.startsOn.replace('2027', '2028').replace('2026', '2027') }))]);
    expect(startingSet(sets, null, '2027-02-01').key).toBe('s1,s2');
    expect(startingSet(sets, [{ id: 'p1' }, { id: 'p2' }], '2027-02-01').key).toBe('p1,p2');
    expect(startingSet([], null, '2027-02-01')).toBeNull();
  });
  it('follows a renamed or moved term, and keeps a deleted one', () => {
    const w = [{ id: 's1', name: 's1', from: '2026-08-10', weight: 1 }, { id: 's2', name: 's2', from: '2027-01-07', weight: 2 }];
    const courses = { c: { id: 'c', termWeights: w }, d: { id: 'd' } };
    expect(followTerms(courses, YEAR)).toEqual([]);
    expect(followTerms(courses, [])).toEqual([]);
    const moved = YEAR.map((x) => (x.id === 's2' ? { ...x, startsOn: '2027-01-11', name: 'Spring' } : x));
    expect(followTerms(courses, moved)).toEqual([{ course: courses.c, termWeights: [w[0], { ...w[1], name: 'Spring', from: '2027-01-11' }] }]);
  });
});
