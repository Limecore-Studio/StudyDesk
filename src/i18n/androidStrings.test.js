// StudyDesk#524 — strings outside the WebView (widgets, shortcuts) come from
// res/values-<lang>/, so the app's locale files cannot cover them.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const res = new URL('../../android/app/src/main/res/', import.meta.url);
const read = (dir) => readFileSync(new URL(`${dir}/strings.xml`, res), 'utf8');
const names = (xml, prefix) => [...xml.matchAll(/<string name="([^"]+)"/g)].map((m) => m[1]).filter((n) => n.startsWith(prefix));
const english = read('values');
const languages = readdirSync(res).filter((d) => /^values-[a-z]{2}$/.test(d));

describe('Android resource strings', () => {
  it('cover every app language but English', () => expect(languages).toHaveLength(9));

  it.each(languages)('%s has every widget string', (dir) => {
    expect(names(read(dir), 'widget_')).toEqual(names(english, 'widget_'));
  });

  it.each(languages)('%s escapes its apostrophes', (dir) => {
    for (const [, text] of read(dir).matchAll(/<string name="[^"]+">([^<]*)<\/string>/g)) {
      expect(text).not.toMatch(/(^|[^\\])'/);
    }
  });
});
