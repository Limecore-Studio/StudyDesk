// StudyDesk#491 — a lost answer to the attachment insert must not leave a row
// whose file was removed.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadAttachment } from './sync.js';

const S = vi.hoisted(() => ({ rows: [], files: [], insert: 'ok', lookup: 'ok' }));
vi.mock('./supabase.js', () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: 'u' } } }),
      getSession: async () => ({ data: { session: { user: { id: 'u' } } } }),
    },
    from: () => ({
      insert: async (row) => {
        if (S.insert !== 'refused') S.rows.push(row);
        return { error: S.insert === 'ok' ? null : new Error('Failed to fetch') };
      },
      select: () => ({
        eq: (col, v) => ({
          limit: async () => {
            if (S.lookup === 'throws') throw new Error('offline');
            if (S.lookup === 'error') return { data: null, error: new Error('500') };
            return { data: S.rows.filter((r) => r[col] === v), error: null };
          },
        }),
      }),
    }),
    storage: {
      from: () => ({
        upload: async (path) => { S.files.push(path); return { error: null }; },
        remove: async (paths) => { S.files = S.files.filter((p) => !paths.includes(p)); return { error: null }; },
      }),
    },
  },
}));

beforeEach(() => Object.assign(S, { rows: [], files: [], insert: 'ok', lookup: 'ok' }));
const upload = () => uploadAttachment({ assignmentId: 'a', file: { name: 'p.pdf', size: 3, type: 'application/pdf' } });

describe('uploadAttachment (#491)', () => {
  it('keeps the file and reports success when the row was saved and only the answer lost', async () => {
    S.insert = 'lost';
    const row = await upload();
    expect(S.files).toEqual([row.storagePath]);
    expect(S.rows.map((r) => r.id)).toEqual([row.id]);
  });

  it('removes the file when the server says there is no row', async () => {
    S.insert = 'refused';
    await expect(upload()).rejects.toThrow('Failed to fetch');
    expect(S.files).toEqual([]);
  });

  it.each(['error', 'throws'])('keeps the file when the server cannot be asked (%s)', async (lookup) => {
    Object.assign(S, { insert: 'lost', lookup });
    await expect(upload()).rejects.toThrow('Failed to fetch');
    expect(S.files).toEqual([S.rows[0].storage_path]);
  });
});
