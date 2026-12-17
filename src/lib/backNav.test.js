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

describe('Back closes the top layer first (#378, #387 review)', () => {
  it('goes confirm > form > Settings page > backStep, one layer per press', async () => {
    const { pushBackLayer, runBackLayers } = await import('./backNav.js');
    const log = [];
    // Opened in this order: a Settings subpage, a sheet on it, a form over
    // that, and a confirm from the form.
    const popPage = pushBackLayer(() => log.push('page'));
    const popSheet = pushBackLayer(() => log.push('sheet'));
    const popForm = pushBackLayer(() => log.push('form'));
    const popConfirm = pushBackLayer(() => log.push('confirm'));
    for (const pop of [popConfirm, popForm, popSheet, popPage]) {
      expect(runBackLayers()).toBe(true);
      pop(); // each layer removes itself when it closes
    }
    expect(runBackLayers()).toBe(false); // App then runs backStep
    expect(log).toEqual(['confirm', 'form', 'sheet', 'page']);
  });
  it('a layer that is removed twice (StrictMode) leaves the others alone', async () => {
    const { pushBackLayer, runBackLayers } = await import('./backNav.js');
    const hit = [];
    const popKeep = pushBackLayer(() => hit.push('keep'));
    const pop = pushBackLayer(() => hit.push('gone'));
    pop(); pop();
    runBackLayers();
    expect(hit).toEqual(['keep']);
    popKeep();
  });
});
