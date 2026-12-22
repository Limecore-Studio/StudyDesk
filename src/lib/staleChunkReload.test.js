import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import * as chunks from './staleChunkReload.js';

// StudyDesk#472 — a background load that fails must not reload the page.
let handler;
const reload = vi.fn();
beforeEach(() => {
  const m = new Map();
  vi.stubGlobal('window', { addEventListener: (_n, fn) => { handler = fn; }, location: { reload } });
  vi.stubGlobal('sessionStorage', { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) });
  chunks.installStaleChunkReload();
});
afterEach(() => { vi.unstubAllGlobals(); reload.mockClear(); });

/** What Vite's preload helper does when a chunk fails: an event, then an error
 *  unless a listener prevented it (then the import resolves to undefined). */
const failingImport = async () => {
  let prevented = false;
  handler({ preventDefault: () => { prevented = true; } });
  if (!prevented) throw new Error('Failed to fetch dynamically imported module');
  return undefined;
};

describe('a chunk that does not load', () => {
  it('reloads for a view the user asked for', async () => {
    await failingImport();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('rejects without a reload when loaded in the background', async () => {
    await expect(chunks.quietly(failingImport)).rejects.toThrow('dynamically imported');
    expect(reload).not.toHaveBeenCalled();
    await expect(chunks.quietly(async () => undefined)).rejects.toThrow('chunk failed to load');
  });

  it('every load of the sync layer is a background one', () => {
    for (const file of ['outbox.js', 'counterStore.js', '../App.jsx', '../features/plan/Attachments.jsx', '../features/plan/useAttachmentDrop.js']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      const loads = source.match(/.{0,18}\bimport\([^)]*(sync|reconcile|liveSync|focusSync)\.js['"]\)/g) ?? [];
      expect(loads.length, file).toBeGreaterThan(0);
      for (const load of loads) expect(load, file).toContain('quietly(() => ');
    }
  });
});
