// StudyDesk#569 — the new questions are for people who just finished setup.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { answerFirstDay, askSchoolSystem, isFirstDay, readFirstDay, startFirstDay, stepsWait, tourLineDue } from './firstDay.js';

const store = new Map();
vi.stubGlobal('localStorage', {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
});
beforeEach(() => store.clear());

const NEW = { grades: [], schoolSystem: null, gradeMode: 'ib' };

describe('the first-day marker', () => {
  it('an existing install has none, and is asked nothing', () => {
    const m = readFirstDay();
    expect(m).toBeNull();
    expect(tourLineDue(m)).toBe(false);
    expect(stepsWait(m)).toBe(false);
    expect(isFirstDay(m)).toBe(false);
    expect(askSchoolSystem(m, NEW, true)).toBe(false);
    for (const flag of ['remind', 'tour', 'system']) answerFirstDay(flag);
    expect(store.size).toBe(0);
  });

  it('ignores junk', () => {
    for (const v of ['1', 'null', '{', '[]', '{"on":5}']) {
      store.set('studydesk-first-day', v);
      expect(readFirstDay(), v).toBeNull();
    }
  });

  it('an answer closes its own question only', () => {
    startFirstDay({ remind: true }, '2027-01-12');
    answerFirstDay('remind');
    expect(readFirstDay()).toEqual({ on: '2027-01-12', remind: false, tour: true, system: true });
  });

  it('the tour line lasts seven days, across a month end', () => {
    startFirstDay({ remind: false }, '2027-01-28');
    const m = readFirstDay();
    expect(tourLineDue(m, '2027-01-28')).toBe(true);
    expect(tourLineDue(m, '2027-02-03')).toBe(true);
    expect(tourLineDue(m, '2027-02-04')).toBe(false);
  });

  it('next steps wait for the reminder answer on the first day only', () => {
    startFirstDay({ remind: true }, '2027-01-12');
    expect(stepsWait(readFirstDay(), '2027-01-12')).toBe(true);
    expect(stepsWait(readFirstDay(), '2027-01-13')).toBe(false);
    answerFirstDay('remind');
    expect(stepsWait(readFirstDay(), '2027-01-12')).toBe(false);
  });
});

describe('the school-system question', () => {
  beforeEach(() => startFirstDay({ remind: false }, '2027-01-12'));
  const ask = (state, ready = true) => askSchoolSystem(readFirstDay(), { ...NEW, ...state }, ready);

  it('asks a new user, after the first pull', () => {
    expect(ask({})).toBe(true);
    expect(ask({}, false)).toBe(false);
  });
  it('not with a grade, a system or another scale', () => {
    expect(ask({ grades: [{ id: 'g' }] })).toBe(false);
    expect(ask({ grades: [{ id: 'g', deletedAt: 'x' }] })).toBe(true);
    expect(ask({ schoolSystem: 'fi' })).toBe(false);
    expect(ask({ gradeMode: 'percent' })).toBe(false);
  });
  it('not again once answered', () => {
    answerFirstDay('system');
    expect(ask({})).toBe(false);
  });
});
