import { describe, it, expect } from 'vitest';
import { needsSearch, filterOptions, moveIndex, quickDates, fieldDate, isDirty, stepValue, firstError, pickItem } from './logic.js';

const opts = (n) => Array.from({ length: n }, (_, i) => ({ value: i, label: `Course ${i}` }));

describe('kit logic', () => {
  it('adds search above ten options (B2)', () => {
    expect(needsSearch(opts(10))).toBe(false);
    expect(needsSearch(opts(11))).toBe(true);
    expect(needsSearch(undefined)).toBe(false);
  });

  it('filters by every word, ignoring case and accents', () => {
    const o = [{ label: 'Économie' }, { label: 'Deutsch' }, { label: 'Musik Theorie' }];
    expect(filterOptions(o, 'econ').map((x) => x.label)).toEqual(['Économie']);
    expect(filterOptions(o, 'theorie MUS').map((x) => x.label)).toEqual(['Musik Theorie']);
    expect(filterOptions(o, '  ')).toBe(o);
  });

  it('moves through a menu with wrap-around, skipping disabled items', () => {
    const items = [{}, { disabled: true }, {}];
    expect(moveIndex(items, -1, 'ArrowDown')).toBe(0);
    expect(moveIndex(items, 0, 'ArrowDown')).toBe(2);
    expect(moveIndex(items, 2, 'ArrowDown')).toBe(0);
    expect(moveIndex(items, 0, 'ArrowUp')).toBe(2);
    expect(moveIndex(items, 2, 'Home')).toBe(0);
    expect(moveIndex(items, 0, 'End')).toBe(2);
    expect(moveIndex(items, 0, 'a')).toBe(0);
    expect(moveIndex([{ disabled: true }], -1, 'ArrowDown')).toBe(-1);
  });

  it('gives today, tomorrow and a week out as quick dates', () => {
    expect(quickDates('2026-12-31').map((q) => q.value)).toEqual(['2026-12-31', '2027-01-01', '2027-01-07']);
  });

  it('shows the year only when it is not this year', () => {
    const now = new Date(2026, 11, 11);
    expect(fieldDate('2026-12-18', 'en-GB', now)).toBe('Fri 18 Dec');
    expect(fieldDate('2027-01-05', 'en-GB', now)).toMatch(/2027/);
    expect(fieldDate('', 'en-GB', now)).toBe('');
  });

  it('detects unsaved changes, treating undefined as empty', () => {
    expect(isDirty({ a: 1, b: undefined }, { a: 1 })).toBe(false);
    expect(isDirty({ a: 1, tags: ['x'] }, { a: 1, tags: ['x'] })).toBe(false);
    expect(isDirty({ a: 1 }, { a: 2 })).toBe(true);
    expect(isDirty({ a: 1 }, { a: 1, note: 'hi' })).toBe(true);
  });

  it('clamps a stepper and reports its bounds', () => {
    expect(stepValue(5, 1, 1, 5)).toEqual({ value: 5, atMin: false, atMax: true });
    expect(stepValue(2, -1, 1, 5)).toEqual({ value: 1, atMin: true, atMax: false });
    expect(stepValue('', 1, 0, 3).value).toBe(1);
  });

  it('finds the first field with an error in form order', () => {
    expect(firstError({ title: '', date: 'Pick a date', course: 'Pick a course' }, ['title', 'course', 'date'])).toBe('course');
    expect(firstError({})).toBe(null);
  });
});

describe('pickItem (menu)', () => {
  it('closes the menu and refocuses the anchor before running the action', () => {
    const log = [];
    const close = () => log.push('close');
    expect(pickItem({ onSelect: () => log.push('action') }, close)).toBe(true);
    expect(log).toEqual(['close', 'action']);
  });
  it('does nothing for a disabled or missing item', () => {
    const log = [];
    expect(pickItem({ disabled: true, onSelect: () => log.push('action') }, () => log.push('close'))).toBe(false);
    expect(pickItem(undefined, () => log.push('close'))).toBe(false);
    expect(log).toEqual([]);
  });
});
