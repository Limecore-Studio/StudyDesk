import { describe, it, expect, vi, beforeEach } from 'vitest';

// StudyDesk#365 — breaks on the device: a save and a delete each queue one
// snapshot (a delete is a tombstone), a guest queues nothing, a pull keeps the
// newer of each and pushes what the server lacks, and a wipe empties memory.

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.window = { addEventListener() {}, removeEventListener() {} };

const H = vi.hoisted(() => ({ session: true, pulled: [], queue: [] }));

vi.mock('./supabase.js', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: H.session ? { user: { id: 'u' } } : null } }) } },
}));
vi.mock('./breakSync.js', () => ({ pullBreaks: async () => H.pulled }));
vi.mock('./outbox.js', () => ({ enqueue: (kind, payload) => H.queue.push({ kind, payload }) }));

const { markLocalDataReplaced } = await import('./deviceOwner.js');
const breakStore = await import('./breakStore.js');

beforeEach(() => {
  H.session = true;
  H.pulled = [];
  H.queue.length = 0;
});

describe('breakStore', () => {
  it('saves, edits and deletes through one queued kind', async () => {
    const id = await breakStore.saveBreak({ name: ' Summer ', startDate: '2026-06-01', endDate: '2026-08-09' });
    expect(breakStore.getBreaks().find((b) => b.id === id)).toMatchObject({ name: 'Summer', deletedAt: null });
    await breakStore.saveBreak({ id, name: 'Summer break', startDate: '2026-06-01', endDate: '2026-08-10' });
    const cut = breakStore.removeBreak(id);
    // StudyDesk#528: written here only; the caller sends it when the undo window closes.
    expect(H.queue).toHaveLength(2);
    cut.undo();
    expect(breakStore.getBreaks().find((b) => b.id === id)).toMatchObject({ name: 'Summer break', deletedAt: null });
    breakStore.removeBreak(id);
    expect(H.queue.map((q) => q.kind)).toEqual(['upsert_break', 'upsert_break']);
    expect(H.queue[1].payload).toMatchObject({ id, name: 'Summer break', endDate: '2026-08-10' });
    expect(cut.entry.deletedAt).toBeTruthy();
    expect(JSON.parse(store.get('sd-breaks')).entries.find((b) => b.id === id).deletedAt).toBeTruthy();
  });

  it('a guest keeps breaks on the device and queues nothing', async () => {
    H.session = false;
    await breakStore.saveBreak({ name: 'Guest', startDate: '2026-05-01', endDate: '2026-05-01' });
    expect(H.queue).toEqual([]);
  });

  it('a pull merges and pushes what the server lacks', async () => {
    const local = await breakStore.saveBreak({ name: 'Local', startDate: '2026-04-01', endDate: '2026-04-02' });
    H.queue.length = 0;
    H.pulled = [{ id: 'remote', name: 'Remote', startDate: '2026-02-01', endDate: '2026-02-05', termId: null, updatedAt: '2026-11-01T00:00:00Z', deletedAt: null }];
    await breakStore.refreshBreaks();
    const ids = breakStore.getBreaks().map((b) => b.id);
    expect(ids).toContain('remote');
    expect(H.queue.map((q) => q.payload.id)).toContain(local);
    expect(H.queue.map((q) => q.payload.id)).not.toContain('remote');
  });

  it('a wipe empties memory, and a pull that started before it is dropped', async () => {
    H.pulled = [{ id: 'late', name: 'Late', startDate: '2026-02-01', endDate: '2026-02-05', termId: null, updatedAt: '2026-11-01T00:00:00Z', deletedAt: null }];
    const pull = breakStore.refreshBreaks();
    store.delete('sd-breaks');
    markLocalDataReplaced();
    await pull;
    expect(breakStore.getBreaks()).toEqual([]);
  });
});
