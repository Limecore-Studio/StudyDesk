import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// limecore#147: an optimiser once stripped the gradient ids from the StudyDesk
// logo, and the book's pages turned black. Every url(#x) needs its id="x".
describe('sign-in logos', () => {
  const dir = new URL('./', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.svg'));
  it.each(files)('%s defines everything it refers to', (file) => {
    const svg = readFileSync(new URL(file, dir), 'utf8');
    const ids = new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    const used = [...svg.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]);
    expect(used.filter((id) => !ids.has(id))).toEqual([]);
  });
  it('covers the two logos', () => expect(files).toEqual(['nexus-tile.svg', 'studydesk-tile.svg']));
});
