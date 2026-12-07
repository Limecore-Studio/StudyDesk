import { describe, expect, it } from 'vitest';
import { shouldTick } from './tickRule.js';

const focus = { mode: 'timer', phase: 'focus', isBreak: false };
const base = { enabled: true, snap: focus, visible: true, quiet: false, tickWhenQuiet: false };

describe('shouldTick (#329)', () => {
  it('ticks while a focus block runs in the foreground', () => {
    expect(shouldTick(base)).toBe(true);
    expect(shouldTick({ ...base, snap: { mode: 'stopwatch', phase: 'focus', isBreak: false } })).toBe(true);
  });
  it('is off by default (the setting) and silent when paused or finished (no snapshot)', () => {
    expect(shouldTick({ ...base, enabled: false })).toBe(false);
    expect(shouldTick({ ...base, snap: null })).toBe(false);
  });
  it('stops in the background and during breaks', () => {
    expect(shouldTick({ ...base, visible: false })).toBe(false);
    expect(shouldTick({ ...base, snap: { ...focus, phase: 'short', isBreak: true } })).toBe(false);
  });
  it('respects silent mode / DND unless the user opted in', () => {
    expect(shouldTick({ ...base, quiet: true })).toBe(false);
    expect(shouldTick({ ...base, quiet: true, tickWhenQuiet: true })).toBe(true);
  });
});

// StudyDesk#340 — the rc tick peaked at -32 dBFS: inaudible on a phone speaker.
// A recording fake context: enough of Web Audio for scheduleTick to build into.
function fakeContext() {
  const peaks = [];
  const param = (v = 0) => {
    return { value: v, setValueAtTime(x) { peaks.push(x); }, linearRampToValueAtTime(x) { peaks.push(x); }, exponentialRampToValueAtTime(x) { peaks.push(x); } };
  };
  const node = () => ({ connect() {}, start() {}, stop() {} });
  const c = {
    sampleRate: 48000,
    destination: {},
    createOscillator: () => ({ ...node(), type: '', frequency: param() }),
    createGain: () => ({ ...node(), gain: param(1) }),
    createBuffer: (_ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => ({ ...node(), buffer: null }),
  };
  return { c, peaks };
}

describe('tick loudness (#340)', async () => {
  const { scheduleTick, TICK_GAIN } = await import('./tickSound.js');
  it('peaks above -20 dBFS at the default volume', () => {
    const { c, peaks } = fakeContext();
    scheduleTick(c, 0);
    const peak = Math.max(...peaks);
    expect(20 * Math.log10(peak)).toBeGreaterThan(-20);
    expect(peak).toBeLessThanOrEqual(1);
    expect(TICK_GAIN).toBeGreaterThan(0.1);
  });
});
