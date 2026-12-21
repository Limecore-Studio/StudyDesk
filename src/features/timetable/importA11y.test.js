import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import i18n from '../../i18n/index.js';
import '../../i18n/ttImportStrings.js';

// StudyDesk#446 — the import and final-result sheets.
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('import sheet', () => {
  // The sheet renders through a portal (no DOM in these tests): read the source.
  it('has a file button the keyboard reaches and a left-to-right link field', () => {
    const jsx = read('./ImportSheet.jsx');
    expect(jsx).toMatch(/<button type="button" className="[^"]*tti-file"/);
    expect(jsx).toContain('type="url" dir="ltr"');
  });

  it('says one lesson in the singular', () => {
    for (const key of ['found', 'do', 'done']) {
      expect(i18n.t(`tti.${key}`, { count: 1, lng: 'en' })).toMatch(/1 (weekly )?lesson\b/);
    }
    expect(i18n.t('tti.do', { count: 2, lng: 'en' })).toBe('Import 2 lessons');
  });

  it('isolates lesson times, and the weekday column can grow', () => {
    expect(read('./ImportSheet.jsx').match(/className="tti-time">\{iso\(/g)).toHaveLength(2);
    expect(read('../../styles/timetable.css')).toContain('min-width:36px');
  });

  it('status colours follow the theme', () => {
    const css = read('../systems/diploma.css') + read('../../styles/timetable.css');
    expect(css).not.toMatch(/#b91c1c|#15803d/);
  });
});
