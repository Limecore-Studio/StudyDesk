// limecore#159: dropdowns and dates use the app's own pickers, which follow the
// theme and look the same on every device. Time fields keep the system clock.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('form fields', () => {
  it('has no browser dropdown or date field', () => {
    const root = new URL('../../', import.meta.url);
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(jsx|tsx)$/.test(f));
    expect(files.length).toBeGreaterThan(20);
    const found = files.filter((f) => {
      const code = readFileSync(new URL(f.replaceAll('\\', '/'), root), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/.*$/gm, '');
      return /<select[\s>]|type=["'](date|datetime-local|month|week)["']/.test(code);
    });
    expect(found).toEqual([]);
  });
});
