import { describe, it, expect } from 'vitest';
import {
  officialKey, officialId, parseOfficial, fromRow, mergeOfficial, unsyncedOfficial,
  officialFor, storedOfficial, termWeight, gpaHistory, cumulativeGpa,
} from './gpaOfficial.js';

// StudyDesk#352 — GPA history and the official (report-card) GPA.

const course = (id, schoolYear, semester, credits = 1) => ({
  id, name: id, schoolYear, semester, credits, archivedAt: '2026-06-01T00:00:00Z',
});
const grade = (subjectId, value) => ({ id: `g-${subjectId}-${value}`, subjectId, grade: value, weight: 1 });
const entry = (scope, schoolYear, period, value, extra = {}) => ({
  scope, schoolYear, period, value, gradeMode: 'ib', inCumulative: true, updatedAt: '2026-12-01T00:00:00Z', ...extra,
});

// Two school years; 2024-25 has two periods, 2025-26 one.
const courses = {
  a: course('a', '2024-25', 'P1', 2),
  b: course('b', '2024-25', 'P1', 1),
  c: course('c', '2024-25', 'P2', 1),
  d: course('d', '2025-26', 'P1', 1),
  live: { id: 'live', name: 'live', schoolYear: '2025-26', semester: 'P2', credits: 1 }, // not archived
};
const grades = [grade('a', 6), grade('b', 3), grade('c', 7), grade('d', 4), grade('live', 1)];

describe('officialKey / officialId', () => {
  it('ignores the period on a year and trims labels', () => {
    expect(officialKey('year', ' 2024-25 ', 'P1')).toBe('year|2024-25|');
    expect(officialKey('term', '2024-25', ' P1 ')).toBe('term|2024-25|P1');
  });

  it('is a stable v5-shaped uuid, the same per account and different across accounts', async () => {
    const one = await officialId('user-1', 'term', '2024-25', 'P1');
    expect(one).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await officialId('user-1', 'term', '2024-25', 'P1')).toBe(one);
    expect(await officialId('user-2', 'term', '2024-25', 'P1')).not.toBe(one);
    expect(await officialId('user-1', 'year', '2024-25', '')).not.toBe(one);
  });
});

describe('parseOfficial', () => {
  it("reads any keyboard's digits (2.0.1)", () => {
    for (const s of ['٣٫٥', '۳٫۵', '３.５']) expect(parseOfficial(s)).toBe(3.5);
  });

  it('accepts a decimal comma and rounds to two places', () => {
    expect(parseOfficial('8,756')).toBe(8.76);
    expect(parseOfficial(' 3.5 ')).toBe(3.5);
  });
  it('rejects blanks and non-numbers', () => {
    expect(parseOfficial('')).toBeNull();
    expect(parseOfficial('abc')).toBeNull();
    expect(parseOfficial('1e9')).toBeNull();
  });
});

describe('sync helpers', () => {
  it('maps a server row, keeping a cleared (null) figure', () => {
    expect(fromRow({ scope: 'term', school_year: '2024-25', period: 'P1', official_gpa: '5.25', grade_mode: 'ib', in_cumulative: false, updated_at: 't' }))
      .toEqual({ scope: 'term', schoolYear: '2024-25', period: 'P1', value: 5.25, gradeMode: 'ib', inCumulative: false, updatedAt: 't' });
    expect(fromRow({ scope: 'year', official_gpa: null }).value).toBeNull();
  });

  it('keeps the newer write per key, a clear included', () => {
    const local = [entry('term', 'Y', 'P1', 5, { updatedAt: '2026-12-02' })];
    const pulled = [entry('term', 'Y', 'P1', null, { updatedAt: '2026-12-03' }), entry('year', 'Y', '', 6)];
    const merged = mergeOfficial(local, pulled);
    expect(merged).toHaveLength(2);
    expect(merged.find((e) => e.scope === 'term').value).toBeNull();
  });

  it('pushes what the server lacks or holds older, but not a lone clear', () => {
    const local = [
      entry('term', 'Y', 'P1', 5, { updatedAt: '2026-12-05' }),
      entry('term', 'Y', 'P2', 6, { updatedAt: '2026-12-01' }),
      entry('term', 'Y', 'P3', 7),
      entry('term', 'Y', 'P4', null),
    ];
    const pulled = [entry('term', 'Y', 'P1', 4, { updatedAt: '2026-12-04' }), entry('term', 'Y', 'P2', 6, { updatedAt: '2026-12-02' })];
    expect(unsyncedOfficial(local, pulled).map((e) => e.period)).toEqual(['P1', 'P3']);
  });
});

describe('officialFor / storedOfficial', () => {
  const list = [entry('term', 'Y', 'P1', 9.4, { gradeMode: 'custom' })];
  it('applies only on the scale it was entered on', () => {
    expect(officialFor(list, 'term', 'Y', 'P1', 'custom')?.value).toBe(9.4);
    expect(officialFor(list, 'term', 'Y', 'P1', 'ib')).toBeNull();
    expect(storedOfficial(list, 'term', 'Y', 'P1')?.value).toBe(9.4);
  });
  it('treats a cleared figure as none', () => {
    expect(officialFor([entry('term', 'Y', 'P1', null)], 'term', 'Y', 'P1', 'ib')).toBeNull();
    expect(storedOfficial([entry('term', 'Y', 'P1', null)], 'term', 'Y', 'P1')).toBeNull();
  });
});

describe('termWeight', () => {
  it('sums the credits of graded courses only', () => {
    expect(termWeight([courses.a, courses.b, course('x', 'Y', 'P', 5)], grades)).toBe(3);
  });
  it('leaves out a course whose grades all count for nothing', () => {
    const nothing = [{ ...grade('b', 3), weight: 0 }, { ...grade('c', 7), kind: 'homework' }];
    const list = [courses.a, courses.b, { ...courses.c, kindWeights: { exam: 1, homework: 0 } }];
    expect(termWeight(list, [grade('a', 6), ...nothing])).toBe(2);
  });
  it('counts each graded course as 1 when all are 0-credit', () => {
    expect(termWeight([course('z1', 'Y', 'P', 0), course('z2', 'Y', 'P', 0)], [grade('z1', 5), grade('z2', 6)])).toBe(2);
  });
});

describe('gpaHistory', () => {
  it('groups archived courses only, newest year first, with calculated GPAs', () => {
    const h = gpaHistory(courses, grades, 'ib', null, []);
    expect(h.map((y) => y.schoolYear)).toEqual(['2025-26', '2024-25']);
    const y = h[1];
    expect(y.terms.map((t) => [t.period, t.calc, t.weight])).toEqual([['P1', 5, 3], ['P2', 7, 1]]);
    expect(y.calc).toBe(5.5); // (6·2 + 3 + 7) / 4
    expect(h[0].terms[0].courses.map((c) => c.id)).toEqual(['d']); // `live` is not archived
  });

  it('attaches the official figure that applies on the current scale', () => {
    const h = gpaHistory(courses, grades, 'ib', null, [entry('term', '2024-25', 'P1', 5.5), entry('year', '2025-26', '', 4.5, { gradeMode: 'us' })]);
    expect(h[1].terms[0].official?.value).toBe(5.5);
    expect(h[0].official).toBeNull();
  });
});

describe('cumulativeGpa — the documented rule', () => {
  const calc = (entries) => cumulativeGpa(gpaHistory(courses, grades, 'ib', null, entries));

  it('equals the credit-weighted mean of every past course when nothing is entered', () => {
    // (6·2 + 3 + 7 + 4) / 5
    expect(calc([])).toEqual({ value: 5.2, calculated: 5.2, usesOfficial: false });
  });

  it('uses a term figure in place of that term, weighted by its credits', () => {
    // P1 → 6 (w 3): (6·3 + 7 + 4) / 5
    expect(calc([entry('term', '2024-25', 'P1', 6)])).toEqual({ value: 5.8, calculated: 5.2, usesOfficial: true });
  });

  it('lets a year figure replace its terms, term figures inside included', () => {
    // 2024-25 → 6.5 (w 4), 2025-26 → 4 (w 1): (6.5·4 + 4) / 5
    const r = calc([entry('term', '2024-25', 'P1', 1), entry('year', '2024-25', '', 6.5)]);
    expect(r.value).toBe(6);
    expect(r.usesOfficial).toBe(true);
  });

  it('shows but does not count a figure left out of the cumulative', () => {
    expect(calc([entry('term', '2024-25', 'P1', 6, { inCumulative: false })])).toEqual({ value: 5.2, calculated: 5.2, usesOfficial: false });
  });

  it('ignores a figure entered on another scale', () => {
    expect(calc([entry('year', '2024-25', '', 6.5, { gradeMode: 'us' })]).value).toBe(5.2);
  });

  it('is null with nothing graded', () => {
    expect(cumulativeGpa(gpaHistory({ x: course('x', 'Y', 'P') }, [], 'ib', null, []))).toEqual({ value: null, calculated: null, usesOfficial: false });
  });
});
