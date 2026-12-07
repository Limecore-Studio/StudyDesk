import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import i18n from 'i18next';

// limecore#136 — the on-demand deletion strings: every app language has every
// key, with the same {{placeholders}} as English, and registering them never
// creates a bundle for a language that is not loaded yet.
const STRINGS = JSON.parse(readFileSync(new URL('./deletionStrings.json', import.meta.url), 'utf8'));
const LOCALES = readdirSync(new URL('./locales/', import.meta.url)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
const vars = (s) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort().join(',');

describe('deletionStrings', () => {
  it('covers all 10 app languages with every key and the same placeholders', () => {
    expect(LOCALES.length).toBe(10);
    const keys = Object.keys(STRINGS.en);
    for (const lng of LOCALES) {
      expect(Object.keys(STRINGS[lng] ?? {}), lng).toEqual(keys);
      for (const k of keys) expect(vars(STRINGS[lng][k]), `${lng}.${k}`).toBe(vars(STRINGS.en[k]));
    }
  });

  it('merges into loaded languages only', async () => {
    await i18n.init({ resources: { en: { translation: { deletion: { keep: 'x' } } } }, lng: 'en', fallbackLng: 'en' });
    await import('./deletionStrings.js');
    expect(i18n.t('deletion.cancel')).toBe('Cancel deletion');
    expect(i18n.t('deletion.keep')).toBe('x');
    expect(i18n.hasResourceBundle('fi', 'translation')).toBe(false);
  });
});
