import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '../../i18n/index.js';
import SchoolSystemList from './SchoolSystemList.jsx';
import { SYSTEMS } from '../../systems/index.js';

// StudyDesk#447 — school system names and notes in the reader's language.
globalThis.React = React;
const STRINGS = JSON.parse(readFileSync(new URL('../../i18n/systemsStrings.json', import.meta.url), 'utf8'));

describe('school system texts', () => {
  it('are shown in the chosen language', async () => {
    i18n.addResourceBundle('de', 'translation', { sys: STRINGS.de ?? {} }, true, true);
    await i18n.changeLanguage('de');
    const html = renderToStaticMarkup(React.createElement(SchoolSystemList, { value: 'us', onChoose: () => {} }));
    await i18n.changeLanguage('en');
    expect(html).toContain('US-Highschool (GPA)');
    expect(html).toContain('keinen bundesweiten');
    expect(html).not.toContain('The United States has no federal');
  });

  it('every note has a string in all ten languages, and the English matches its definition', () => {
    const langs = Object.keys(STRINGS);
    expect(langs).toHaveLength(10);
    for (const system of SYSTEMS) {
      for (const [block, text] of Object.entries(system.conventionNotes ?? {})) {
        const key = STRINGS.en.notes[`${system.id}_${block}`] ? `${system.id}_${block}` : block;
        expect(STRINGS.en.notes[key], `${system.id}.${block}`).toBe(text);
        for (const lng of langs) expect(STRINGS[lng].notes[key], `${lng} ${key}`).toBeTruthy();
      }
    }
  });

  it('the selected marker is on the reading side in Arabic', () => {
    const css = readFileSync(new URL('./systems.css', import.meta.url), 'utf8');
    expect(css).toContain('[dir="rtl"] .sys-opt.on');
  });
});
