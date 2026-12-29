// StudyDesk#569 — what setup saves, and that the course reaches the server
// before its deadline. Real reducer, diff, outbox and push, stand-in server.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const S = vi.hoisted(() => ({ t: {}, failing: new Set() }));
vi.mock('../../lib/supabase.js', () => {
  const from = (table) => {
    const filters = []; let op = 'select'; let patch;
    const rows = () => (S.t[table] ??= []);
    const hit = () => rows().filter((r) => filters.every((f) => f(r)));
    const run = async () => {
      if (S.failing.has(`${op} ${table}`)) return { data: null, error: new Error('500') };
      if (op === 'update') { for (const r of hit()) Object.assign(r, patch); return { error: null }; }
      if (op === 'upsert') {
        const course = patch.subject_id;
        if (course && !S.t.subjects.some((s) => s.id === course)) {
          return { error: Object.assign(new Error('violates foreign key constraint'), { code: '23503' }) };
        }
        const old = rows().find((r) => r.id === patch.id);
        if (!old) rows().push({ deleted_at: null, ...patch });
        else if (patch.updated_at >= old.updated_at) Object.assign(old, patch); // the server's LWW guard
        return { error: null };
      }
      return { data: hit().map((r) => ({ ...r })), error: null };
    };
    const q = {
      select: () => q,
      eq: (c, v) => { filters.push((r) => r[c] === v); return q; },
      in: (c, v) => { filters.push((r) => v.includes(r[c])); return q; },
      update: (p) => { op = 'update'; patch = p; return q; },
      upsert: (p) => { op = 'upsert'; patch = p; return q; },
      then: (ok, no) => run().then(ok, no),
    };
    return q;
  };
  return {
    supabase: {
      from,
      auth: {
        getUser: async () => ({ data: { user: { id: 'u' } } }),
        getSession: async () => ({ data: { session: { user: { id: 'u' } } } }),
      },
    },
  };
});

const store = new Map();
vi.stubGlobal('localStorage', {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
});
const online = (on) => vi.stubGlobal('navigator', { onLine: on });


const t = (k) => ({ 'fd.assignment': 'Assignment', 'fd.exam': 'Exam' })[k];
let lib;
beforeEach(async () => {
  store.clear(); S.t = { subjects: [], assignments: [], exams: [] };
  online(false);
  vi.resetModules();
  lib = {
    outbox: await import('../../lib/outbox.js'),
    ...await import('../../lib/appReducer.js'),
    ...await import('../../lib/pushDiff.js'),
    ...await import('./draft.js'),
  };
});

describe('a deadline from the short form', () => {
  it('a blank title becomes the word on the switch', () => {
    expect(lib.deadlineAction({ kind: 'assignment', date: '2027-01-19', title: '  ' }, t)).toEqual(
      { type: 'ADD_ASSIGNMENT', title: 'Assignment', dueDate: '2027-01-19', assignType: null });
    expect(lib.deadlineAction({ kind: 'exam', date: '2027-01-28', title: '' }, t)).toEqual(
      { type: 'ADD_EXAM', title: 'Exam', dueDate: '2027-01-28', level: 3, difficulty: 'medium' });
  });
  it('a typed title is trimmed', () => {
    expect(lib.deadlineAction({ kind: 'exam', date: '2027-01-28', title: ' Midterm ' }, t).title).toBe('Midterm');
  });
});

describe('finishing setup signed in', () => {
  for (const [kind, table] of [['assignment', 'assignments'], ['exam', 'exams']]) {
    it(`the course is on the server before its ${kind}`, async () => {
      const { outbox, reducer, snapshotPushState, diffPushes, deadlineAction } = lib;
      const empty = { courses: {}, assignments: [], exams: [], actions: [], grades: [] };
      // As App.handleOnboardingComplete: the course is queued in the handler…
      let state = reducer(empty, { type: 'ADD_COURSE', id: 'c1', name: 'Biology', color: '#123456' });
      outbox.enqueue('upsert_subject', { id: 'c1', name: 'Biology', color: '#123456' });
      state = reducer(state, { ...deadlineAction({ kind, date: '2027-01-19', title: '' }, t), courseId: 'c1' });
      // …and the deadline by useCloudPushers after the render.
      for (const p of diffPushes(snapshotPushState(empty), snapshotPushState(state), state, null)) outbox.enqueue(p.kind, p.payload);
      online(true);
      await outbox.drain();
      expect(S.t.subjects.map((r) => r.id)).toEqual(['c1']);
      expect(S.t[table]).toHaveLength(1);
      expect(S.t[table][0]).toMatchObject({ subject_id: 'c1', due_date: '2027-01-19' });
    });
  }
});
