import { describe, it, expect } from 'vitest';
import { nextUpDay } from './nextUpDay.js';

// E2b (v1.24): Next Up's "nothing due" day. 2026-12-14 is a Monday.
const DAY = '2026-12-14';
const lesson = (id, startsAt, endsAt) => ({ id, termId: 's', weekday: 1, subjectId: 'c1', startsAt, endsAt });
const base = {
  courses: { c1: { id: 'c1', name: 'Physics', color: '#336' } },
  academicTerms: [{ id: 's', level: 'semester', parentId: null, name: 'Autumn', startsOn: '2026-08-31', endsOn: '2026-12-20' }],
  timetableEntries: [lesson('a', '09:00', '10:30'), lesson('b', '12:00', '13:00')],
  exams: [], assignments: [], studySessions: [], plannedSessions: [], commitments: [],
};

describe('Next Up day (E2b)', () => {
  it('lists the day’s lessons and the free windows between them', () => {
    const { lessons, gaps } = nextUpDay(base, DAY, 7 * 60);
    expect(lessons.map((l) => [l.startMin, l.endMin])).toEqual([[540, 630], [720, 780]]);
    // The calendar's own window: an hour before the first lesson to two after
    // the last (Study-until off, as Settings says). Before, between, after.
    expect(gaps).toEqual([{ from: 420, to: 540 }, { from: 630, to: 720 }, { from: 780, to: 900 }]);
  });
  it('starts the free windows at now, rounded up to the quarter hour', () => {
    const { gaps } = nextUpDay(base, DAY, 10 * 60 + 41);
    expect(gaps[0]).toEqual({ from: 645, to: 720 }); // 10:41 → 10:45
    expect(nextUpDay(base, DAY, 23 * 60).gaps).toEqual([]);
  });
  it('honours the Study-until setting, as the calendar does', () => {
    const { gaps } = nextUpDay({ ...base, studyUntil: 22 * 60 }, DAY, 7 * 60);
    expect(gaps.at(-1)).toEqual({ from: 780, to: 1320 });
  });
  it('shows nothing without a timetable or on a break', () => {
    expect(nextUpDay({ ...base, timetableEntries: [] }, DAY, 0)).toEqual({ lessons: [], gaps: [] });
    const breaks = [{ id: 'x', name: 'Winter', startDate: '2026-12-14', endDate: '2027-01-06' }];
    expect(nextUpDay(base, DAY, 0, { breaks })).toEqual({ lessons: [], gaps: [] });
  });
  it('a day with no lessons still lists the free time', () => {
    const { lessons, gaps } = nextUpDay(base, '2026-12-15', 7 * 60);
    expect(lessons).toEqual([]);
    expect(gaps).toEqual([{ from: 480, to: 1200 }]);
  });
});
