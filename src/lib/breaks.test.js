import { describe, it, expect } from 'vitest';
import {
  liveBreaks, breakOn, breakDays, breakLength, breakProblem, rowsOutsideBreaks,
  breakAwareStreak, fromRow, mergeBreaks, unsyncedBreaks,
} from './breaks.js';
import { shiftDayKey } from './studyDay.js';
import { layoutBands, revisionWindowsOn } from './calendar.js';

// StudyDesk#365 — holidays and breaks.

const brk = (id, startDate, endDate, extra = {}) => ({ id, name: id, startDate, endDate, termId: null, updatedAt: '2026-12-01T00:00:00Z', deletedAt: null, ...extra });
const summer = brk('summer', '2026-06-01', '2026-08-09');
const autumn = brk('autumn', '2026-10-19', '2026-10-23');
const gone = brk('gone', '2026-12-21', '2027-01-06', { deletedAt: '2026-12-02T00:00:00Z' });

describe('lookups', () => {
  it('lists live breaks in date order', () => {
    expect(liveBreaks([autumn, gone, summer]).map((b) => b.id)).toEqual(['summer', 'autumn']);
  });
  it('covers both ends and nothing outside, and ignores tombstones', () => {
    expect(breakOn([summer], '2026-06-01')?.id).toBe('summer');
    expect(breakOn([summer], '2026-08-09')?.id).toBe('summer');
    expect(breakOn([summer], '2026-08-10')).toBeNull();
    expect(breakOn([gone], '2026-12-24')).toBeNull();
    const on = breakDays([summer, autumn, gone]);
    expect(on('2026-10-21')).toBe(true);
    expect(on('2026-12-24')).toBe(false);
  });
  it('counts days inclusively, across a month and a DST change', () => {
    expect(breakLength(brk('x', '2026-10-24', '2026-10-26'))).toBe(3);
    expect(breakLength(brk('x', '2026-03-28', '2026-03-30'))).toBe(3);
    expect(breakLength(brk('x', '2026-05-01', '2026-05-01'))).toBe(1);
  });
});

describe('breakProblem — mirrors the table checks', () => {
  it('accepts a good draft, a one-day break and a full year', () => {
    expect(breakProblem({ name: 'Summer', startDate: '2026-06-01', endDate: '2026-08-09' })).toBeNull();
    expect(breakProblem({ name: 'Day off', startDate: '2026-05-01', endDate: '2026-05-01' })).toBeNull();
    expect(breakProblem({ name: 'Gap year', startDate: '2026-01-01', endDate: '2027-01-02' })).toBeNull();
  });
  it('names what is wrong', () => {
    expect(breakProblem({ name: '  ', startDate: '2026-06-01', endDate: '2026-06-02' })).toBe('name');
    expect(breakProblem({ name: 'x'.repeat(81), startDate: '2026-06-01', endDate: '2026-06-02' })).toBe('name');
    expect(breakProblem({ name: 'x', startDate: '', endDate: '2026-06-02' })).toBe('dates');
    expect(breakProblem({ name: 'x', startDate: '2026-06-02', endDate: '2026-06-01' })).toBe('order');
    expect(breakProblem({ name: 'x', startDate: '2026-01-01', endDate: '2027-01-03' })).toBe('long');
  });
});

describe('attendance', () => {
  it('drops marks on break days, whatever they say', () => {
    const rows = [
      { id: 1, date: '2026-10-16', status: 'present' },
      { id: 2, date: '2026-10-19', status: 'absent' },
      { id: 3, date: '2026-10-23', status: 'present' },
      { id: 4, date: '2026-10-26', status: 'absent' },
    ];
    expect(rowsOutsideBreaks(rows, [autumn]).map((r) => r.id)).toEqual([1, 4]);
  });
});

describe('breakAwareStreak', () => {
  const run = (studied, today, breaks = []) => breakAwareStreak(new Set(studied), today, shiftDayKey, breakDays(breaks));

  it('is the old streak with no breaks', () => {
    expect(run(['2026-12-06', '2026-12-07', '2026-12-08'], '2026-12-08').count).toBe(3);
    // Nothing today yet: still alive from yesterday.
    expect(run(['2026-12-06', '2026-12-07'], '2026-12-08').count).toBe(2);
    // A gap ends it.
    expect(run(['2026-12-05', '2026-12-07'], '2026-12-08').count).toBe(1);
  });

  it('steps over break days without counting them', () => {
    // Autumn holiday: Saturday to the next Sunday.
    const half = brk('half', '2026-10-17', '2026-10-25');
    const r = run(['2026-10-16', '2026-10-26'], '2026-10-26', [half]);
    expect(r.count).toBe(2);
    // Days 0..13 back from today: the break days are marked as rest.
    expect(r.last14.filter((d) => d.rest)).toHaveLength(9);
    expect(r.last14.at(-1)).toEqual({ on: true, rest: false });
  });

  it('counts a day studied during a break, and keeps the streak alive into one', () => {
    const half = brk('half', '2026-10-17', '2026-10-25');
    expect(run(['2026-10-16', '2026-10-20'], '2026-10-23', [half]).count).toBe(2);
    // Without the break the weekend gap would have ended it.
    expect(run(['2026-10-16', '2026-10-20'], '2026-10-23').count).toBe(0);
  });

  it('does not invent a streak out of breaks alone', () => {
    expect(run([], '2026-07-01', [summer]).count).toBe(0);
  });
});

describe('sync helpers', () => {
  it('maps a row', () => {
    expect(fromRow({ id: 'a', name: 'Summer', start_date: '2026-06-01', end_date: '2026-08-09', term_id: null, updated_at: 't', deleted_at: null }))
      .toEqual({ id: 'a', name: 'Summer', startDate: '2026-06-01', endDate: '2026-08-09', termId: null, updatedAt: 't', deletedAt: null });
  });
  it('keeps the newer write, a tombstone included', () => {
    const local = [brk('a', '2026-06-01', '2026-06-02', { updatedAt: '2026-12-02' })];
    const pulled = [brk('a', '2026-06-01', '2026-06-02', { updatedAt: '2026-12-03', deletedAt: '2026-12-03' })];
    expect(mergeBreaks(local, pulled)[0].deletedAt).toBe('2026-12-03');
  });
  it('pushes what the server lacks or holds older, but not a delete it never saw', () => {
    const local = [
      brk('new', '2026-06-01', '2026-06-02'),
      brk('newer', '2026-06-01', '2026-06-02', { updatedAt: '2026-12-05' }),
      brk('same', '2026-06-01', '2026-06-02', { updatedAt: '2026-12-01' }),
      brk('local-only-delete', '2026-06-01', '2026-06-02', { deletedAt: '2026-12-01' }),
    ];
    const pulled = [
      brk('newer', '2026-06-01', '2026-06-02', { updatedAt: '2026-12-04' }),
      brk('same', '2026-06-01', '2026-06-02', { updatedAt: '2026-12-01' }),
    ];
    expect(unsyncedBreaks(local, pulled).map((b) => b.id)).toEqual(['new', 'newer']);
  });
});

describe('calendar bands', () => {
  const row = ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25'].map((iso) => ({ iso }));
  const revision = { id: 'ex', title: 'Maths', from: '2026-10-19', to: '2026-10-21', examDate: '2026-10-22' };
  const half = { id: 'break:half', kind: 'break', title: 'Half term', from: '2026-10-21', to: '2026-10-25' };

  it('puts a break in the top lane, before an earlier exam window', () => {
    const laid = layoutBands([revision, half], row);
    expect(laid.segments.find((s) => s.band.kind === 'break').lane).toBe(0);
    expect(laid.segments.find((s) => s.band.id === 'ex').lane).toBe(1);
  });
  it('does not list a break as a revision window', () => {
    expect(revisionWindowsOn([revision, half], '2026-10-21').map((w) => w.id)).toEqual(['ex']);
  });
});
