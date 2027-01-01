import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// v1.18.1 (limecore#59 §1) — the one wipe used by sign-out, account deletion
// and a different account signing in. Calendar feeds were missed by all three:
// a feed's ICS address is a private capability URL.

const calls = vi.hoisted(() => []);
vi.mock('./outbox.js', () => ({ clear: () => calls.push('outbox') }));
vi.mock('./profile.js', () => ({ clearAvatarCache: () => calls.push('avatar') }));
// v1.22 (limecore#122): the user's own AI key goes with the account.
vi.mock('./aiKey.js', () => ({ clearAiSettings: async () => { calls.push('ai'); } }));

const store = new Map();
beforeEach(() => {
  store.clear();
  calls.length = 0;
  vi.stubGlobal('localStorage', {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('wipeAccountLocalData', () => {
  it('clears the outbox and avatar, and the calendar feeds and timer, and keeps device settings', async () => {
    const { wipeAccountLocalData, ACCOUNT_LOCAL_KEYS } = await import('./accountWipe.js');
    expect(ACCOUNT_LOCAL_KEYS).toEqual(expect.arrayContaining(['studydesk-calendar-feeds', 'studydesk-calendar-feed-items', 'sd-timer']));
    // v1.24 (StudyDesk#352): the official GPA figures are the account's.
    expect(ACCOUNT_LOCAL_KEYS).toContain('sd-gpa-official');
    expect(ACCOUNT_LOCAL_KEYS).toContain('sd-diploma');
    expect(ACCOUNT_LOCAL_KEYS).toContain('studydesk-past-hidden'); // StudyDesk#598
    // v2 (StudyDesk#418): a cached entitlement from an older version goes too.
    expect(ACCOUNT_LOCAL_KEYS).toContain('studydesk.entitlement');
    // StudyDesk#154: the exam planner's study hours, under the key the sheet uses.
    const sheet = readFileSync(new URL('../features/plan/ExamPlannerSheet.jsx', import.meta.url), 'utf8');
    expect(ACCOUNT_LOCAL_KEYS).toContain(sheet.match(/PREFS_KEY = '([^']+)'/)[1]);
    for (const k of ACCOUNT_LOCAL_KEYS) store.set(k, 'x');
    store.set('studydesk-grade-mode', 'custom');
    wipeAccountLocalData();
    expect(calls.sort()).toEqual(['ai', 'avatar', 'outbox']);
    expect(ACCOUNT_LOCAL_KEYS.filter((k) => store.has(k))).toEqual([]);
    expect(store.get('studydesk-grade-mode')).toBe('custom');
  });

  it('removes the stored state now and tells other tabs, last (StudyDesk#169)', async () => {
    const { wipeAccountLocalData } = await import('./accountWipe.js');
    const { isPageStale } = await import('./deviceOwner.js');
    store.set('studydesk-v1', '{"courses":{"a":{}}}');
    const order = [];
    const removeItem = localStorage.removeItem;
    const setItem = localStorage.setItem;
    localStorage.removeItem = (k) => { order.push(`-${k}`); removeItem(k); };
    localStorage.setItem = (k, v) => { order.push(`+${k}`); setItem(k, v); };
    wipeAccountLocalData();
    expect(store.has('studydesk-v1')).toBe(false);
    expect(order.at(-1)).toBe('+studydesk.localDataEpoch');
    expect(order.indexOf('-studydesk-v1')).toBeLessThan(order.length - 1);
    // The tab that wiped is not stale itself.
    expect(isPageStale()).toBe(false);
  });
});

// v1.22 (limecore#113, limecore#99, StudyDesk#246)
describe('per-person settings go with the account', () => {
  it("clears the app-open guard and the error-report consent", async () => {
    const { wipeAccountLocalData } = await import('./accountWipe.js');
    store.set('studydesk.lastAppOpen', '2026-11-27');
    store.set('sd-error-reports', 'on');
    wipeAccountLocalData();
    expect(store.has('studydesk.lastAppOpen')).toBe(false);
    expect(store.has('sd-error-reports')).toBe(false);
  });
  it('clears the breaks and holidays (StudyDesk#365)', async () => {
    const { wipeAccountLocalData } = await import('./accountWipe.js');
    store.set('sd-breaks', '{"entries":[]}');
    wipeAccountLocalData();
    expect(store.has('sd-breaks')).toBe(false);
  });
  it('abandoning a password reset signs out this device only', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('./passwordRecovery.js', import.meta.url), 'utf8');
    expect(src).toContain("signOut({ scope: 'local' })");
    expect(src).not.toMatch(/signOut\(\)/);
  });
});
