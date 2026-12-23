import { beforeEach, afterEach, expect, it, vi } from 'vitest';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
const { setPreferredDayStart } = await import('./studyDay.js');
const { studyHeatmap, studyVsGrades } = await import('./analytics.js');

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 23, 2, 0)); setPreferredDayStart(4); });
afterEach(() => vi.useRealTimers());

// 2.0.1 - Log and the streak filed a night session under the day before,
// Trends under the calendar date.
it('a night session counts for the study day it belongs to', () => {
  const state = {
    studySessions: [{ startedAt: new Date(2026, 11, 23, 1, 0).toISOString(), durationMinutes: 30, subjectId: 'c' }],
    grades: [{ subjectId: 'c', date: '2026-12-22', grade: 9 }],
    courses: { c: { id: 'c', name: 'C' } },
  };
  const heat = studyHeatmap(state);
  expect(heat.end).toBe('2026-12-22');
  expect(heat.cells.at(-1)).toMatchObject({ iso: '2026-12-22', minutes: 30 });
  expect(JSON.stringify(studyVsGrades(state))).toContain('"minutes":30');
});
