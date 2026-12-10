import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// StudyDesk#340 — the timer tick never played on the owner's S24 (1.23.0 rc).
// These cover the paths the issue named: the ringer check failing, and the
// controller recovering once it answers again.

const h = vi.hoisted(() => ({
  quietMode: vi.fn(),
  playTick: vi.fn(),
  stopTicks: vi.fn(),
  snap: { mode: 'timer', phase: 'focus', isBreak: false },
  whenQuiet: false,
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  registerPlugin: () => ({ quietMode: h.quietMode, tickService: async () => ({ started: false }) }),
}));
vi.mock('./tickSound.js', () => ({ playTick: h.playTick, stopTicks: h.stopTicks }));
vi.mock('./timerSnapshot.js', () => ({ readTimerSnapshot: () => h.snap, subscribeTimer: () => () => {} }));
vi.mock('./tickPrefs.js', () => ({ tickWhenQuiet: () => h.whenQuiet, tickInBackground: () => false }));

const { phoneIsQuiet } = await import('./focusMode.js');
const { startTimerTick } = await import('./timerTick.js');

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} });
  h.quietMode.mockReset();
  h.playTick.mockClear();
  h.stopTicks.mockClear();
  h.whenQuiet = false;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const flush = () => vi.advanceTimersByTimeAsync(0);

describe('phoneIsQuiet (#340)', () => {
  it('normal ringer, no DND: not quiet', async () => {
    h.quietMode.mockResolvedValue({ silent: false, dnd: false });
    expect(await phoneIsQuiet()).toBe(false);
  });
  it('silent/vibrate or DND: quiet', async () => {
    h.quietMode.mockResolvedValue({ silent: true, dnd: false });
    expect(await phoneIsQuiet()).toBe(true);
    h.quietMode.mockResolvedValue({ silent: false, dnd: true });
    expect(await phoneIsQuiet()).toBe(true);
  });
  it('a failed native call reads as quiet, and says so in the console', async () => {
    h.quietMode.mockRejectedValue(new Error('not implemented'));
    expect(await phoneIsQuiet()).toBe(true);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });
});

describe('timer tick controller (#340)', () => {
  it('ticks every second in normal ringer mode', async () => {
    h.quietMode.mockResolvedValue({ silent: false, dnd: false });
    const stop = startTimerTick();
    await flush();
    expect(h.playTick).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.playTick).toHaveBeenCalledTimes(4);
    stop();
  });

  it('stays silent in silent mode unless the user opted in', async () => {
    h.quietMode.mockResolvedValue({ silent: true, dnd: false });
    const stop = startTimerTick();
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.playTick).not.toHaveBeenCalled();
    h.whenQuiet = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.playTick).toHaveBeenCalledTimes(1);
    stop();
  });

  it('a failing ringer check silences the tick, then it recovers at the next poll', async () => {
    h.quietMode.mockRejectedValue(new Error('plugin missing'));
    const stop = startTimerTick();
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.playTick).not.toHaveBeenCalled();
    // Silent seconds do not open and close the audio device each time.
    expect(h.stopTicks).not.toHaveBeenCalled();
    h.quietMode.mockResolvedValue({ silent: false, dnd: false });
    await vi.advanceTimersByTimeAsync(6000); // past the 10 s re-check
    expect(h.playTick).toHaveBeenCalled();
    stop();
  });

  it('the opt-in still ticks when the ringer check fails', async () => {
    h.quietMode.mockRejectedValue(new Error('plugin missing'));
    h.whenQuiet = true;
    const stop = startTimerTick();
    await flush();
    expect(h.playTick).toHaveBeenCalledTimes(1);
    stop();
  });
});
