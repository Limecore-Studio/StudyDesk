import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// StudyDesk#465 — text bugs seen on a phone and in Arabic.
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const SIDEBAR = /sidebar|Seitenleiste|sivupalk|barre latérale|barra lateral|bilah samping|साइडबार|侧边栏|الشريط الجانبي/i;

describe('grades with no courses', () => {
  it('names no sidebar in any language, and offers a button', () => {
    for (const lng of ['en', 'de', 'fi', 'fr', 'es', 'pt', 'id', 'hi', 'zh', 'ar']) {
      expect(JSON.parse(read(`../../i18n/locales/${lng}.json`)).gv.noCoursesBody, lng).not.toMatch(SIDEBAR);
    }
    expect(read('./GradesView.jsx')).toContain('onClick={onAddCourse}');
    expect(read('../../App.jsx')).toContain('addTick={addGradeTick} onAddCourse=');
  });
});

describe('“.ics” in Arabic', () => {
  it('keeps its dot in front: a left-to-right mark before it', () => {
    const ar = JSON.parse(read('../../i18n/ttImportStrings.json')).ar;
    for (const text of [ar.file, ar.intro, ar.err.cors, ar.err.notCalendar]) {
      expect(text).toContain('\u200e.ics');
    }
  });
});
