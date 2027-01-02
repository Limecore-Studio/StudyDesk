// StudyDesk#591: the early-access card is asked on the fifth day of use, by the
// user's own date, never during a focus session, and answered once.
import { beforeEach, expect, it, vi } from 'vitest';

const store = new Map();
vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({}), Capacitor: { getPlatform: () => 'web', isNativePlatform: () => false } }));
const { earlyAccessDue, endEarlyAccess } = await import('./earlyAccess.js');
const { daysUsed, noteVisit, endWelcome } = await import('./lastVisit.js');
const { nextUpAsk } = await import('./nextUpAsk.js');

beforeEach(() => { store.clear(); vi.useFakeTimers(); });

// Local time, so this holds in any time zone.
const at = (day, h = 12, m = 0) => vi.setSystemTime(new Date(2027, 0, day, h, m));
const useOn = (...days) => { for (const d of days) { at(d); noteVisit(); } };

it('counts days, not opens, and by the local date', () => {
  at(1, 23, 59); noteVisit(); noteVisit();
  expect(daysUsed()).toBe(1);
  at(2, 0, 1);
  expect(daysUsed()).toBe(2);
  expect(daysUsed()).toBe(2);
});

it('is due on the fifth day of use, however far apart', () => {
  useOn(1, 2, 3, 4);
  expect(earlyAccessDue()).toBe(false);
  useOn(25);
  expect(earlyAccessDue()).toBe(true);
});

it('answering the welcome back keeps the count', () => {
  useOn(1, 2, 20);
  endWelcome();
  expect(daysUsed()).toBe(3);
});

it('waits while a block runs or was just paused', () => {
  useOn(1, 2, 3, 4, 5);
  const now = Date.now();
  store.set('sd-timer', JSON.stringify({ running: true, mode: 'timer', startedAt: now, secsAtStart: 1500, phaseStartedAt: now }));
  expect(earlyAccessDue()).toBe(false);
  store.set('sd-timer', JSON.stringify({ running: false, phaseStartedAt: now - 60_000 }));
  expect(earlyAccessDue()).toBe(false);
  store.set('sd-timer', JSON.stringify({ running: false, phaseStartedAt: now - 5 * 3600_000 }));
  expect(earlyAccessDue()).toBe(true);
});

it('is asked on Next Up, and either answer is the last', () => {
  useOn(1, 2, 3, 4, 5);
  const state = { courses: { c1: { id: 'c1' } }, assignments: [], exams: [] };
  expect(nextUpAsk(state)).toBe('early');
  endEarlyAccess();
  useOn(6);
  expect(earlyAccessDue()).toBe(false);
  expect(nextUpAsk(state)).not.toBe('early');
});
