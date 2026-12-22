import { describe, it, expect, vi } from 'vitest';

// StudyDesk#482 — a push module that cannot load uses no attempt.
vi.mock('./sync.js', () => ({}));
vi.mock('./breakSync.js', () => { throw new Error('chunk gone'); });
vi.mock('./gpaOfficialSync.js', () => { throw new Error('chunk gone'); });

const outbox = await import('./outbox.js');

describe('a drain whose holiday or official-GPA code cannot load', () => {
  it('leaves those items untouched', async () => {
    const m = new Map();
    vi.stubGlobal('localStorage', { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) });
    vi.stubGlobal('navigator', { onLine: false });
    outbox.enqueue('upsert_break', { id: 'b1' });
    outbox.enqueue('upsert_gpa_official', { id: 'g1' });
    vi.stubGlobal('navigator', { onLine: true });
    for (let i = 0; i < 6; i++) await outbox.drain();
    expect(outbox.queuedItems().map((it) => [it.attempts, it.quarantined ?? false])).toEqual([[0, false], [0, false]]);
    vi.unstubAllGlobals();
  });
});
