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
