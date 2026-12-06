import { describe, it, expect, vi, beforeEach } from 'vitest';

// StudyDesk#341 — units and decimals follow the app's language.
const h = vi.hoisted(() => ({ loc: 'en' }));
vi.mock('./dates.js', () => ({ formatLocale: () => h.loc }));
const u = await import('./units.js');

beforeEach(() => { h.loc = 'en'; });
const norm = (s) => s.replace(/\s/g, ' ');

describe('units (#341)', () => {
  it('English keeps the compact forms the views used before', () => {
    expect(u.fmtHours(90)).toBe('1.5h');
    expect(u.fmtMins(25)).toBe('25m');
    expect(u.fmtDuration(95)).toBe('1h 35m');
    expect(u.fmtDuration(120)).toBe('2h');
    expect(u.fmtDuration(40)).toBe('40m');
    expect(u.fmtNum(3.7, 2)).toBe('3.70');
    expect(u.fmtNumTrim(2.5)).toBe('2.5');
  });
  it('Finnish and German get their own separator and unit', () => {
    h.loc = 'fi';
    expect(norm(u.fmtHours(90))).toMatch(/^1,5\s?t$/);
    expect(u.fmtNum(3.7, 2)).toBe('3,70');
    h.loc = 'de';
    expect(norm(u.fmtMins(25))).toBe('25 Min.');
    expect(u.fmtNum(3.7, 2)).toBe('3,70');
  });
  it('sizes', () => {
    expect(norm(u.fmtBytes(340 * 1024))).toBe('340 kB');
    expect(norm(u.fmtBytes(1.25 * 1024 * 1024))).toBe('1.3 MB');
  });
  it('an unusable locale falls back instead of throwing', () => {
    h.loc = undefined;
    expect(() => u.fmtHours(60)).not.toThrow();
  });
});
