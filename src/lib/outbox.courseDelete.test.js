// StudyDesk#489 — a course delete must not take what a queued edit is still
// moving out of the course. Real outbox and push, stand-in server.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const S = vi.hoisted(() => ({ t: {}, failing: new Set() }));
vi.mock('./supabase.js', () => {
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

let outbox;
// The app as launched: modules fresh, the queue read back from storage.
async function launch() {
  vi.resetModules();
  outbox = await import('./outbox.js');
}
const drain = async () => { online(true); await outbox.drain(); online(false); };

const OLD = '2026-12-01T10:00:00.000Z';
beforeEach(async () => {
  const row = (extra) => ({ subject_id: 'X', updated_at: OLD, deleted_at: null, ...extra });
  S.t = {
    subjects: [{ id: 'X', updated_at: OLD, deleted_at: null }, { id: 'Y', updated_at: OLD, deleted_at: null }],
    exams: [row({ id: 'e', title: 'x' })],
    assignments: [row({ id: 'a', title: 't' })],
    grades: [row({ id: 'g', grade: 8 })],
  };
  S.failing = new Set();
  store.clear();
  online(false);
  await launch();
});

const now = () => new Date().toISOString();
const MOVES = {
  exams: ['upsert_exam', 'e', () => ({ id: 'e', courseId: 'Y', title: 'x', updatedAt: now() })],
  assignments: ['upsert_assignment', 'a', () => ({ id: 'a', courseId: 'Y', title: 't', updatedAt: now() })],
  grades: ['upsert_grade', 'g', () => ({ id: 'g', subjectId: 'Y', grade: 8, updatedAt: now() })],
};
const row = (table, id) => S.t[table].find((r) => r.id === id);
const where = (table, id) => ({ course: row(table, id).subject_id, alive: !row(table, id).deleted_at });
const courseDeleted = () => Boolean(row('subjects', 'X').deleted_at);
const queueMoveAndDelete = (table) => {
  const [kind, , payload] = MOVES[table];
  outbox.enqueue(kind, payload());
  outbox.enqueue('delete_subject', { id: 'X' });
};

describe.each(Object.keys(MOVES))('a course delete behind a queued move of %s (#489)', (table) => {
  const id = MOVES[table][1];

  it('waits for a move that failed, across a restart', async () => {
    queueMoveAndDelete(table);
    S.failing.add(`upsert ${table}`);
    await drain();
    expect(where(table, id)).toEqual({ course: 'X', alive: true });
    expect(courseDeleted()).toBe(false);
    await launch();
    await drain();
    expect(courseDeleted()).toBe(false);
    S.failing.clear();
    await drain();
    expect(where(table, id)).toEqual({ course: 'Y', alive: true });
    expect(courseDeleted()).toBe(true);
    expect(outbox.queuedItems()).toEqual([]);
  });

  it('keeps the course while the move is quarantined, and says so', async () => {
    queueMoveAndDelete(table);
    S.failing.add(`upsert ${table}`);
    for (let i = 0; i < 8; i += 1) await drain();
    await launch();
    await drain();
    expect(where(table, id)).toEqual({ course: 'X', alive: true });
    expect(courseDeleted()).toBe(false);
    expect(outbox.getStatus()).toMatchObject({ pending: 2, stuck: 1, courseHeld: true });
    // "Retry now", once the server takes it.
    S.failing.clear();
    online(true);
    await outbox.drain({ force: true });
    expect(where(table, id)).toEqual({ course: 'Y', alive: true });
    expect(courseDeleted()).toBe(true);
    expect(outbox.getStatus().courseHeld).toBe(false);
  });

  it('waits when the new course was made offline and its own push fails', async () => {
    S.t.subjects.pop();
    outbox.enqueue('upsert_subject', { id: 'Y', name: 'Y' });
    queueMoveAndDelete(table);
    S.failing.add('upsert subjects');
    await drain();
    expect(where(table, id)).toEqual({ course: 'X', alive: true });
    expect(courseDeleted()).toBe(false);
    S.failing.clear();
    await launch();
    await drain();
    expect(where(table, id)).toEqual({ course: 'Y', alive: true });
    expect(courseDeleted()).toBe(true);
  });

  it.each([`select ${table}`, 'update grades', 'update assignments', 'update exams', 'update subjects'])(
    'a failed "%s" in the delete is retried and never takes the moved row', async (step) => {
      queueMoveAndDelete(table);
      S.failing.add(`upsert ${table}`);
      await drain();
      S.failing = new Set([step, `upsert ${table}`]);
      await drain();
      expect(courseDeleted()).toBe(false);
      S.failing = new Set([step]);
      await launch();
      await drain();
      expect(where(table, id)).toEqual({ course: 'Y', alive: true });
      S.failing.clear();
      await drain();
      expect(where(table, id)).toEqual({ course: 'Y', alive: true });
      expect(courseDeleted()).toBe(true);
    },
  );
});

it('deletes the course once the user has deleted the row that was stuck', async () => {
  queueMoveAndDelete('exams');
  S.failing.add('upsert exams');
  for (let i = 0; i < 6; i += 1) await drain();
  outbox.enqueue('delete_exam', { id: 'e' });
  await drain();
  await drain();
  expect(courseDeleted()).toBe(true);
  expect(where('exams', 'e').alive).toBe(false);
});

it('an unrelated stuck edit does not hold a course delete', async () => {
  outbox.enqueue('upsert_exam', { id: 'new', courseId: 'Y', title: 'n', updatedAt: now() });
  outbox.enqueue('delete_subject', { id: 'X' });
  S.failing.add('upsert exams');
  await drain();
  expect(courseDeleted()).toBe(true);
});

it('a pull does not turn the queued move into a delete', async () => {
  const { applyRemotePull } = await import('./merge.js');
  const { withoutQueuedDeletes, snapshotPushState, diffPushes } = await import('./pushDiff.js');
  const { stampsFromPull } = await import('./syncStamps.js');
  // This device moved the exam to Y and deleted X. Another device edits it,
  // still in X, before the move arrives.
  queueMoveAndDelete('exams');
  const state = {
    courses: { X: { id: 'X', deletedAt: now(), updatedAt: now() }, Y: { id: 'Y', updatedAt: OLD } },
    assignments: [], exams: [{ id: 'e', courseId: 'Y', title: 'x', updatedAt: OLD }], actions: [], grades: [],
  };
  const pulled = {
    subjects: [{ id: 'X', name: 'X', updated_at: OLD, deleted_at: null }],
    exams: [{ id: 'e', subject_id: 'X', title: 'x', updated_at: now(), deleted_at: null }],
  };
  const remote = withoutQueuedDeletes(pulled, outbox.queuedItems());
  const next = applyRemotePull(state, remote);
  expect(next.exams.map((e) => e.courseId)).toEqual(['Y']);
  expect(diffPushes(snapshotPushState(state), snapshotPushState(next), next, stampsFromPull(remote))).toEqual([]);
});
