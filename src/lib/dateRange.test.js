import { describe, it, expect } from 'vitest';
import { fmtDateRange } from './dates.js';

describe('fmtDateRange (#376)', () => {
  it('formats a term or break range in the locale, never as ISO', () => {
    const s = fmtDateRange('2026-08-12', '2027-06-05', 'en-GB');
    expect(s).toMatch(/12 Aug 2026/);
    expect(s).toMatch(/5 Jun 2027/);
    expect(s).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
  it('gives the start alone for an open end, and nothing without a start', () => {
    expect(fmtDateRange('2026-08-12', '', 'en-GB')).toBe('12 Aug 2026');
    expect(fmtDateRange('', '2027-06-05', 'en-GB')).toBe('');
  });
  it('works in Arabic and Finnish without a raw date', () => {
    for (const loc of ['ar', 'fi']) expect(fmtDateRange('2026-08-12', '2027-06-05', loc)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});
