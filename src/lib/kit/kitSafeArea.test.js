// Owner's phone check of 2.0.0: the full-screen forms ran under the status bar,
// and a sheet without buttons ended under the navigation bar.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./kit.css', import.meta.url), 'utf8');

describe('forms and sheets clear the phone\'s bars', () => {
  it('full-screen and side forms start below the status bar', () => {
    expect(css).toMatch(/\.kit-sheet--full,\.kit-sheet--side\{padding-top:var\(--safe-area-inset-top/);
  });
  it('the action bar ends above the navigation bar', () => {
    expect(css).toMatch(/\.kit-sheet-bar\{[^}]*calc\(12px \+ var\(--safe-area-inset-bottom/);
  });
  it('content without an action bar ends above the navigation bar', () => {
    expect(css).toMatch(/\.kit-sheet-body:last-child\{padding-bottom:calc\(20px \+ var\(--safe-area-inset-bottom/);
  });
});
