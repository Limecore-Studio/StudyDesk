// StudyDesk#594: a stopped stopwatch or block goes to the save sheet once.
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blockStart, loggableSecs, stoppedSession } from './timerFinish.js';
import { planSaveSteps } from './planRun.js';
import { INITIAL, reducer } from './appReducer.js';

const store = new Map();
vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
globalThis.React = React; // the test runner compiles JSX the classic way
await import('../i18n/index.js');
const { default: TimerView } = await import('../features/timer/TimerView.jsx');
const { ConfirmContext } = await import('./useConfirm.js');

const sw = (secsLeft) => ({ mode: 'stopwatch', phase: 'focus', secsLeft, customFocus: 25 });
const pomo = (secsLeft, phase = 'focus') => ({ mode: 'pomodoro', phase, secsLeft, customFocus: 25 });
const AT = Date.UTC(2027, 0, 20, 12);
const run = { runId: 'r1', phaseStartedAt: AT, planId: null, task: 'Waves', courseId: 'c1', activity: null };

// StudyDesk#600: a new stopwatch was saved as started a focus length ago.
describe('when a block began', () => {
  const none = { phaseStartedAt: null, remoteRun: false };
  it('a new stopwatch and a new focus block begin now', () => {
    expect(blockStart(sw(0), none, AT)).toEqual({ at: AT, fresh: true });
    expect(blockStart(pomo(25 * 60), none, AT)).toEqual({ at: AT, fresh: true });
  });
  it('a stopwatch resumed at exactly the focus length is not a new one', () => {
    expect(blockStart(sw(25 * 60), { phaseStartedAt: AT - 9e6, remoteRun: false }, AT)).toBeNull();
  });
  it('without a known start it is the time on the clock ago', () => {
    expect(blockStart(sw(90), none, AT)).toEqual({ at: AT - 90_000, fresh: false });
    expect(blockStart(pomo(20 * 60), none, AT)).toEqual({ at: AT - 300_000, fresh: false });
  });
  it('a break has no start, and a run from another device keeps its own', () => {
    expect(blockStart(pomo(300, 'short'), none, AT)).toBeNull();
    expect(blockStart(sw(0), { phaseStartedAt: AT, remoteRun: true }, AT + 5000)).toBeNull();
  });
});

describe('what is worth saving', () => {
  it('a minute or more of focus', () => {
    expect([59, 60, 3725].map((s) => loggableSecs(sw(s)))).toEqual([0, 60, 3725]);
    expect(loggableSecs(pomo(25 * 60 - 59))).toBe(0);
    expect(loggableSecs(pomo(20 * 60))).toBe(300);
    expect(loggableSecs(pomo(60, 'short'))).toBe(0);
  });
  it('carries the run, the course and the real start', () => {
    expect(stoppedSession(sw(754), run)).toEqual({ durationMinutes: 13, task: 'Waves', subjectId: 'c1', activity: null, startedAt: '2027-01-20T12:00:00.000Z', planId: null, runId: 'r1' });
  });
  it('gives nothing the second time, when the run is cleared', () => {
    expect(stoppedSession(sw(754), { ...run, runId: null, phaseStartedAt: null })).toBeNull();
  });
  it('finished on two devices it is one session', () => {
    const save = (state) => {
      const p = stoppedSession(sw(754), run);
      const steps = planSaveSteps({ save: { ...p, notes: p.task, focusRating: null }, planId: null, plans: [], sessions: state.studySessions, newId: p.runId });
      return steps.actions.reduce(reducer, state);
    };
    expect(save(save(INITIAL)).studySessions.map((s) => s.id)).toEqual(['r1']);
  });
});

describe('the button', () => {
  beforeEach(() => store.clear());
  const html = (timer) => {
    store.set('sd-timer', JSON.stringify(timer));
    return renderToStaticMarkup(createElement(ConfirmContext.Provider, { value: async () => true }, createElement(TimerView, { state: { ...INITIAL, courses: {} } })));
  };
  it('shows on a stopwatch, running or paused, from one minute', () => {
    expect(html({ mode: 'stopwatch', secsLeft: 120, running: false })).toContain('Finish and save');
    expect(html({ mode: 'stopwatch', running: true, startedAt: Date.now() - 90_000, secsAtStart: 0 })).toContain('Finish and save');
    expect(html({ mode: 'stopwatch', secsLeft: 30 })).not.toContain('Finish and save');
  });
  it('and on a started focus block, not on a full one or a break', () => {
    expect(html({ customFocus: 25, secsLeft: 1200 })).toContain('Finish and save');
    expect(html({ customFocus: 25, secsLeft: 1500 })).not.toContain('Finish and save');
    expect(html({ customFocus: 25, phase: 'short', secsLeft: 100 })).not.toContain('Finish and save');
  });
  it('the arrow says that it starts over', () => {
    expect(html({ mode: 'stopwatch', secsLeft: 120 })).toContain('aria-label="Start over"');
  });
});
