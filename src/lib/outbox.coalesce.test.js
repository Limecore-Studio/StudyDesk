import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// StudyDesk#440 — coalescing a partial payload through the REAL outbox and the
// REAL sync.js push functions; only the Supabase client is a stand-in.

const sent = vi.hoisted(() => ({ rows: [] }));
vi.mock('./supabase.js', () => {
  const from = (table) => ({
    upsert(row) { sent.rows.push({ table, row }); return Promise.resolve({ error: null }); },
    update(patch) {
      sent.rows.push({ table, row: patch });
      const chain = { eq: () => chain, is: () => chain, select: () => chain, maybeSingle: () => chain, then: (ok, no) => Promise.resolve({ data: [{}], error: null }).then(ok, no) };
      return chain;
    },
  });
  return { supabase: { from, auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) } } };
});

const outbox = await import('./outbox.js');
const { findUnsynced } = await import('./reconcile.js');

const online = (on) => vi.stubGlobal('navigator', { onLine: on });
function storage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
}
beforeEach(() => { vi.stubGlobal('localStorage', storage()); online(false); sent.rows = []; });
afterEach(() => vi.unstubAllGlobals());

const drain = async () => { online(true); await outbox.drain(); };
const course = { id: 'c1', name: 'Maths', credits: 1, semester: 'S1', color: null };
const W = { exam: 60, test: 40 };

describe('a queued course edit keeps what a newer edit leaves out (#440)', () => {
  it('weights set, then a rename before the drain: both reach the server', async () => {
    outbox.enqueue('upsert_subject', { ...course, kindWeights: W });
    outbox.enqueue('upsert_subject', { ...course, name: 'Maths A' }); // no kindWeights
    await drain();
    expect(sent.rows).toHaveLength(1);
    expect(sent.rows[0].row).toMatchObject({ name: 'Maths A', kind_weights: W });
  });

  it('a past course created offline and then edited still arrives archived, with its school year', async () => {
    outbox.enqueue('upsert_subject', { ...course, archivedAt: '2026-06-01T10:00:00.000Z', schoolYear: '2025/26' });
    outbox.enqueue('upsert_subject', { ...course, name: 'Maths B' });
    await drain();
    expect(sent.rows[0].row).toMatchObject({ name: 'Maths B', archived_at: '2026-06-01T10:00:00.000Z', school_year: '2025/26' });
  });

  it('an explicit null still clears', async () => {
    outbox.enqueue('upsert_subject', { ...course, kindWeights: W, archivedAt: '2026-06-01T10:00:00.000Z' });
    outbox.enqueue('upsert_subject', { ...course, kindWeights: null, archivedAt: null });
    await drain();
    expect(sent.rows[0].row).toMatchObject({ kind_weights: null, archived_at: null });
  });

  it('a grade keeps its queued kind', async () => {
    outbox.enqueue('upsert_grade', { id: 'g1', subjectId: 'c1', grade: 5, weight: 1, kind: 'exam', date: '2026-12-01' });
    outbox.enqueue('upsert_grade', { id: 'g1', subjectId: 'c1', grade: 6, weight: 1, date: '2026-12-01' });
    await drain();
    expect(sent.rows[0].row).toMatchObject({ grade: 6, kind: 'exam' });
  });

  it('two study-session patches both arrive', async () => {
    outbox.enqueue('update_session', { id: 's1', notes: 'chapter 4', subjectId: 'c1' });
    outbox.enqueue('update_session', { id: 's1', startedAt: '2026-12-01T10:00:00.000Z' });
    await drain();
    expect(sent.rows).toHaveLength(1);
    expect(sent.rows[0].row).toMatchObject({ notes: 'chapter 4', subject_id: 'c1', started_at: '2026-12-01T10:00:00.000Z' });
  });
});

describe('reconcile re-pushes a course with its weights (#440)', () => {
  const state = (kindWeights) => ({ courses: { c1: { ...course, kindWeights, updatedAt: '2026-12-01T10:00:00.000Z' } } });
  const subject = (s) => findUnsynced(s, {}).find((x) => x.kind === 'upsert_subject').payload;
  it('sends them when the course has them, and nothing (never null) when it does not', () => {
    expect(subject(state(W)).kindWeights).toEqual(W);
    expect(subject(state(null)).kindWeights).toBeUndefined();
  });
});

// StudyDesk#433 — a lesson deleted and imported again must reach the server alive.
describe('a timetable lesson brought back (#433)', () => {
  const lesson = { id: 't-1', termId: 'term', title: 'Maths', weekday: 1, startsAt: '08:15', endsAt: '09:00', room: '' };
  it('drops the unsent delete and clears the tombstone', async () => {
    outbox.enqueue('upsert_timetable', lesson);
    outbox.enqueue('delete_timetable', { id: 't-1' });
    outbox.enqueue('upsert_timetable', { ...lesson, deletedAt: null });
    outbox.enqueue('upsert_timetable', { ...lesson, room: 'R2' }); // a later edit keeps the revival
    await drain();
    expect(sent.rows).toHaveLength(1);
    expect(sent.rows[0].row).toMatchObject({ room: 'R2', deleted_at: null });
  });
  it('an ordinary edit never mentions deleted_at', async () => {
    outbox.enqueue('upsert_timetable', lesson);
    await drain();
    expect(sent.rows[0].row).not.toHaveProperty('deleted_at');
  });
});
