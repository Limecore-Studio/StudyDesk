// StudyDesk#524 — the tray and the sign-in page were English in every language.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { labels, setLabels, callbackPage } = require('../electron/labels.cjs');
const STRINGS = JSON.parse(readFileSync(new URL('../src/i18n/desktopStrings.json', import.meta.url), 'utf8'));
const main = readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');

describe('desktop shell strings', () => {
  it('has every label in all ten languages', () => {
    const keys = Object.keys(labels()).filter((k) => k !== 'lang' && k !== 'dir').sort();
    expect(Object.keys(STRINGS)).toHaveLength(10);
    for (const strings of Object.values(STRINGS)) expect(Object.keys(strings).sort()).toEqual(keys);
  });

  it('uses what the app sends, escaped on the page', () => {
    setLabels({ ...STRINGS.ar, lang: 'ar', dir: 'rtl', quit: '', signedInBody: '<script>' });
    expect(labels().open).toBe(STRINGS.ar.open);
    expect(labels().quit).toBe('Quit');
    const page = callbackPage(true);
    expect(page).toContain('lang="ar" dir="rtl"');
    expect(page).toContain(STRINGS.ar.signedIn);
    expect(page).not.toContain('<script>');
    expect(callbackPage(false)).toContain(STRINGS.ar.failed);
    setLabels(null);
    expect(labels().open).toBe('Open StudyDesk');
  });

  it('leaves no English label in the main process', () => {
    expect(main).not.toMatch(/'(Glance widget|Open StudyDesk|Quit|Signed in|Sign-in failed)'/);
  });
});
