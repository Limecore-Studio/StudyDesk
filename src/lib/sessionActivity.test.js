import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

// StudyDesk#415 — work is recorded, but it is not study time.

// A server that may or may not have the `activity` column yet.
const H = vi.hoisted(() => ({ column: true, rows: {}, writes: [] }));
vi.mock('./supabase.js', () => {
  const refuse = (row) => (!H.column && 'activity' in row ? { code: 'PGRST204', message: 'activity' } : null);
  return {
    supabase: {
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
      from: () => ({
        upsert: async (row) => {
          H.writes.push(row);
          const error = refuse(row);
          if (!error) H.rows[row.id] = { ...H.rows[row.id], ...row };
          return { error };
        },
        update: (patch) => ({ eq: async (_c, id) => {
          H.writes.push(patch);
          const error = refuse(patch);
          if (!error) H.rows[id] = { ...H.rows[id], ...patch };
          return { error };
        } }),
      }),
    },
  };
});

const { isWork, studyOnly } = await import('./sessionActivity.js');
const { INITIAL, reducer } = await import('./appReducer.js');
const { applyRemotePull } = await import('./merge.js');
const { planSaveSteps } = await import('./planRun.js');
const { findUnsynced } = await import('./reconcile.js');
const { studyHeatmap, studyVsGrades } = await import('./analytics.js');
const { applyFocusAction } = await import('./focusActions.js');
const { toShared, toLocal, transitionKey } = await import('./focusTimer.js');
const sync = await import('./sync.js');

const DAY = '2026-12-10';
const at = (h) => new Date(2026, 11, 10, h).toISOString();
const add = (state, id, activity, minutes = 30) => reducer(state, { type: 'ADD_SESSION', id, subjectId: 'c1', startedAt: at(12), durationMinutes: minutes, activity });

describe('what counts as study', () => {
  it('everything but work, an unknown kind included', () => {
    const rows = [{ id: 'a' }, { id: 'b', activity: null }, { id: 'c', activity: 'work' }, { id: 'd', activity: 'later' }];
    expect(studyOnly(rows).map((s) => s.id)).toEqual(['a', 'b', 'd']);
    expect(studyOnly(undefined)).toEqual([]);
    expect(isWork(undefined)).toBe(false);
  });

  it('the heatmap and the grade comparison leave work out', () => {
    let s = { ...INITIAL, courses: { c1: { id: 'c1', name: 'Maths' } }, grades: [{ id: 'g', subjectId: 'c1', grade: 6, date: DAY }] };
    s = add(add(s, 'study', null, 30), 'work', 'work', 90);
    expect(studyHeatmap(s, 7, DAY).total).toBe(30);
    expect(studyVsGrades(s).pairs[0].minutes).toBe(30);
  });
});

describe('the mark on a session', () => {
  it('is kept by an edit that does not mention it, and can be changed both ways', () => {
    let s = add(INITIAL, 's1', 'work');
    s = reducer(s, { type: 'EDIT_SESSION', id: 's1', notes: 'essay' });
    expect(isWork(s.studySessions[0])).toBe(true);
    s = reducer(s, { type: 'EDIT_SESSION', id: 's1', activity: null });
    expect(s.studySessions[0].activity).toBeNull();
    s = reducer(s, { type: 'EDIT_SESSION', id: 's1', activity: 'work' });
    expect(isWork(s.studySessions[0])).toBe(true);
  });

  const row = (over) => ({ id: 's1', subject_id: 'c1', started_at: at(12), duration_minutes: 30, updated_at: '2026-12-10T13:00:00.000Z', ...over });
  const pull = (local, remote) => applyRemotePull({ courses: {}, studySessions: local ? [local] : [] }, { sessions: [remote] }).studySessions[0];
  const mine = (over) => ({ id: 's1', subjectId: 'c1', startedAt: at(12), durationMinutes: 30, updatedAt: '2026-12-10T13:00:00.000Z', ...over });

  it('comes from another device, and from the server for a row an older build stored', () => {
    expect(pull(null, row({ activity: 'work' })).activity).toBe('work');
    expect(pull(mine(), row({ activity: 'work' })).activity).toBe('work');
    expect(pull(mine({ activity: 'work' }), row({ activity: null, updated_at: '2026-12-10T14:00:00.000Z' })).activity).toBeNull();
  });

  it('stays on the device while the server has no such column', () => {
    const out = pull(mine({ activity: 'work' }), row({ duration_minutes: 40, updated_at: '2026-12-10T14:00:00.000Z' }));
    expect(out).toMatchObject({ activity: 'work', durationMinutes: 40 });
  });

  it('goes out again when the server is missing the session', () => {
    const out = findUnsynced({ ...INITIAL, studySessions: [mine({ subjectId: null, activity: 'work' })] }, { subjects: [], sessions: [] });
    expect(out.find((o) => o.kind === 'log_session').payload.activity).toBe('work');
  });
});

describe('sending it', () => {
  beforeEach(() => { H.column = true; H.rows = {}; H.writes = []; });
  const session = { id: 's1', subjectId: null, startedAt: at(12), durationMinutes: 30, notes: 'essay' };

  it('writes the mark, and an edit can take it off', async () => {
    await sync.logStudySession({ ...session, activity: 'work' });
    expect(H.rows.s1.activity).toBe('work');
    await sync.updateStudySession({ id: 's1', startedAt: at(13) });
    expect(H.rows.s1.activity).toBe('work');
    await sync.updateStudySession({ id: 's1', activity: null });
    expect(H.rows.s1.activity).toBeNull();
  });

  it('a save queued before the update does not mention it', async () => {
    await sync.logStudySession(session);
    expect(H.writes[0]).not.toHaveProperty('activity');
  });

  it('without the column the session is saved anyway, and so is an edit', async () => {
    H.column = false;
    await sync.logStudySession({ ...session, activity: 'work' });
    expect(H.rows.s1).toMatchObject({ notes: 'essay', duration_minutes: 30 });
    await sync.updateStudySession({ id: 's1', durationMinutes: 45, activity: 'work' });
    expect(H.rows.s1.duration_minutes).toBe(45);
    expect(H.rows.s1).not.toHaveProperty('activity');
  });
});

describe('a planned block', () => {
  const plan = { id: 'p1', subjectId: 'c1', startsAt: at(12), durationMinutes: 60, fulfilledBy: null };
  const round = (activity) => ({ subjectId: 'c1', durationMinutes: 25, notes: null, startedAt: at(12), focusRating: null, activity });
  const save = (state, activity, newId) => {
    const steps = planSaveSteps({ save: round(activity), planId: 'p1', plans: state.plannedSessions, sessions: state.studySessions, newId });
    return { steps, state: steps.actions.reduce(reducer, state) };
  };

  it('adds a round to its session only when both are the same kind', () => {
    let { state } = save({ ...INITIAL, plannedSessions: [plan] }, null, 's1');
    const work = save(state, 'work', 's2');
    expect(work.steps.kind).toBe('free');
    expect(work.steps.outbox.map(([op]) => op)).toEqual(['log_session']);
    state = work.state;
    expect(state.plannedSessions[0].fulfilledBy).toBe('s1');
    expect(state.studySessions.map((s) => [s.id, s.durationMinutes, s.activity])).toEqual([['s1', 25, null], ['s2', 25, 'work']]);
    state = save(state, null, 's3').state;
    expect(state.studySessions.map((s) => s.durationMinutes)).toEqual([50, 25]);
  });
});

describe('the timer', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const NOW = 1_800_000_000_000;
  const rec = (over) => ({ customFocus: 25, phase: 'focus', mode: 'pomodoro', running: true, startedAt: NOW - 600_000, secsAtStart: 1500, phaseStartedAt: NOW - 600_000, runId: 'r', ...over });

  it('ending the block from the notification keeps the mark', () => {
    expect(applyFocusAction(rec({ work: true }), 'end', NOW).session.activity).toBe('work');
    expect(applyFocusAction(rec({ work: false }), 'end', NOW).session).not.toHaveProperty('activity');
  });

  it('is shared with the other devices; an older version leaves this one as it was', () => {
    const shared = toShared(rec({ work: true }), { offset: 0, by: 'd' });
    expect(toLocal(shared, { offset: 0 }).work).toBe(true);
    const { work: _dropped, ...older } = shared;
    expect(toLocal(older, { offset: 0 })).not.toHaveProperty('work');
    expect(transitionKey(rec({ work: true })).key).not.toBe(transitionKey(rec()).key);
    expect(transitionKey(rec({ work: false })).key).toBe(transitionKey(rec()).key);
  });
});
