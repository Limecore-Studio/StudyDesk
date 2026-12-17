import { describe, it, expect } from 'vitest';
import { overallSeries } from './analytics.js';

describe('overallSeries (#377)', () => {
  const state = {
    courses: {
      a: { id: 'a', credits: 2 },
      b: { id: 'b' },
      old: { id: 'old', archivedAt: '2026-06-01', semester: 'Spring', schoolYear: '2025/26' },
      gone: { id: 'gone', deletedAt: 'x' },
    },
    grades: [
      { subjectId: 'a', grade: 4, weight: 1, date: '2026-09-01' },
      { subjectId: 'b', grade: 7, weight: 1, date: '2026-09-01' },
      { subjectId: 'a', grade: 6, weight: 1, date: '2026-10-01' },
      { subjectId: 'old', grade: 5, weight: 1, date: '2026-03-01' },
      { subjectId: 'gone', grade: 1, weight: 1, date: '2026-09-05' },
    ],
  };

  it('puts archived terms first and the current term last, one point per day', () => {
    const s = overallSeries(state);
    expect(s.map((x) => x.key)).toEqual(['2025/26|Spring', 'current']);
    // Each part is bidi-isolated (FSI … PDI) for RTL layouts.
    expect(s[0].label).toBe('\u2068Spring\u2069 \u20682025/26\u2069');
    expect(s[1].label).toBe('');
    expect(s[1].points.map((p) => p.date)).toEqual(['2026-09-01', '2026-10-01']);
  });

  it('weights each course mean by its credits', () => {
    const cur = overallSeries(state)[1].points;
    expect(cur[0].mean).toBeCloseTo((4 * 2 + 7) / 3); // a: 4 (2 cr), b: 7
    expect(cur[1].mean).toBeCloseTo((5 * 2 + 7) / 3); // a's running mean is 5
  });

  it('is empty without grades', () => {
    expect(overallSeries({ courses: {}, grades: [] })).toEqual([]);
  });
});
