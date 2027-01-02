// StudyDesk#606 — what goes into the desktop app. electron-builder packs every
// `dependencies` entry into app.asar, and the libraries the app is built from
// are already inside dist/. So `dependencies` is what electron/ loads at run
// time, and nothing else.
import { readFileSync, readdirSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8');
const pkg = JSON.parse(read('package.json'));

const loaded = new Set(readdirSync(new URL('electron/', ROOT))
  // build.cjs runs electron-builder; it is not part of the app.
  .filter((f) => f.endsWith('.cjs') && f !== 'build.cjs')
  .flatMap((f) => [...read(`electron/${f}`).matchAll(/require\(\s*'([^'.][^']*)'\s*\)/g)].map((m) => m[1]))
  .filter((name) => name !== 'electron' && !name.startsWith('node:') && !builtinModules.includes(name)));

describe('the desktop package', () => {
  it('depends on exactly what electron/ loads', () => {
    expect(Object.keys(pkg.dependencies).sort()).toEqual([...loaded].sort());
  });

  it('keeps the Chromium language files of the app languages only', () => {
    const chromium = { en: 'en-US', pt: 'pt-BR', zh: 'zh-CN' };
    const languages = readdirSync(new URL('src/i18n/locales/', ROOT))
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5));
    expect([...pkg.build.electronLanguages].sort()).toEqual(languages.map((l) => chromium[l] ?? l).sort());
  });
});
