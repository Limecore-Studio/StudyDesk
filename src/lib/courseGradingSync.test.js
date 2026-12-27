// StudyDesk#261, #225 — a course's terms and scale on their way to the server
// and back, with and without the columns.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => ({ rows: [], missing: [] }));
vi.mock('./supabase.js', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }), getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
    from: () => ({
      upsert: async (row) => {
        const column = sent.missing.find((c) => c in row);
        if (column) return { error: { code: 'PGRST204', message: `Could not find the '${column}' column` } };
        sent.rows.push({ ...row });
        return { error: null };
      },
    }),
  },
}));

const { upsertSubject } = await import('./sync.js');
const { applyRemotePull } = await import('./merge.js');
const { findUnsynced } = await import('./reconcile.js');

const termWeights = [{ id: 't1', name: 'Autumn', from: '2026-08-10', weight: 1 }, { id: 't2', name: 'Spring', from: '2027-01-07', weight: 2 }];
const gradeScale = { min: 0, max: 20, passMark: 10, direction: 'up', name: '' };
const EARLY = '2026-12-01T00:00:00.000Z'; const LATE = '2026-12-02T00:00:00.000Z';
const pull = (course, row) => applyRemotePull(
  { courses: course ? { c: { id: 'c', name: 'Maths', ...course } } : {}, grades: [] },
  { subjects: [{ id: 'c', name: 'Maths', ...row }], grades: [], sessions: [] },
).courses.c;

beforeEach(() => { sent.rows = []; sent.missing = []; });

describe('saving', () => {
  it('sends them when they are given, and leaves them out when they are not', async () => {
    await upsertSubject({ id: 'c', name: 'Maths', termWeights, gradeScale });
    await upsertSubject({ id: 'c', name: 'Maths', termWeights: null });
    await upsertSubject({ id: 'c', name: 'Maths' });
    expect(sent.rows[0]).toMatchObject({ term_weights: termWeights, grade_scale: gradeScale });
    expect(sent.rows[1]).toMatchObject({ term_weights: null });
    expect(sent.rows[1]).not.toHaveProperty('grade_scale');
    expect(sent.rows[2]).not.toHaveProperty('term_weights');
  });
  it('a server without the columns still gets the course', async () => {
    sent.missing = ['term_weights', 'grade_scale'];
    await upsertSubject({ id: 'c', name: 'Maths', kindWeights: { exam: 1 }, termWeights, gradeScale });
    expect(sent.rows).toHaveLength(1);
    expect(sent.rows[0]).toMatchObject({ name: 'Maths', kind_weights: { exam: 1 } });
    expect(sent.rows[0]).not.toHaveProperty('term_weights');
  });
  it('a course the server never got is repaired with both', () => {
    const state = { courses: { c: { id: 'c', name: 'Maths', updatedAt: EARLY, termWeights, gradeScale }, d: { id: 'd', name: 'Art', updatedAt: EARLY } } };
    const [c, d] = findUnsynced(state, { subjects: [], grades: [] }).filter((o) => o.kind === 'upsert_subject').map((o) => o.payload);
    expect(c).toMatchObject({ termWeights, gradeScale });
    expect(d.termWeights).toBeUndefined();
  });
});

describe('pulling', () => {
  it('takes and cleans what the server has', () => {
    const c = pull(null, { updated_at: LATE, term_weights: [termWeights[1], { from: 'x' }, termWeights[0]], grade_scale: { min: 0, max: 20, passMark: 10 } });
    expect(c).toMatchObject({ termWeights, gradeScale });
  });
  it('a newer row without the columns clears nothing', () => {
    expect(pull({ updatedAt: EARLY, termWeights, gradeScale }, { updated_at: LATE })).toMatchObject({ termWeights, gradeScale });
  });
  it('a newer row that turned them off does', () => {
    expect(pull({ updatedAt: EARLY, termWeights, gradeScale }, { updated_at: LATE, term_weights: null, grade_scale: null })).toMatchObject({ termWeights: null, gradeScale: null });
  });
  it('a copy stored by an older version learns them', () => {
    expect(pull({ updatedAt: LATE }, { updated_at: EARLY, term_weights: termWeights, grade_scale: gradeScale })).toMatchObject({ termWeights, gradeScale });
  });
});
