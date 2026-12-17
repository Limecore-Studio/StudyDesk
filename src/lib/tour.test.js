import { describe, it, expect, beforeEach } from 'vitest';
import { TOUR_KEY, TOUR_STEPS, TOUR_CLOSED, readTourStatus, tourReduce, declineTour } from './tour.js';

// StudyDesk#330 — skip, complete and replay.

function memory() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

let s;
const run = (state, ...actions) => actions.reduce((st, a) => tourReduce(st, a, s), state);

beforeEach(() => { s = memory(); });

describe('tour', () => {
  it('has 4–6 steps over the main tabs', () => {
    expect(TOUR_STEPS.length).toBeGreaterThanOrEqual(4);
    expect(TOUR_STEPS.length).toBeLessThanOrEqual(6);
  });

  it('starts with nothing recorded and ignores junk', () => {
    expect(readTourStatus(s)).toBeNull();
    s.setItem(TOUR_KEY, 'maybe');
    expect(readTourStatus(s)).toBeNull();
  });

  it('declining in onboarding records skipped and opens nothing', () => {
    declineTour(s);
    expect(readTourStatus(s)).toBe('skipped');
  });

  it('closing early (Esc, ✕ or Skip) records skipped', () => {
    const st = run(TOUR_CLOSED, 'start', 'next');
    expect(st).toEqual({ open: true, step: 1 });
    expect(run(st, 'close')).toEqual(TOUR_CLOSED);
    expect(readTourStatus(s)).toBe('skipped');
  });

  it('walks forward and back, and Next on the last step finishes it as done', () => {
    let st = run(TOUR_CLOSED, 'start', 'back');
    expect(st.step).toBe(0);
    for (let i = 1; i < TOUR_STEPS.length; i++) st = run(st, 'next');
    expect(st.step).toBe(TOUR_STEPS.length - 1);
    expect(run(st, 'back').step).toBe(TOUR_STEPS.length - 2);
    expect(run(st, 'next')).toEqual(TOUR_CLOSED);
    expect(readTourStatus(s)).toBe('done');
  });

  it('a replay closed early keeps done', () => {
    run(TOUR_CLOSED, 'start', 'finish');
    run(TOUR_CLOSED, 'start', 'next', 'close');
    expect(readTourStatus(s)).toBe('done');
    declineTour(s);
    expect(readTourStatus(s)).toBe('done');
  });

  it('a skipped tour can be replayed and finished', () => {
    declineTour(s);
    expect(run(TOUR_CLOSED, 'start')).toEqual({ open: true, step: 0 });
    run(TOUR_CLOSED, 'start', 'finish');
    expect(readTourStatus(s)).toBe('done');
  });

  it('ignores moves while closed', () => {
    expect(run(TOUR_CLOSED, 'next', 'back')).toEqual(TOUR_CLOSED);
    expect(readTourStatus(s)).toBeNull();
  });

  it('survives storage that throws', () => {
    s = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(readTourStatus(s)).toBeNull();
    expect(run(TOUR_CLOSED, 'start', 'close')).toEqual(TOUR_CLOSED);
  });
});
