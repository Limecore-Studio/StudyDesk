// StudyDesk#496 — the server has no assignment without a course. A feed set to
// "Not mapped" must not pretend otherwise, and a device an earlier build left
// that way must not lose the assignment with its old course.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { courseForItem, rowsToMove, rekeyPlan, idForUid } from './feedImport.js';

const S = vi.hoisted(() => ({ t: {}, failing: new Set() }));
vi.mock('./supabase.js', () => {
  const from = (table) => {
    const filters = []; let op = 'select'; let patch; let max = 1000;
    const rows = () => (S.t[table] ??= []);
    const hit = () => rows().filter((r) => filters.every((f) => f(r)));
    const run = async () => {
      if (S.failing.has(`${op} ${table}`)) return { data: null, error: new Error('500') };
      if (op === 'update') { for (const r of hit()) Object.assign(r, patch); return { error: null }; }
      if (op === 'upsert') {
        const old = rows().find((r) => r.id === patch.id);
        if (!old) rows().push({ deleted_at: null, ...patch });
        else if (Date.parse(patch.updated_at) >= Date.parse(old.updated_at)) Object.assign(old, patch);
        return { error: null };
      }
      const all = hit().sort((a, z) => (a.id < z.id ? -1 : 1)).map((r) => ({ ...r }));
      return { data: all.slice(0, max), error: null, count: all.length };
    };
    const q = {
      select: () => q, order: () => q, limit: (n) => { max = n; return q; },
      eq: (c, v) => { filters.push((r) => r[c] === v); return q; },
      gt: (c, v) => { filters.push((r) => r[c] > v); return q; },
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
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
});
const online = (on) => vi.stubGlobal('navigator', { onLine: on });

let sync; let outbox; let reconcile; let merge; let pushDiff; let reducer; let stamps;
// The app as launched: modules fresh, the queue read back from storage.
async function launch() {
  vi.resetModules();
  sync = await import('./sync.js');
  outbox = await import('./outbox.js');
  reconcile = await import('./reconcile.js');
  merge = await import('./merge.js');
  pushDiff = await import('./pushDiff.js');
  stamps = await import('./syncStamps.js');
  ({ reducer } = await import('./appReducer.js'));
}
const drain = async (opts) => { online(true); await outbox.drain(opts); online(false); };

/** One full pull, in the order App.jsx runs it. */
async function fullPull(state) {
  const pulled = await sync.pullAllStudyData();
  const actions = [];
  const kept = reconcile.repairCourseless(state, pulled, outbox, (a) => actions.push(a));
  const remote = pushDiff.withoutQueuedDeletes(pulled, outbox.queuedItems());
  const repaired = actions.reduce(reducer, state);
  const next = merge.applyRemotePull(repaired, remote);
  reconcile.reconcileUnsynced(state, remote, outbox, { userId: 'u' });
  for (const o of pushDiff.diffPushes(pushDiff.snapshotPushState(state), pushDiff.snapshotPushState(next), next, stamps.stampsFromPull(remote))) {
    outbox.enqueue(o.kind, o.payload);
  }
  return { state: next, kept };
}

/** Delete a course, as App.jsx does. */
function deleteCourse(state, id) {
  const next = reducer(state, { type: 'DELETE_COURSE', id });
  outbox.enqueue('delete_subject', { id, keep: state.assignments.filter((a) => !a.courseId).map((a) => a.id) });
  return next;
}

const OLD = '2026-12-01T10:00:00.000Z';
const MAPPED = '2026-12-10T10:00:00.000Z';
beforeEach(async () => {
  S.t = {
    subjects: [{ id: 'X', name: 'Maths', updated_at: OLD, deleted_at: null }],
    assignments: [{ id: 'a', subject_id: 'X', title: 't', done: false, notes: null, updated_at: OLD, deleted_at: null }],
    grades: [{ id: 'g', subject_id: 'X', grade: 8, updated_at: OLD, deleted_at: null }],
    exams: [],
  };
  S.failing = new Set();
  store.clear();
  online(false);
  await launch();
});

// What 1.24.0 leaves behind: no course here, done and annotated since, and a
// push that fails for ever.
const broken = (extra = {}) => ({
  courses: { X: { id: 'X', name: 'Maths', updatedAt: OLD, deletedAt: null } },
  grades: [{ id: 'g', subjectId: 'X', grade: 8, weight: 1, updatedAt: OLD, deletedAt: null }],
  assignments: [{ id: 'a', courseId: null, title: 't', notes: 'mine', done: true, dueDate: '2027-01-10', updatedAt: MAPPED, ...extra }],
  exams: [], actions: [], attachments: [], studySessions: [],
});
const stuckItem = () => store.set('studydesk-outbox', JSON.stringify([
  { id: '1', createdAt: MAPPED, kind: 'upsert_assignment', payload: { id: 'a', courseId: null, title: 't', updatedAt: MAPPED }, attempts: 5, quarantined: true, lastError: 'courseId is required' },
]));
const row = () => S.t.assignments[0];
const alive = () => ({ course: row().subject_id, assignment: !row().deleted_at, subject: !S.t.subjects[0].deleted_at, grade: !S.t.grades[0].deleted_at });
const ALL_ALIVE = { course: 'X', assignment: true, subject: true, grade: true };

describe('a device an earlier build left with a course-less assignment (#496)', () => {
  it('gets the course back at the next pull, keeps its edits, and nothing stays stuck', async () => {
    stuckItem();
    expect(outbox.getStatus()).toMatchObject({ pending: 1, stuck: 1 });
    const { state, kept } = await fullPull(broken());
    expect(kept).toEqual([]);
    expect(state.assignments).toMatchObject([{ id: 'a', courseId: 'X', done: true, notes: 'mine', dueDate: '2027-01-10' }]);
    await drain();
    expect(row()).toMatchObject({ subject_id: 'X', done: true, notes: 'mine' });
    expect(outbox.queuedItems()).toEqual([]);
  });

  it('takes the server row when that is the newer one', async () => {
    Object.assign(row(), { title: 'renamed elsewhere', updated_at: '2026-12-15T10:00:00.000Z' });
    stuckItem();
    const { state } = await fullPull(broken());
    expect(state.assignments).toMatchObject([{ courseId: 'X', title: 'renamed elsewhere', done: false }]);
    await drain();
    expect(row().title).toBe('renamed elsewhere');
  });

  it('retries the push after a restart if it fails', async () => {
    stuckItem();
    const { state } = await fullPull(broken());
    S.failing.add('upsert assignments');
    await drain();
    S.failing.clear();
    await launch();
    await drain();
    expect(row()).toMatchObject({ done: true, notes: 'mine' });
    expect(state.assignments[0].courseId).toBe('X');
  });

  describe.each([['with its stuck item', stuckItem], ['with no queued item', () => {}]])('when the course is deleted before that pull, %s', (_n, seed) => {
    it('holds the delete, then keeps the course and says so', async () => {
      seed();
      let state = deleteCourse(broken(), 'X');
      await drain();
      await launch();
      await drain({ force: true });
      expect(alive()).toEqual(ALL_ALIVE);

      const out = await fullPull(state);
      state = out.state;
      expect(out.kept).toEqual(['Maths']);
      expect(state.courses.X.deletedAt).toBeFalsy();
      expect(state.grades[0].deletedAt).toBeFalsy();
      expect(state.assignments).toMatchObject([{ id: 'a', courseId: 'X', done: true, notes: 'mine' }]);
      await drain();
      expect(alive()).toEqual(ALL_ALIVE);
      expect(outbox.queuedItems()).toEqual([]);

      // Deleted again, now that the assignment is on screen in it.
      state = deleteCourse(state, 'X');
      await drain();
      expect(alive()).toMatchObject({ assignment: false, subject: false });
      expect(state.assignments).toEqual([]);
    });

    it.each(['select assignments', 'update grades', 'update assignments', 'update subjects'])('deletes nothing while "%s" fails', async (step) => {
      seed();
      deleteCourse(broken(), 'X');
      S.failing.add(step);
      await drain();
      S.failing.clear();
      await drain({ force: true });
      expect(alive()).toEqual(ALL_ALIVE);
    });

    it('is not undone or lost by a live pull that arrives first', async () => {
      seed();
      const state = deleteCourse(broken(), 'X');
      Object.assign(row(), { updated_at: '2026-12-15T10:00:00.000Z' });
      const remote = pushDiff.withoutQueuedDeletes(await sync.pullStudyTables(['assignments']), outbox.queuedItems());
      const next = merge.applyRemotePull(state, remote);
      expect(next.assignments).toMatchObject([{ id: 'a', courseId: null }]);
      expect(pushDiff.diffPushes(pushDiff.snapshotPushState(state), pushDiff.snapshotPushState(next), next, null)).toEqual([]);
    });
  });

  it('drops the stuck item of an import the server never had', async () => {
    S.t.assignments = [];
    stuckItem();
    await fullPull(broken());
    expect(outbox.queuedItems()).toEqual([]);
  });

  it('never holds for ever: a row the pull cannot put back releases the delete', async () => {
    stuckItem();
    const state = deleteCourse(broken(), 'X');
    await drain();
    expect(alive().subject).toBe(true);
    // The local copy is gone without a delete of its own.
    await fullPull({ ...state, assignments: [] });
    await drain();
    expect(alive().subject).toBe(false);
  });

  it('releases the delete when the user deletes the assignment too', async () => {
    stuckItem();
    const state = deleteCourse(broken(), 'X');
    reducer(state, { type: 'DELETE_ASSIGNMENT', id: 'a' });
    outbox.enqueue('delete_assignment', { id: 'a' });
    await drain();
    await drain();
    expect(alive()).toMatchObject({ assignment: false, subject: false });
  });

  it('deletes a course with course-less items the server does not have in it', async () => {
    S.t.assignments = [];
    deleteCourse(broken(), 'X');
    await drain();
    expect(S.t.subjects[0].deleted_at).toBeTruthy();
  });
});

it('nothing can queue an assignment without a course', () => {
  outbox.enqueue('upsert_assignment', { id: 'n', courseId: null, title: 'x' });
  outbox.enqueueMany([{ kind: 'upsert_assignment', payload: { id: 'm', title: 'y' } }]);
  expect(outbox.queuedItems()).toEqual([]);
});

describe('a feed set to "Not mapped" (#496; guests use the same path)', () => {
  const items = [{ uid: 'u1', url: 'https://x.test/calendar?include_contexts=course_7' }];
  const live = (id) => id === 'X' || id === 'Y';
  const moved = (current, courseId, picked) => rowsToMove(
    [{ uid: 'u1', id: 'a', courseId, title: 'from the feed' }], items, picked ? { course_7: picked } : {},
    [{ id: 'a', courseId: current, title: 'my title', done: true }], live,
  );

  it('leaves an assignment in its live course, whatever the default is', () => {
    expect(moved('X', null)).toEqual([]);
    expect(moved('X', 'Y')).toEqual([]);
  });

  it('moves it to a course the user picked for its source', () => {
    expect(moved('X', 'Y', 'Y')).toMatchObject([{ courseId: 'Y', title: 'my title', done: true }]);
  });

  it('files one with no live course under the default', () => {
    expect(moved(null, 'Y')).toEqual([{ id: 'a', courseId: 'Y', title: 'my title', done: true }]);
    expect(moved('gone', 'Y')).toMatchObject([{ courseId: 'Y' }]);
  });

  it('does not file new items under a deleted course', () => {
    const exists = (id) => id !== 'X';
    expect(courseForItem({ uid: 'u' }, { courseId: 'X' }, exists)).toBeNull();
    expect(courseForItem({ uid: 'u' }, { courseId: 'Y' }, exists)).toBe('Y');
  });

  it('does not move a course-less row to a new id', async () => {
    const scope = { userId: 'u', feedUrl: 'https://x.test/a.ics' };
    const old = await idForUid('u1');
    expect(await rekeyPlan([{ uid: 'u1' }], scope, [{ id: old, courseId: null }])).toEqual([]);
    expect(await rekeyPlan([{ uid: 'u1' }], scope, [{ id: old, courseId: 'X' }])).toHaveLength(1);
  });
});

it('App.jsx repairs before it filters the pull, and a course delete names course-less rows', () => {
  const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8');
  expect(app.indexOf('repairCourseless(')).toBeGreaterThan(0);
  expect(app.indexOf('repairCourseless(')).toBeLessThan(app.indexOf('withoutQueuedDeletes(pulled'));
  expect(app).toContain('outbox.enqueue("delete_subject", { id, keep:');
});
