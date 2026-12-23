import { describe, it, expect } from 'vitest';
import { archivedTermAverages, deltaVsLastTerm, sparkPoints, creditsDiffer, currentTerm, betterDirection } from './gradesSummary.js';
// Labels isolate each part (FSI … PDI) so a year range keeps its order in RTL.
const plain = (l) => l.split(' ').map((p) => `\u2068${p}\u2069`).join(' ');

const history = [
  { schoolYear: '2025/26', terms: [
    { period: 'Spring', calc: 2.1, courses: [{ archivedAt: '2026-06-10T00:00:00Z' }] },
    { period: 'Autumn', calc: 2.4, courses: [{ archivedAt: '2025-12-20T00:00:00Z' }] },
    { period: 'Empty', calc: null, courses: [{ archivedAt: '2026-07-01T00:00:00Z' }] },
  ] },
];

describe('grades summary (#377)', () => {
  it('lists archived term averages oldest first, skipping terms without grades', () => {
    expect(archivedTermAverages(history).map((t) => t.label)).toEqual(['Autumn 2025/26', 'Spring 2025/26'].map(plain));
    expect(archivedTermAverages([])).toEqual([]);
  });

  it('compares with the newest archived term, in the scale direction', () => {
    const arch = archivedTermAverages(history); // newest: Spring, 2.1
    expect(deltaVsLastTerm(1.98, arch, 'down')).toEqual({ delta: 0.12, better: true, term: plain('Spring 2025/26') });
    expect(deltaVsLastTerm(1.98, arch, 'up').better).toBe(false);
    expect(deltaVsLastTerm(2.1, arch, 'up')).toEqual({ delta: 0, better: null, term: plain('Spring 2025/26') });
    expect(deltaVsLastTerm(2, [], 'up')).toBeNull();
    expect(deltaVsLastTerm(null, arch, 'up')).toBeNull();
  });

  it('draws the sparkline with the better end on top', () => {
    const up = sparkPoints([1, 3], 'up');
    expect(up[1][1]).toBeLessThan(up[0][1]); // 3 is better and higher (smaller y)
    const down = sparkPoints([1, 3], 'down');
    expect(down[0][1]).toBeLessThan(down[1][1]); // 1 is better on a down scale
    expect(sparkPoints([2])).toBeNull();
  });

  it('shows credits only when they differ', () => {
    expect(creditsDiffer([{ credits: 1 }, {}, { credits: null }])).toBe(false);
    expect(creditsDiffer([{ credits: 1 }, { credits: 2 }])).toBe(true);
  });

  it('picks the most specific term covering today', () => {
    const terms = [
      { id: 'y', level: 'year', name: '2026/27', startsOn: '2026-08-01', endsOn: '2027-06-30' },
      { id: 's', level: 'semester', name: 'Autumn 2026', parentId: 'y', startsOn: '2026-08-01', endsOn: '2026-12-31' },
      { id: 'old', level: 'semester', name: 'Gone', parentId: 'y', startsOn: '2026-08-01', endsOn: '2026-12-31', deletedAt: 'x' },
    ];
    expect(currentTerm(terms, '2026-12-11')?.name).toBe('Autumn 2026');
    expect(currentTerm(terms, '2027-03-01')?.name).toBe('2026/27');
    expect(currentTerm([], '2026-12-11')).toBeNull();
  });
});

describe('betterDirection (2.0.1)', () => {
  it('follows the report grades when they are on: 1 is best, whatever the points say', () => {
    const points = { min: 0, max: 15, direction: 'up' };
    expect(betterDirection('custom', points, { best: 1, worst: 6 })).toBe('down');
    expect(betterDirection('custom', points, { best: 10, worst: 4 })).toBe('up');
    expect(betterDirection('custom', points, null)).toBe('up');
    expect(betterDirection('custom', { direction: 'down' }, null)).toBe('down');
    expect(betterDirection('ib', points, null)).toBe('up');
    const older = [{ value: 3, label: 'Spring' }];
    expect(deltaVsLastTerm(1, older, betterDirection('custom', points, { best: 1, worst: 6 }))).toMatchObject({ delta: 2, better: true });
  });
});
