import { describe, it, expect, vi } from 'vitest';

// sync.js loads on demand. When that load fails (the web, after a deploy) the
// queue must stay as it was: no attempt used up, nothing quarantined.
vi.mock('./sync.js', () => { throw new Error('chunk gone'); });

const outbox = await import('./outbox.js');

describe('a drain whose push code cannot load', () => {
  it('leaves every queued item untouched', async () => {
    const m = new Map();
    vi.stubGlobal('localStorage', { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) });
    vi.stubGlobal('navigator', { onLine: false });
    outbox.enqueue('upsert_subject', { id: 'c1', name: 'Maths' });
    vi.stubGlobal('navigator', { onLine: true });
    for (let i = 0; i < 6; i++) await outbox.drain();
    const [item] = outbox.queuedItems();
    expect([item.attempts, item.quarantined ?? false]).toEqual([0, false]);
    vi.unstubAllGlobals();
  });
});
