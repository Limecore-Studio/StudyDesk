// StudyDesk#503 — the restored course has lost its exams and other homework,
// and the notice has to say so, in every language.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const EXAMS = { en: 'exams', fi: 'kokeet', de: 'Prüfungen', es: 'exámenes', fr: 'examens', pt: 'provas', id: 'Ujian', hi: 'परीक्षाएँ', zh: '考试', ar: 'اختباراته' };
const DELETED = { en: 'deleted', fi: 'poistettiin', de: 'gelöscht', es: 'eliminaron', fr: 'supprimés', pt: 'excluídas', id: 'dihapus', hi: 'हटा', zh: '删除', ar: 'حُذفت' };

describe('the notice for a restored course', () => {
  it.each(Object.keys(EXAMS))('%s says the exams are gone and names the course', (lang) => {
    const text = JSON.parse(readFileSync(new URL(`./locales/${lang}.json`, import.meta.url), 'utf8')).av.flash.courseKept;
    expect(text).toContain('{{course}}');
    expect(text).toContain(EXAMS[lang]);
    expect(text).toContain(DELETED[lang]);
  });
});
