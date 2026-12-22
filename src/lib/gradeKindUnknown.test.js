import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { reducer, INITIAL } from './appReducer.js';
import { keepUnknown } from './gradeWeight.js';

// An edit saved before the first pull after an update from 1.24 must not send
// `kind: null` (or null kind weights) for a value this device never had.
describe('a value not pulled yet stays unknown through an edit', () => {
  it('EDIT_GRADE keeps kind undefined unless one is given', () => {
    const state = { ...INITIAL, grades: [{ id: 'g1', subjectId: 's1', grade: 7 }] };
    const edit = (kind) => reducer(state, { type: 'EDIT_GRADE', id: 'g1', grade: 8, kind }).grades[0].kind;
    expect(edit(undefined)).toBeUndefined();
    expect(edit('exam')).toBe('exam');
    expect(edit(null)).toBeNull();
  });

  it('an empty choice is null only when the old value was known', () => {
    expect(keepUnknown('', undefined)).toBeUndefined();
    expect(keepUnknown(null, undefined)).toBeUndefined();
    expect(keepUnknown('', 'exam')).toBeNull();
    expect(keepUnknown('', null)).toBeNull();
    expect(keepUnknown('test', undefined)).toBe('test');
  });

  it('the grade form and the kind-weights save use it', () => {
    const form = readFileSync('src/features/grades/GradeForm.jsx', 'utf8');
    const view = readFileSync('src/features/grades/GradesView.jsx', 'utf8');
    expect(form).toContain('kind: keepUnknown(v.kind, initial.kind)');
    expect(view).toContain('keepUnknown(chosen, course.kindWeights)');
    expect(view).not.toMatch(/(payload|editing)\.kind \?\? null/);
  });
});
