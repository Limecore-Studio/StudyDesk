import { describe, it, expect, vi, beforeEach } from 'vitest';

// limecore#136 — the cancel banner reads and deletes the user's own row, and
// a missing table (migration not applied) or any failure means "nothing".
const h = vi.hoisted(() => ({ rows: new Map(), selectError: null, deleteError: null, rlsBlocksDelete: false }));

vi.mock('./supabase.js', () => ({
  supabase: {
    from: () => {
      const q = { col: null, val: null };
      const chain = {
        select: () => chain,
        eq: (c, v) => { q.col = c; q.val = v; return chain; },
        maybeSingle: async () => (h.selectError
          ? { data: null, error: h.selectError }
          : { data: h.rows.has(q.val) ? { user_id: q.val, erase_after: h.rows.get(q.val) } : null, error: null }),
        delete: () => ({
          eq: async (c, v) => {
            if (h.deleteError) return { error: h.deleteError };
            if (!h.rlsBlocksDelete) h.rows.delete(v);
            return { error: null };
          },
        }),
      };
      return chain;
    },
  },
}));

const { fetchPendingDeletion, cancelPendingDeletion } = await import('./pendingDeletion.js');

beforeEach(() => {
  h.rows = new Map([['u1', '2026-12-11T10:00:00+00:00']]);
  h.selectError = null; h.deleteError = null; h.rlsBlocksDelete = false;
});

describe('pending deletion (limecore#136)', () => {
  it('reads the erase date of the user\'s own row, or null', async () => {
    expect(await fetchPendingDeletion('u1')).toBe('2026-12-11T10:00:00+00:00');
    expect(await fetchPendingDeletion('u2')).toBeNull();
    expect(await fetchPendingDeletion(null)).toBeNull();
  });

  it('a missing table or a failed read is "nothing pending"', async () => {
    h.selectError = { code: 'PGRST205', message: "Could not find the table 'public.pending_deletions'" };
    expect(await fetchPendingDeletion('u1')).toBeNull();
    h.selectError = { code: '', message: 'Failed to fetch' };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await fetchPendingDeletion('u1')).toBeNull();
    warn.mockRestore();
  });

  it('cancel deletes the row and confirms it is gone', async () => {
    expect(await cancelPendingDeletion('u1')).toBe(true);
    expect(h.rows.has('u1')).toBe(false);
  });

  it('a delete that removed nothing, or failed, is not reported as cancelled', async () => {
    h.rlsBlocksDelete = true;
    expect(await cancelPendingDeletion('u1')).toBe(false);
    h.rlsBlocksDelete = false; h.deleteError = { message: 'offline' };
    expect(await cancelPendingDeletion('u1')).toBe(false);
  });
});
