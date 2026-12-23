import { describe, it, expect } from 'vitest';
import { reducer, INITIAL } from './appReducer.js';

// v2 (StudyDesk#411): choosing a school system.
describe('CHOOSE_SCHOOL_SYSTEM', () => {
  it('remembers the system and sets the scale it carries', () => {
    const custom = { min: 0, max: 15, passMark: 5, direction: 'up', name: 'DIA / Abitur' };
    const next = reducer(INITIAL, { type: 'CHOOSE_SCHOOL_SYSTEM', system: { id: 'dia', v: 1 }, mode: 'custom', custom });
    expect(next.schoolSystem).toEqual({ id: 'dia', v: 1 });
    expect(next.gradeMode).toBe('custom');
    expect(next.customScale.max).toBe(15);
  });

  it('a built-in mode leaves the custom scale alone', () => {
    const before = { ...INITIAL, customScale: { ...INITIAL.customScale, max: 12 } };
    const next = reducer(before, { type: 'CHOOSE_SCHOOL_SYSTEM', system: { id: 'ib', v: 1 }, mode: 'ib' });
    expect(next.gradeMode).toBe('ib');
    expect(next.customScale).toBe(before.customScale);
  });

  it('null forgets the choice and keeps the scale', () => {
    const s = { ...INITIAL, schoolSystem: { id: 'ib', v: 1 }, gradeMode: 'us' };
    const next = reducer(s, { type: 'CHOOSE_SCHOOL_SYSTEM', system: null });
    expect(next.schoolSystem).toBeNull();
    expect(next.gradeMode).toBe('us');
  });

  it('a junk id or mode changes nothing it should not', () => {
    const next = reducer(INITIAL, { type: 'CHOOSE_SCHOOL_SYSTEM', system: { id: 'Bad Id' }, mode: 'nonsense' });
    expect(next.schoolSystem).toBeNull();
    expect(next.gradeMode).toBe(INITIAL.gradeMode);
  });

  it('SET_SCHOOL_SYSTEM_REF sets only the choice', () => {
    const next = reducer(INITIAL, { type: 'SET_SCHOOL_SYSTEM_REF', system: { id: 'us', v: 2 } });
    expect(next.schoolSystem).toEqual({ id: 'us', v: 2 });
    expect(next.gradeMode).toBe(INITIAL.gradeMode);
  });

  it('survives a sign-out like the scale does', () => {
    const s = { ...INITIAL, schoolSystem: { id: 'dia', v: 1 }, gradeMode: 'custom' };
    expect(reducer(s, { type: 'RESET_AFTER_SIGNOUT' }).schoolSystem).toEqual({ id: 'dia', v: 1 });
  });
});

describe('sign-out and this device\'s settings (2.0.1)', () => {
  it('keeps reminders and focus as they were set, and forgets the AI consent and the data', () => {
    const mine = { notifEnabled: false, studyUntil: 1260 + 60, planRemindLead: 10, planRemindStart: false, focusChip: false, focusPin: true, autoSaveSessions: true };
    const out = reducer({ ...INITIAL, ...mine, aiEnabled: true, grades: [{ id: 'g' }] }, { type: 'RESET_AFTER_SIGNOUT' });
    expect(out).toMatchObject(mine);
    expect(out.aiEnabled).toBe(false);
    expect(out.grades).toEqual([]);
  });
});
