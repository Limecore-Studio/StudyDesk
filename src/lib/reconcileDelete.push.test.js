// StudyDesk#488 — a delete the app decided on itself must not take a row that
// has moved since. Real pull, reconcile, outbox and push, stand-in server.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const S = vi.hoisted(() => ({ t: {}, delay: {}, fail: null, removed: [] }));
vi.mock('./supabase.js', () => {
  const from = (table) => {
    const filters = []; let op = 'select'; let patch; let max = 1000;
    const rows = () => (S.t[table] ??= []);
    const hit = () => rows().filter((r) => filters.every((f) => f(r)));
    const run = async () => {
      if (op === 'select') await new Promise((r) => setTimeout(r, S.delay[table] || 0));
      if (S.fail === `${op} ${table}`) return { data: null, error: new Error('500') };
      if (op === 'update') { for (const r of hit()) Object.assign(r, patch); return { error: null }; }
      const all = hit().sort((a, z) => (a.id < z.id ? -1 : 1)).map((r) => ({ ...r }));
      return { data: all.slice(0, max), error: null, count: all.length };
    };
    const q = {
      select: () => q, order: () => q, limit: (n) => { max = n; return q; },
      eq: (c, v) => { filters.push((r) => r[c] === v); return q; },
      gt: (c, v) => { filters.push((r) => r[c] > v); return q; },
      in: (c, v) => { filters.push((r) => v.includes(r[c])); return q; },
      update: (p) => { op = 'update'; patch = p; return q; },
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
      storage: {
        from: () => ({
          remove: async (paths) => {
            if (S.fail === 'storage remove') return { error: new Error('500') };
            S.removed.push(...paths);
            return { error: null };
          },
        }),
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

// The app as launched: modules fresh, the queue read back from storage.
let sync; let outbox; let reconcile;
async function launch() {
  vi.resetModules();
  sync = await import('./sync.js');
  outbox = await import('./outbox.js');
  reconcile = await import('./reconcile.js');
}

const OLD = '2026-12-01T10:00:00.000Z';
beforeEach(async () => {
  S.t = {
    subjects: [{ id: 'X', name: 'X', updated_at: OLD, deleted_at: null }, { id: 'Y', name: 'Y', updated_at: OLD, deleted_at: null }],
    assignments: [{ id: 'a', subject_id: 'X', title: 't', updated_at: OLD, deleted_at: null }],
    exams: [{ id: 'e', subject_id: 'X', title: 'x', updated_at: OLD, deleted_at: null }],
    assignment_attachments: [{ id: 'f', assignment_id: 'a', storage_path: 'u/a/f', updated_at: OLD, deleted_at: null }],
  };
  S.delay = {}; S.fail = null; S.removed = [];
  store.clear();
  online(false);
  await launch();
});

const device = () => ({
  courses: { X: { id: 'X', name: 'X', updatedAt: OLD }, Y: { id: 'Y', name: 'Y', updatedAt: OLD } },
  assignments: [{ id: 'a', courseId: 'X', title: 't', updatedAt: OLD }],
  exams: [{ id: 'e', courseId: 'X', title: 'x', updatedAt: OLD }],
  actions: [], grades: [], attachments: [],
});
const deleteCourseX = () => Object.assign(S.t.subjects[0], { deleted_at: new Date().toISOString() });
// The other device moves both rows to Y.
const move = () => { S.t.assignments[0].subject_id = 'Y'; S.t.exams[0].subject_id = 'Y'; };
const server = () => ({
  assignment: !S.t.assignments[0].deleted_at,
  exam: !S.t.exams[0].deleted_at,
  fileRow: !S.t.assignment_attachments[0].deleted_at,
  removed: S.removed,
});
const ALIVE = { assignment: true, exam: true, fileRow: true, removed: [] };
const GONE = { assignment: false, exam: false, fileRow: false, removed: ['u/a/f'] };
const run = async (remote) => {
  online(false); // so that the drain below is the one that pushes
  reconcile.reconcileUnsynced(device(), remote, outbox, { userId: 'u' });
  online(true);
  await outbox.drain();
};
const STEPS = ['update assignments', 'update exams', 'select assignments', 'update assignment_attachments', 'storage remove'];

describe('an automatic delete checks the course it was decided on (#488)', () => {
  it('a full pull that overlaps the move and the course delete deletes nothing', async () => {
    S.delay = { subjects: 100 };
    const pull = sync.pullAllStudyData();
    setTimeout(() => { move(); deleteCourseX(); }, 30);
    const remote = await pull;
    S.delay = {};
    await run(remote);
    expect(server()).toEqual(ALIVE);
    expect(outbox.queuedItems()).toEqual([]);
  });

  it('a move that lands while the deletes wait in the queue saves the rows and the file', async () => {
    deleteCourseX();
    reconcile.reconcileUnsynced(device(), await sync.pullAllStudyData(), outbox, { userId: 'u' });
    move();
    await launch();
    online(true);
    await outbox.drain();
    expect(server()).toEqual(ALIVE);
  });

  it('with nothing moved, the rows and the file still go', async () => {
    deleteCourseX();
    await run(await sync.pullAllStudyData());
    expect(server()).toEqual(GONE);
  });

  it.each(STEPS)('a failed "%s" is retried after a restart, and finishes the job', async (step) => {
    deleteCourseX();
    const remote = await sync.pullAllStudyData();
    S.fail = step;
    await run(remote);
    // Never a file whose assignment is still live on the server.
    if (!S.t.assignments[0].deleted_at) expect(S.removed).toEqual([]);
    S.fail = null;
    await launch();
    await outbox.drain();
    // A file whose assignment was not yet deleted waits for the next full pull.
    await run(await sync.pullAllStudyData());
    expect(server()).toEqual(GONE);
  });

  it.each(STEPS)('a failed "%s", then the move, keeps the moved rows and the file', async (step) => {
    deleteCourseX();
    const remote = await sync.pullAllStudyData();
    S.fail = step;
    await run(remote);
    S.fail = null;
    const kept = { assignment: !S.t.assignments[0].deleted_at, exam: !S.t.exams[0].deleted_at };
    move();
    await launch();
    await outbox.drain();
    await run(await sync.pullAllStudyData());
    // What was alive before the move is still alive; a file goes only with its assignment.
    expect(!S.t.assignments[0].deleted_at).toBe(kept.assignment);
    expect(!S.t.exams[0].deleted_at).toBe(kept.exam);
    if (kept.assignment) expect(S.removed).toEqual([]);
  });

  it("the user's own delete goes through even after the row moved", async () => {
    deleteCourseX();
    reconcile.reconcileUnsynced(device(), await sync.pullAllStudyData(), outbox, { userId: 'u' });
    move();
    outbox.enqueue('delete_assignment', { id: 'a' });
    outbox.enqueue('delete_exam', { id: 'e' });
    outbox.enqueue('delete_attachment', { id: 'f', storagePath: 'u/a/f' });
    online(true);
    await outbox.drain();
    expect(server()).toEqual(GONE);
  });
});
