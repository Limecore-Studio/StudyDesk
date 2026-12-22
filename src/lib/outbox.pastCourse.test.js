import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';

// StudyDesk#470 — a past course added, restored and edited offline stays
// restored. Real outbox and push functions; Supabase is a stand-in.
const sent = vi.hoisted(() => ({ rows: [], missing: null }));
vi.mock('./supabase.js', () => {
  const from = (table) => ({
    upsert(row) {
      if (sent.missing && sent.missing in row) return Promise.resolve({ error: { code: 'PGRST204', message: sent.missing } });
      sent.rows.push({ table, row: { ...row } });
      return Promise.resolve({ error: null });
    },
  });
  return { supabase: { from, auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) } } };
});

const outbox = await import('./outbox.js');
const { reducer: appReducer } = await import('./appReducer.js');

const online = (on) => vi.stubGlobal('navigator', { onLine: on });
function storage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
}
beforeEach(() => { vi.stubGlobal('localStorage', storage()); online(false); sent.rows = []; sent.missing = null; });
afterEach(() => vi.unstubAllGlobals());

const T1 = '2026-12-01T10:00:00.000Z';
const course = { id: 'c1', name: 'Maths', credits: 1, semester: 'S1', color: null };

describe('a past course', () => {
  it('records when it was archived, here and in the queued push', () => {
    const state = appReducer({ courses: {} }, { type: 'ADD_COURSE', ...course, archivedAt: T1 });
    expect(state.courses.c1.archivedEditedAt).toBe(T1);
    const view = readFileSync(new URL('../features/grades/GradesView.jsx', import.meta.url), 'utf8');
    expect(view).toContain('archivedEditedAt: stamp,\n      });');
  });

  it('keeps that time when a later edit joins the queued push', async () => {
    outbox.enqueue('upsert_subject', { ...course, archivedAt: T1, archivedEditedAt: T1 });
    outbox.enqueue('upsert_subject', { ...course, name: 'Maths A' });
    online(true); await outbox.drain();
    expect(sent.rows[0].row).toMatchObject({ name: 'Maths A', archived_edited_at: T1 });
  });

  it('is still pushed to a server without the column', async () => {
    sent.missing = 'archived_edited_at';
    outbox.enqueue('upsert_subject', { ...course, archivedAt: T1, archivedEditedAt: T1 });
    online(true); await outbox.drain();
    expect(sent.rows.map((r) => r.row.archived_at)).toEqual([T1]);
  });
});
