import { describe, it, expect } from 'vitest';
import { backStep, COURSE_BACK } from './backNav.js';

describe('Android Back (backStep)', () => {
  it('closes an open dialog before anything else', () => {
    expect(backStep('status', true)).toBe('close');
    expect(backStep('actions', true)).toBe('close');
  });
  it('goes from a course page back to Plan, not to Next Up (#380)', () => {
    expect(backStep('status', false)).toEqual({ type: 'SET_VIEW', view: 'plan' });
    // No `course` key: the reducer keeps activeCourse, as the course chip does.
    expect(COURSE_BACK).not.toHaveProperty('course');
  });
  it('goes from any other screen to Next Up, and leaves the app from there', () => {
    expect(backStep('plan', false)).toEqual({ type: 'SET_VIEW', view: 'actions' });
    expect(backStep('grades', false)).toEqual({ type: 'SET_VIEW', view: 'actions' });
    expect(backStep('actions', false)).toBe('exit');
  });
});

describe('back hook (#378)', () => {
  it('lets a registered screen handle Back, once cleared it does not', async () => {
    const { setBackHook, runBackHook } = await import('./backNav.js');
    let n = 0;
    setBackHook(() => { n++; return true; });
    expect(runBackHook()).toBe(true);
    setBackHook(null);
    expect(runBackHook()).toBe(false);
    expect(n).toBe(1);
  });
});
