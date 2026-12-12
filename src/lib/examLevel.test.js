import { describe, it, expect, beforeEach, vi } from 'vitest';

// #389 (v1.24): exams get a 1–5 level, a time and their own study start.

// A stand-in for public.exams. `known` is the set of columns the table has:
// without the migration PostgREST rejects a row naming any other column with
// PGRST204, which is what the tolerant upsert must survive.
const DB = vi.hoisted(() => ({ rows: new Map(), upserts: [], known: null }));
vi.mock('./supabase.js', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: () => ({
      upsert(row) {
        DB.upserts.push(row);
        if (DB.known && Object.keys(row).some((k) => !DB.known.has(k))) {
          return Promise.resolve({ error: { code: 'PGRST204', message: 'unknown column' } });
        }
        DB.rows.set(row.id, { ...(DB.rows.get(row.id) || {}), ...row });
        return Promise.resolve({ error: null });
      },
    }),
  },
}));
vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });

const { LEVEL_DAYS, LEVEL_NAME, NAME_LEVEL, DIFFICULTY_DAYS, examLevel } = await import('./examDifficulty.js');
const { studyStartDate } = await import('./deadlines.js');
const { studyWindowStart } = await import('./calendar.js');
const { reducer } = await import('./appReducer.js');
const { upsertExam } = await import('./sync.js');
const { applyRemotePull } = await import('./merge.js');

beforeEach(() => { DB.rows.clear(); DB.upserts.length = 0; DB.known = null; });

describe('the 1–5 level and the four names (#389)', () => {
  it('maps the names both ways, the same as the migration', () => {
    expect(NAME_LEVEL).toEqual({ easy: 1, medium: 3, hard: 4, brutal: 5 });
    expect(LEVEL_NAME.slice(1)).toEqual(['easy', 'medium', 'medium', 'hard', 'brutal']);
    for (const name of Object.keys(NAME_LEVEL)) expect(LEVEL_NAME[NAME_LEVEL[name]]).toBe(name);
  });
  it('keeps every existing exam on its old lead time', () => {
    for (const [name, days] of Object.entries(DIFFICULTY_DAYS)) {
      expect(LEVEL_DAYS[examLevel({ difficulty: name })]).toBe(days);
    }
    expect(examLevel({})).toBe(3); // no difficulty was medium
  });
  it('lets a stored level win over the name', () => {
    expect(examLevel({ level: 2, difficulty: 'medium' })).toBe(2);
  });
});

describe('study start: derived or set (#389)', () => {
  const exam = { dueDate: '2026-12-20', difficulty: 'hard' };
  it('is derived from the level when not set', () => {
    expect(studyStartDate(exam)).toBe('2026-12-06');
    expect(studyStartDate({ ...exam, level: 2 })).toBe('2026-12-15');
  });
  it('uses the set date, in the calendar too', () => {
    const own = { ...exam, studyStart: '2026-12-01' };
    expect(studyStartDate(own)).toBe('2026-12-01');
    expect(studyWindowStart(own)).toBe('2026-12-01');
  });
  it('ignores a set date after the exam (an old build moved the exam)', () => {
    expect(studyStartDate({ ...exam, dueDate: '2026-11-30', studyStart: '2026-12-01' })).toBe('2026-11-16');
  });
  it('has no start without an exam date', () => {
    expect(studyStartDate({ difficulty: 'hard', studyStart: '2026-12-01' })).toBe(null);
  });
});

describe('the reducer (#389)', () => {
  const base = { exams: [] };
  it('stores level, time and start on add, and edits them', () => {
    let s = reducer(base, { type: 'ADD_EXAM', id: 'e1', courseId: 'c1', title: 'T', dueDate: '2026-12-20', level: 2, difficulty: 'medium', examTime: '09:00', studyStart: '2026-12-10' });
    expect(s.exams[0]).toMatchObject({ level: 2, difficulty: 'medium', examTime: '09:00', studyStart: '2026-12-10' });
    s = reducer(s, { type: 'EDIT_EXAM', id: 'e1', level: 5, difficulty: 'brutal', studyStart: '' });
    expect(s.exams[0]).toMatchObject({ level: 5, difficulty: 'brutal', examTime: '09:00', studyStart: '', title: 'T' });
  });
  it('a named pill clears the level, so the name decides', () => {
    let s = reducer(base, { type: 'ADD_EXAM', id: 'e1', courseId: 'c1', title: 'T', dueDate: '2026-12-20', level: 2 });
    s = reducer(s, { type: 'UPDATE_EXAM_DIFFICULTY', id: 'e1', difficulty: 'hard' });
    expect(examLevel(s.exams[0])).toBe(4);
  });
});

describe('sync round trip (#389)', () => {
  const exam = { id: 'e1', courseId: 'c1', title: 'Mechanics', dueDate: '2026-12-20', difficulty: 'medium', level: 2, examTime: '09:30', studyStart: '2026-12-12', notes: '', done: false, topics: [], updatedAt: '2026-12-11T10:00:00.000Z' };

  it('sends the level with its matching name, and comes back the same', async () => {
    await upsertExam(exam);
    const row = DB.rows.get('e1');
    expect(row).toMatchObject({ difficulty: 'medium', difficulty_level: 2, study_start: '2026-12-12' });
    expect(row.exam_time).toMatch(/^09:30/);
    const back = applyRemotePull({ exams: [] }, { exams: [{ ...row, exam_time: '09:30:00', updated_at: row.updated_at }] }).exams[0];
    expect(back).toMatchObject({ level: 2, difficulty: 'medium', examTime: '09:30', studyStart: '2026-12-12' });
  });

  it('derives the level from the name for an exam that has none', async () => {
    await upsertExam({ ...exam, level: null, difficulty: 'brutal' });
    expect(DB.rows.get('e1')).toMatchObject({ difficulty: 'brutal', difficulty_level: 5 });
  });

  it('keeps the row when the migration is not applied yet', async () => {
    DB.known = new Set(['id', 'user_id', 'subject_id', 'title', 'due_date', 'difficulty', 'notes', 'done', 'topics', 'updated_at']);
    await upsertExam(exam);
    const row = DB.rows.get('e1');
    expect(row).toMatchObject({ title: 'Mechanics', difficulty: 'medium' });
    expect(row).not.toHaveProperty('difficulty_level');
    // Pulled back from that table the exam keeps working on its name.
    const back = applyRemotePull({ exams: [] }, { exams: [row] }).exams[0];
    expect(back).toMatchObject({ level: null, examTime: '', studyStart: '' });
    expect(examLevel(back)).toBe(3);
  });

});
