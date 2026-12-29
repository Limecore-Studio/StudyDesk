import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { makeLwwServer } from '../test/lwwServer.js';

// StudyDesk#568 — the user's own course order, through the REAL outbox,
// sync.js, reducer and merge; only the server is a stand-in.

const db = vi.hoisted(() => ({ server: null, noColumn: false }));
vi.mock('./supabase.js', () => ({
  supabase: {
    from: (table) => (db.noColumn
      ? { select: () => ({ in: async () => ({ data: null, error: { code: '42703', message: 'column subjects.sort_order does not exist' } }) }) }
      : db.server.from(table)),
    auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) },
  },
}));

const { orderedCourses, activeCourses, orderPayload } = await import('./courseOrder.js');
const { reducer } = await import('./appReducer.js');
const { applyRemotePull } = await import('./merge.js');
const outbox = await import('./outbox.js');

const T = (h) => `2026-12-20T${String(h).padStart(2, '0')}:00:00.000Z`;
const names = (list) => list.map((c) => c.name).join(' ');
const local = (over = {}) => ({
  a: { id: 'a', name: 'Art', color: '#111', updatedAt: T(8), sortOrder: null },
  b: { id: 'b', name: 'Biology', color: '#222', updatedAt: T(8), sortOrder: null },
  c: { id: 'c', name: 'Chemistry', color: '#333', updatedAt: T(8), sortOrder: null }, ...over,
});
const row = (id, name) => ({ id, name, color: '#111', credits: 1, updated_at: T(8), deleted_at: null, archived_at: null, sort_order: null });

function storage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
}
const online = (on) => vi.stubGlobal('navigator', { onLine: on });
beforeEach(() => {
  vi.stubGlobal('localStorage', storage());
  online(false);
  db.noColumn = false;
  db.server = makeLwwServer({ subjects: [row('a', 'Art'), row('b', 'Biology'), row('c', 'Chemistry')] });
});
afterEach(() => vi.unstubAllGlobals());

const onServer = (id) => db.server.tables.subjects.find((r) => r.id === id);
const push = async (moves) => { outbox.enqueue('order_courses', { id: 'course-order', moves }); online(true); await outbox.drain(); };
const pull = (courses) => applyRemotePull(
  { courses, grades: [], studySessions: [], assignments: [], exams: [], actions: [] },
  { subjects: db.server.tables.subjects, grades: [], sessions: [], assignments: [], exams: [], actions: [] },
).courses;

describe('the list', () => {
  it('keeps today\'s order until the user sets one', () => {
    expect(names(orderedCourses(local()))).toBe('Art Biology Chemistry');
  });
  it('puts new courses last, and leaves out deleted and archived ones', () => {
    const courses = local({
      b: { id: 'b', name: 'Biology', sortOrder: 0 }, c: { id: 'c', name: 'Chemistry', sortOrder: 1 },
      d: { id: 'd', name: 'Drama', sortOrder: 2, archivedAt: T(9) }, e: { id: 'e', name: 'English', sortOrder: 3, deletedAt: T(9) },
    });
    expect(names(orderedCourses(courses))).toBe('Biology Chemistry Drama Art');
    expect(names(activeCourses(courses))).toBe('Biology Chemistry Art');
  });
});

describe('saving', () => {
  const { moves } = orderPayload([{ id: 'c' }, { id: 'a' }, { id: 'b' }]);

  it('reaches another device', async () => {
    const mine = reducer({ courses: local() }, { type: 'ORDER_COURSES', moves }).courses;
    expect(names(orderedCourses(mine))).toBe('Chemistry Art Biology');
    await push(moves);
    expect(outbox.queuedItems()).toEqual([]);
    expect(names(orderedCourses(pull(local())))).toBe('Chemistry Art Biology');
    expect(names(orderedCourses(pull(mine)))).toBe('Chemistry Art Biology');
  });

  it('a pull before it is sent does not undo it', () => {
    const mine = reducer({ courses: local() }, { type: 'ORDER_COURSES', moves }).courses;
    expect(names(orderedCourses(pull(mine)))).toBe('Chemistry Art Biology');
  });

  it('a rename made elsewhere survives, sent before or after it', async () => {
    const before = { ...row('a', 'Art and design'), updated_at: T(10) };
    delete before.sort_order;
    await db.server.from('subjects').upsert(before);
    await push(moves);
    expect(onServer('a')).toMatchObject({ name: 'Art and design', sort_order: 1 });
    // Renamed offline at 09:00, sent only now: the order must not outrank it.
    const late = { ...row('b', 'Biology HL'), updated_at: T(9) };
    delete late.sort_order;
    await db.server.from('subjects').upsert(late);
    expect(onServer('b')).toMatchObject({ name: 'Biology HL', sort_order: 2 });
  });

  it('an older order that failed never comes back after a newer one', async () => {
    const real = db.server.from.bind(db.server);
    let calls = 0;
    db.server = { ...db.server, from: (table) => (calls++ > 0 ? real(table)
      : { select: () => ({ in: async () => ({ data: null, error: { message: 'network' } }) }) }) };
    // Two orders set offline; the first request after that fails.
    outbox.enqueue('order_courses', orderPayload([{ id: 'c' }, { id: 'a' }, { id: 'b' }]));
    outbox.enqueue('order_courses', orderPayload([{ id: 'b' }, { id: 'c' }, { id: 'a' }]));
    online(true);
    await outbox.drain();
    await outbox.drain();
    expect(outbox.queuedItems()).toEqual([]);
    expect(['b', 'c', 'a'].map((id) => onServer(id).sort_order)).toEqual([0, 1, 2]);
  });

  it('a course made offline is created first', async () => {
    outbox.enqueue('order_courses', orderPayload([{ id: 'd' }]));
    outbox.enqueue('upsert_subject', { id: 'd', name: 'Drama', color: '#444' });
    online(true);
    await outbox.drain();
    expect(onServer('d')).toMatchObject({ name: 'Drama', sort_order: 0 });
  });

  it('a server without the column loses nothing, and does not fill the queue', async () => {
    db.noColumn = true;
    await push(moves);
    expect(outbox.queuedItems()).toEqual([]);
    for (const r of db.server.tables.subjects) { delete r.sort_order; r.updated_at = T(12); }
    const mine = reducer({ courses: local() }, { type: 'ORDER_COURSES', moves }).courses;
    expect(names(orderedCourses(pull(mine)))).toBe('Chemistry Art Biology');
  });
});
