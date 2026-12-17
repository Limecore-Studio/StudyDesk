import { describe, it, expect } from 'vitest';
import { archiveOptions, termMembers, archiveTags, archivedGroups } from './termArchive.js';
import { reducer, INITIAL } from './appReducer.js';

// StudyDesk#351 — a term with no periods (the owner's half-year terms) can be
// archived as a whole, at whatever level the schedule has.

const terms = [
  { id: 'y', level: 'year', name: '2026/27', parentId: null, position: 0 },
  { id: 's1', level: 'semester', name: 'Syksy', parentId: 'y', position: 0 },
  { id: 's2', level: 'semester', name: 'Kevät', parentId: 'y', position: 1 },
  // A semester WITH periods, to check the old shape still works.
  { id: 'y2', level: 'year', name: '2025/26', parentId: null, position: 0 },
  { id: 's3', level: 'semester', name: 'Syksy', parentId: 'y2', position: 0 },
  { id: 'p1', level: 'period', name: 'Jakso 1', parentId: 's3', position: 0 },
];
const course = (id, extra = {}) => ({ id, name: id, color: '#123', credits: 1, semester: null, schoolYear: null, archivedAt: null, deletedAt: null, ...extra });

describe('archiveOptions', () => {
  it('lists every term in tree order with its depth and year, plus untracked year tags', () => {
    const courses = { a: course('a', { schoolYear: '2024/25' }), b: course('b', { schoolYear: '2026/27' }) };
    const opts = archiveOptions(terms, courses);
    expect(opts.map((o) => [o.key, o.level, o.depth, o.yearName])).toEqual([
      ['term:y2', 'year', 0, '2025/26'],
      ['term:s3', 'semester', 1, '2025/26'],
      ['term:p1', 'period', 2, '2025/26'],
      ['term:y', 'year', 0, '2026/27'],
      ['term:s1', 'semester', 1, '2026/27'],
      ['term:s2', 'semester', 1, '2026/27'],
      // 2024/25 is only a tag on a course; 2026/27 is already a term.
      ['year:2024/25', 'year', 0, '2024/25'],
    ]);
  });
  it('offers nothing to a user with no terms and no tags', () => {
    expect(archiveOptions([], { a: course('a') })).toEqual([]);
  });
});

describe('termMembers', () => {
  const opt = (id) => archiveOptions(terms, {}).find((o) => o.termId === id);

  it('a semester with no periods: its lessons decide, a year-long course is left out', () => {
    const courses = { math: course('math'), bio: course('bio'), hist: course('hist'), none: course('none') };
    const entries = [
      { id: 'e1', termId: 's1', subjectId: 'math' },
      { id: 'e2', termId: 's1', subjectId: 'bio' },
      { id: 'e3', termId: 's2', subjectId: 'bio' }, // bio runs all year
      { id: 'e4', termId: 's1', subjectId: 'hist', deletedAt: '2026-01-01' },
    ];
    expect([...termMembers(opt('s1'), { courses, terms, entries })]).toEqual(['math']);
  });

  it('a Period tag naming the term (or a term inside it) counts, in the same year only', () => {
    const courses = {
      a: course('a', { semester: 'Syksy', schoolYear: '2026/27' }),
      b: course('b', { semester: 'Syksy', schoolYear: '2025/26' }),
      c: course('c', { semester: 'syksy ' }),
    };
    expect([...termMembers(opt('s1'), { courses, terms, entries: [] })].sort()).toEqual(['a', 'c']);
    // The 2025/26 semester holds Jakso 1, so its tag counts there.
    const d = { d: course('d', { semester: 'Jakso 1', schoolYear: '2025/26' }) };
    expect([...termMembers(opt('s3'), { courses: d, terms, entries: [] })]).toEqual(['d']);
  });

  it('a year takes every course with that school year, and never an archived or deleted one', () => {
    const courses = {
      a: course('a', { schoolYear: '2026/27', semester: 'Syksy' }),
      b: course('b', { schoolYear: '2026/27', archivedAt: 'x' }),
      c: course('c', { schoolYear: '2026/27', deletedAt: 'x' }),
    };
    expect([...termMembers(opt('y'), { courses, terms, entries: [] })]).toEqual(['a']);
    const tagOnly = archiveOptions([], { z: course('z', { schoolYear: '2024/25' }) })[0];
    expect([...termMembers(tagOnly, { courses: { z: course('z', { schoolYear: '2024/25' }) }, terms: [], entries: [] })]).toEqual(['z']);
  });
});

describe('archiveTags', () => {
  const opts = archiveOptions(terms, {});
  const s1 = opts.find((o) => o.termId === 's1');
  const y = opts.find((o) => o.termId === 'y');

  it('fills only empty tags: a semester gives its name and its year', () => {
    expect(archiveTags(s1, course('a'))).toEqual({ semester: 'Syksy', schoolYear: '2026/27' });
    expect(archiveTags(s1, course('a', { semester: 'Own tag' }))).toEqual({ semester: 'Own tag', schoolYear: '2026/27' });
    expect(archiveTags(s1, course('a', { semester: 'Own', schoolYear: 'Mine' }))).toBeNull();
  });
  it('a year fills only the school year', () => {
    expect(archiveTags(y, course('a'))).toEqual({ semester: null, schoolYear: '2026/27' });
  });
});

describe('archivedGroups', () => {
  it('groups by school year and period, so the same period name in two years stays apart', () => {
    const courses = {
      a: course('a', { archivedAt: 'x', semester: 'Jakso 1', schoolYear: '2025/26' }),
      b: course('b', { archivedAt: 'x', semester: 'Jakso 1', schoolYear: '2026/27' }),
      c: course('c', { archivedAt: 'x', schoolYear: '2026/27' }),
      d: course('d', { archivedAt: 'x' }),
      e: course('e'),
    };
    expect(archivedGroups(courses).map((g) => [g.schoolYear, g.semester, g.courses.map((c) => c.id)])).toEqual([
      ['2026/27', 'Jakso 1', ['b']],
      ['2026/27', null, ['c']],
      ['2025/26', 'Jakso 1', ['a']],
      [null, null, ['d']],
    ]);
  });
});

describe('archiving a term through the per-course reducer cases', () => {
  const state = { ...INITIAL, courses: { a: course('a', { updatedAt: 'u0' }), b: course('b', { updatedAt: 'u0' }), c: course('c', { archivedAt: 'old' }) } };

  it('a tag is a content edit, the archive keeps its own stamp, and restore undoes only it', () => {
    let next = reducer(state, { type: 'EDIT_COURSE', id: 'a', name: 'a', color: '#123', semester: 'Syksy', schoolYear: '2026/27' });
    next = reducer(next, { type: 'ARCHIVE_COURSE', id: 'a', stamp: 'S' });
    next = reducer(next, { type: 'ARCHIVE_COURSE', id: 'b', stamp: 'S' });
    expect(next.courses.a).toMatchObject({ archivedAt: 'S', archivedEditedAt: 'S', semester: 'Syksy', schoolYear: '2026/27' });
    expect(next.courses.a.updatedAt).not.toBe('u0');
    expect(next.courses.b).toMatchObject({ archivedAt: 'S', updatedAt: 'u0', semester: null });
    next = reducer(next, { type: 'RESTORE_COURSE', id: 'c', stamp: 'R' });
    expect(next.courses.c).toMatchObject({ archivedAt: null, archivedEditedAt: 'R' });
    expect(next.courses.a.archivedAt).toBe('S');
  });
});
