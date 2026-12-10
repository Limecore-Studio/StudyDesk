import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { backgroundTickPlan } from './tickRule.js';

// StudyDesk#332 — "Keep ticking in the background": when the Android
// foreground service (TimerTickService) runs, and what the controller tells it.

const h = vi.hoisted(() => ({
  tickService: vi.fn(async () => ({ started: true })),
  quietMode: vi.fn(async () => ({ silent: false, dnd: false })),
  snap: null,
  bg: true,
  whenQuiet: false,
  listeners: new Set(),
  visibility: 'visible',
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  registerPlugin: () => ({ quietMode: h.quietMode, tickService: h.tickService }),
}));
vi.mock('./tickSound.js', () => ({ playTick: () => {}, stopTicks: () => {} }));
vi.mock('./timerSnapshot.js', () => ({
  readTimerSnapshot: () => h.snap,
  subscribeTimer: (fn) => { h.listeners.add(fn); return () => h.listeners.delete(fn); },
}));
vi.mock('./tickPrefs.js', () => ({ tickWhenQuiet: () => h.whenQuiet, tickInBackground: () => h.bg }));

const { startTimerTick } = await import('./timerTick.js');

const focus = (secs) => ({ mode: 'timer', phase: 'focus', isBreak: false, secs });
const changed = () => h.listeners.forEach((fn) => fn());
const calls = () => h.tickService.mock.calls.map(([o]) => o);

describe('backgroundTickPlan', () => {
  const base = { native: true, enabled: true, background: true, now: 1_000_000 };
  it('runs only for a focus block with both settings on, on Android', () => {
    expect(backgroundTickPlan({ ...base, snap: focus(60) })).toEqual({ endsAt: 1_000_000 + 60_000 + 999 });
    expect(backgroundTickPlan({ ...base, native: false, snap: focus(60) })).toBeNull();
    expect(backgroundTickPlan({ ...base, enabled: false, snap: focus(60) })).toBeNull();
    expect(backgroundTickPlan({ ...base, background: false, snap: focus(60) })).toBeNull();
  });
  it('stops on a pause or the end (no snapshot) and in a break', () => {
    expect(backgroundTickPlan({ ...base, snap: null })).toBeNull();
    expect(backgroundTickPlan({ ...base, snap: { ...focus(300), phase: 'short', isBreak: true } })).toBeNull();
  });
  it('a stopwatch has no end', () => {
    expect(backgroundTickPlan({ ...base, snap: { mode: 'stopwatch', phase: 'focus', isBreak: false, secs: 90 } }))
      .toEqual({ endsAt: 0 });
  });
});

describe('the controller drives the service', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    h.visibility = 'visible';
    vi.stubGlobal('document', {
      get visibilityState() { return h.visibility; },
      addEventListener() {}, removeEventListener() {},
    });
    h.tickService.mockClear();
    h.listeners.clear();
    h.bg = true; h.whenQuiet = false; h.snap = null;
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('starts with the block while on screen, with its end and the quiet rule', () => {
    h.snap = focus(1500);
    const stop = startTimerTick();
    expect(calls()).toHaveLength(1);
    expect(calls()[0]).toMatchObject({ on: true, endsAt: 1_000_000 + 1_500_000 + 999, whenQuiet: false });
    expect(calls()[0]).toHaveProperty('title'); // i18n is not initialised in tests
    stop();
  });

  it('is not told again every second, only when the end moves (+5 min)', () => {
    h.snap = focus(1500);
    const stop = startTimerTick();
    vi.setSystemTime(1_001_000); h.snap = focus(1499); changed();
    expect(calls()).toHaveLength(1);
    h.snap = focus(1499 + 300); changed();
    expect(calls()).toHaveLength(2);
    expect(calls()[1].endsAt).toBe(1_001_000 + 1_799_000 + 999);
    stop();
  });

  it('stops on a pause, and in a break', () => {
    h.snap = focus(1500);
    const stop = startTimerTick();
    h.snap = null; changed();
    expect(calls().at(-1)).toEqual({ on: false });
    h.snap = focus(1200); changed();
    h.snap = { ...focus(300), phase: 'short', isBreak: true }; changed();
    expect(calls().at(-1)).toEqual({ on: false });
    stop();
  });

  it('never starts from the background (Android 12+ would refuse)', () => {
    h.visibility = 'hidden';
    h.snap = focus(1500);
    const stop = startTimerTick();
    expect(calls().filter((c) => c.on)).toHaveLength(0);
    stop();
  });

  it('hiding the app does not stop a running service', () => {
    h.snap = focus(1500);
    const stop = startTimerTick();
    h.visibility = 'hidden'; changed();
    expect(calls()).toHaveLength(1);
    stop();
  });

  it('switching a setting off (controller torn down) stops it', () => {
    h.snap = focus(1500);
    const stop = startTimerTick();
    stop();
    expect(calls().at(-1)).toEqual({ on: false });
  });

  it('with the background setting off, it only clears a leftover service once', () => {
    h.bg = false;
    h.snap = focus(1500);
    const stop = startTimerTick();
    changed(); changed();
    expect(calls()).toEqual([{ on: false }]);
    stop();
    expect(calls()).toEqual([{ on: false }]);
  });
});
