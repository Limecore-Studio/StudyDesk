// StudyDesk#598: who is welcomed back, from this device's own dates.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { endWelcome, noteVisit } from './lastVisit.js';

const store = new Map();
vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
beforeEach(() => store.clear());

describe('noteVisit', () => {
  it('two weeks away is a return, thirteen days is not', () => {
    noteVisit('2026-12-20');
    expect(noteVisit('2027-01-02')).toBe(false);
    expect(noteVisit('2027-01-16')).toBe(true);
  });
  it('stays true for that day, until it is answered, and is over the next day', () => {
    noteVisit('2027-01-01');
    noteVisit('2027-01-20');
    expect(noteVisit('2027-01-20')).toBe(true);
    expect(noteVisit('2027-01-21')).toBe(false);
    noteVisit('2027-02-20');
    endWelcome('2027-02-20');
    expect(noteVisit('2027-02-20')).toBe(false);
  });
  it('a first visit is nobody coming back', () => {
    expect(noteVisit('2027-01-20')).toBe(false);
  });
  it('an install updating from an older version uses its last recorded open', () => {
    store.set('studydesk.lastAppOpen', '2026-12-01');
    expect(noteVisit('2027-01-20')).toBe(true);
  });
  it('survives junk and a clock that was set back', () => {
    for (const v of ['{', 'null', '5', '{"on":7}']) {
      store.set('studydesk-last-visit', v);
      expect(noteVisit('2027-01-20'), v).toBe(false);
    }
    noteVisit('2027-03-01');
    expect(noteVisit('2027-01-20')).toBe(false);
  });
});

it('app opens note the visit before they overwrite the day it is read from', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./appOpens.js', import.meta.url), 'utf8');
  const watch = src.slice(src.indexOf('export function watchAppOpens'));
  expect(watch.match(/noteVisit\(\)|recordAppOpen\(\)/g)).toEqual(['noteVisit()', 'recordAppOpen()', 'noteVisit()', 'recordAppOpen()']);
});
