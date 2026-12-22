import { describe, it, expect } from 'vitest';
import { handle, GRACE_DAYS, WORKER_BATCH, NOTICES_PER_DAY } from '../supabase/functions/delete-account/handler.js';
import { deletionNotice } from '../supabase/functions/delete-account/email.js';

// limecore#136 (v1.23): delete-account schedules, it never erases at once.
// A stand-in for every outside call the handler makes.

const NOW = new Date('2026-12-04T10:00:00Z');

function deps({ rows: seed, ...over } = {}) {
  const calls = [];
  const rows = new Map(seed ?? []); // userId -> erase_after
  const d = {
    calls,
    rows,
    configured: true,
    now: () => NOW,
    getUser: async (token) => (token === 'good' ? { id: 'u1', email: 'a@example.com' } : null),
    schedule: async (userId, eraseAfter) => {
      calls.push(['schedule', userId, eraseAfter]);
      if (rows.has(userId)) return { erase_after: rows.get(userId), created: false };
      rows.set(userId, eraseAfter);
      return { erase_after: eraseAfter, created: true };
    },
    noticeAllowed: async () => true,
    sendNotice: async (to, req, after) => { calls.push(['notice', to, req.toISOString(), after.toISOString()]); return true; },
    workerSecretOk: async (s) => s === 'x'.repeat(64),
    dueUserIds: async (nowIso, limit) => [...rows].filter(([, at]) => at <= nowIso).map(([id]) => id).slice(0, limit),
    stillDue: async (id, nowIso) => rows.has(id) && rows.get(id) <= nowIso,
    erase: async (id) => { calls.push(['erase', id]); rows.delete(id); return { ok: true }; },
    log: { log: () => {}, error: (...a) => calls.push(['error', ...a]) },
    ...over,
  };
  return d;
}

const post = (body, headers = { Authorization: 'Bearer good' }) =>
  new Request('https://x/functions/v1/delete-account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

describe('delete-account user path (limecore#136)', () => {
  it('schedules 7 days out, emails once and erases nothing', async () => {
    const d = deps();
    const res = await handle(post({ confirm: true }), d);
    expect(res.status).toBe(200);
    const after = new Date(NOW.getTime() + GRACE_DAYS * 86_400_000).toISOString();
    expect(await res.json()).toEqual({ scheduled: true, erase_after: after });
    expect(d.calls.filter((c) => c[0] === 'erase')).toEqual([]);
    expect(d.calls.filter((c) => c[0] === 'notice')).toEqual([['notice', 'a@example.com', NOW.toISOString(), after]]);
  });

  it('the old v:2 body is scheduled too: nothing a token sends erases at once', async () => {
    const d = deps();
    const res = await handle(post({ confirm: true, v: 2 }), d);
    expect((await res.json()).scheduled).toBe(true);
    expect(d.calls.some((c) => c[0] === 'erase')).toBe(false);
  });

  it('a repeat keeps the first date and sends no second email', async () => {
    const d = deps({ rows: [['u1', '2026-12-08T00:00:00.000Z']] });
    const res = await handle(post({ confirm: true }), d);
    expect(await res.json()).toEqual({ scheduled: true, erase_after: '2026-12-08T00:00:00.000Z' });
    expect(d.calls.some((c) => c[0] === 'notice')).toBe(false);
  });

  it('a failed email is logged and the request still stands', async () => {
    const d = deps({ sendNotice: async () => false });
    const res = await handle(post({ confirm: true }), d);
    expect(res.status).toBe(200);
    expect(d.calls.some((c) => c[0] === 'error')).toBe(true);
    expect(JSON.stringify(d.calls.filter((c) => c[0] === 'error'))).not.toContain('a@example.com');
  });

  it('asking and cancelling in a loop stops emailing at the daily limit, and still schedules (limecore#150)', async () => {
    let hits = 0;
    const d = deps({ noticeAllowed: async (id, limit) => { expect(id).toBe('u1'); return ++hits <= limit; } });
    for (let i = 0; i < 20; i++) {
      const res = await handle(post({ confirm: true }), d);
      expect((await res.json()).scheduled).toBe(true);
      expect(d.rows.has('u1')).toBe(true);
      d.rows.delete('u1'); // Cancel deletion
    }
    expect(d.calls.filter((c) => c[0] === 'notice')).toHaveLength(NOTICES_PER_DAY);
    expect(JSON.stringify(d.calls.filter((c) => c[0] === 'error'))).not.toContain('a@example.com');
  });

  it('a repeat while one is pending does not use up the limit', async () => {
    let hits = 0;
    const d = deps({ noticeAllowed: async () => { hits++; return true; } });
    await handle(post({ confirm: true }), d);
    await handle(post({ confirm: true }), d);
    expect(hits).toBe(1);
  });

  it('refuses without a token, with a bad token, or without confirm', async () => {
    expect((await handle(post({ confirm: true }, {}), deps())).status).toBe(401);
    expect((await handle(post({ confirm: true }, { Authorization: 'Bearer bad' }), deps())).status).toBe(401);
    const d = deps();
    expect((await handle(post({ confirm: 'yes' }), d)).status).toBe(400);
    expect(d.calls).toEqual([]);
  });

  it('a body cannot name another user', async () => {
    const d = deps();
    await handle(post({ confirm: true, user_id: 'victim' }), d);
    expect(d.calls.find((c) => c[0] === 'schedule')[1]).toBe('u1');
  });

  it('a schedule failure is a 500, with no email', async () => {
    const d = deps({ schedule: async () => null });
    expect((await handle(post({ confirm: true }), d)).status).toBe(500);
    expect(d.calls.some((c) => c[0] === 'notice')).toBe(false);
  });

  it('OPTIONS, GET and a misconfigured deploy', async () => {
    expect((await handle(new Request('https://x', { method: 'OPTIONS' }), deps())).status).toBe(200);
    expect((await handle(new Request('https://x', { method: 'GET' }), deps())).status).toBe(405);
    expect((await handle(post({ confirm: true }), deps({ configured: false }))).status).toBe(500);
  });
});

describe('delete-account worker path', () => {
  const secret = { 'x-erasure-secret': 'x'.repeat(64) };
  const due = [['d1', '2026-12-01T00:00:00.000Z'], ['d2', '2026-12-04T09:59:59.000Z'], ['later', '2026-12-09T00:00:00.000Z']];

  it('needs the Vault secret; a user token is not enough', async () => {
    const d = deps({ rows: due });
    expect((await handle(post({ worker: true }, { 'x-erasure-secret': 'wrong' }), d)).status).toBe(403);
    expect((await handle(post({ worker: true }, { 'x-erasure-secret': '' }), d)).status).toBe(403);
    expect((await handle(post({ worker: true }, { 'x-erasure-secret': 'nope', Authorization: 'Bearer good' }), d)).status).toBe(403);
    expect(d.calls.some((c) => c[0] === 'erase')).toBe(false);
  });

  it('erases only what is due', async () => {
    const d = deps({ rows: due });
    const res = await handle(post({ worker: true }, secret), d);
    expect(await res.json()).toEqual({ erased: 2, failed: 0, skipped: 0, more: false });
    expect(d.calls.filter((c) => c[0] === 'erase').map((c) => c[1])).toEqual(['d1', 'd2']);
    expect(d.rows.has('later')).toBe(true);
  });

  it('skips a row cancelled after the list was read', async () => {
    const d = deps({ rows: due });
    d.stillDue = async (id) => id !== 'd1';
    const body = await (await handle(post({ worker: true }, secret), d)).json();
    expect(body).toMatchObject({ erased: 1, skipped: 1 });
    expect(d.calls.filter((c) => c[0] === 'erase').map((c) => c[1])).toEqual(['d2']);
  });

  it('is idempotent: a second run erases nothing more', async () => {
    const d = deps({ rows: due });
    await handle(post({ worker: true }, secret), d);
    const body = await (await handle(post({ worker: true }, secret), d)).json();
    expect(body).toEqual({ erased: 0, failed: 0, skipped: 0, more: false });
  });

  it('a failed erase is counted and left for the next run', async () => {
    const d = deps({ rows: due, erase: async () => ({ ok: false }) });
    const body = await (await handle(post({ worker: true }, secret), d)).json();
    expect(body).toMatchObject({ erased: 0, failed: 2 });
    expect(d.rows.has('d1')).toBe(true);
  });

  it('works in batches and says when more are left', async () => {
    const many = Array.from({ length: WORKER_BATCH + 3 }, (_, i) => [`u${i}`, '2026-12-01T00:00:00.000Z']);
    const d = deps({ rows: many });
    const body = await (await handle(post({ worker: true }, secret), d)).json();
    expect(body).toMatchObject({ erased: WORKER_BATCH, more: true });
  });

  it('an unreadable pending list is a 500, nothing erased', async () => {
    const d = deps({ rows: due, dueUserIds: async () => null });
    expect((await handle(post({ worker: true }, secret), d)).status).toBe(500);
  });
});

describe('the notice email', () => {
  it('names both dates and carries no link of any kind', () => {
    const { subject, text } = deletionNotice(NOW, new Date('2026-12-11T10:00:00Z'));
    expect(subject).toMatch(/scheduled for deletion/);
    expect(text).toContain('4 December 2026');
    expect(text).toContain('11 December 2026');
    expect(text).not.toMatch(/https?:|www\.|\.dev\b|\.com\b|href/i);
  });
});
