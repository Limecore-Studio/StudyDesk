// StudyDesk#524 — one form of address per language: French "vous", Brazilian
// Portuguese, Indonesian "kamu". A native reader still has to go over them.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const here = new URL('./', import.meta.url);
const json = (f) => JSON.parse(readFileSync(new URL(f, here), 'utf8'));
const strings = (x) => (typeof x === 'string' ? [x] : Object.values(x ?? {}).flatMap(strings));
// The lazy files are keyed by language, at the top or one level down.
const under = (x, lang) => (x && typeof x === 'object'
  ? Object.entries(x).flatMap(([k, v]) => (k === lang ? strings(v) : under(v, lang)))
  : []);
const all = (lang) => [
  ...strings(json(`locales/${lang}.json`)),
  ...readdirSync(here).filter((f) => f.endsWith('Strings.json')).flatMap((f) => under(json(f), lang)),
];

describe.each([
  ['fr', /(^|[\s«(—-])(tu|ton|ta|tes|toi|te|t’|t')([\s,.!?)»’']|$)/i],
  ['pt', /(^|[^\p{L}])(tu|teus?|tuas?|contigo|podes|tens|estás|ficheiros?|ecrã|telemóvel|utilizador|definições|registar|planear|cronómetro|a app|da app|na app)($|[^\p{L}])/iu],
  ['id', /\bAnda\b/],
])('%s', (lang, other) => {
  it('keeps to one form of address', () => {
    const found = all(lang);
    expect(found.length).toBeGreaterThan(900);
    expect(found.filter((s) => other.test(s))).toEqual([]);
  });
});
