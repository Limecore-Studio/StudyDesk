// v1.24 polish (B1): the page header's short date, "Thu, 10 Dec".
import { describe, it, expect } from 'vitest';
import { fmtTodayShort, fmtToday } from './dates.js';

describe('fmtTodayShort', () => {
  const d = new Date(2026, 11, 10, 12); // Thursday 10 December 2026

  it('names the day and month in short form, with the day number', () => {
    const s = fmtTodayShort(d);
    expect(s).toMatch(/10/);
    expect(s).toMatch(/Thu/);
    expect(s).toMatch(/Dec/);
    expect(s).not.toMatch(/Thursday|December/);
  });

  it('is shorter than the long form the widget still uses', () => {
    expect(fmtTodayShort(d).length).toBeLessThan(fmtToday(d).length);
  });
});
