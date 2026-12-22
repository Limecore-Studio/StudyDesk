// StudyDesk#524 — "1 lessons" and "1 grades" in every language.
import { describe, it, expect } from 'vitest';
import i18next from 'i18next';
import { readFileSync } from 'node:fs';

const LANGS = ['en', 'fi', 'de', 'es', 'fr', 'pt', 'id', 'hi', 'zh', 'ar'];
const load = (l) => JSON.parse(readFileSync(new URL(`./locales/${l}.json`, import.meta.url), 'utf8'));

describe.each(LANGS)('%s counts', (lng) => {
  it.each(['tt.lessonsToday', 'an.nGrades'])('%s has a form for every count', async (key) => {
    const i18n = i18next.createInstance();
    await i18n.init({ lng, fallbackLng: false, resources: { [lng]: { translation: load(lng) } } });
    const forms = new Intl.PluralRules(lng).resolvedOptions().pluralCategories.filter((c) => !(c === 'many' && lng !== 'ar'));
    const [ns, name] = key.split('.');
    for (const c of forms) expect(load(lng)[ns][`${name}_${c}`], c).toBeTruthy();
    for (const count of [0, 1, 2, 3, 11, 100]) expect(i18n.t(key, { count })).not.toBe(key);
  });
});

it('one is singular in English', async () => {
  const i18n = i18next.createInstance();
  await i18n.init({ lng: 'en', resources: { en: { translation: load('en') } } });
  expect(i18n.t('tt.lessonsToday', { count: 1 })).toBe('1 lesson');
  expect(i18n.t('an.nGrades', { count: 1 })).toBe('1 grade');
});
