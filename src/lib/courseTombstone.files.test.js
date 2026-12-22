import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { applyRemotePull } from './merge.js';
import { findUnsynced } from './reconcile.js';
import { snapshotPushState, diffPushes } from './pushDiff.js';
import { mergeStamps } from './syncStamps.js';

// StudyDesk#469 and #480 — the files of a course deleted elsewhere. Nothing is
// deleted from a live, partial pull; the full pull's reconcile decides by the
// server's own rows.
const AT = '2026-12-01T10:00:00.000Z';
const MOVED = '2026-12-20T09:00:00.000Z';
const GONE = '2026-12-20T10:00:00.000Z';
const course = (id, deleted_at = null) => ({ id, name: id, updated_at: deleted_at || AT, created_at: AT, deleted_at });
const asgn = (subject_id, extra = {}) => ({ id: 'a1', subject_id, title: 'essay', due_date: '2027-01-10', updated_at: MOVED, deleted_at: null, ...extra });
const attachments = [{ id: 'f1', assignment_id: 'a1', storage_path: 'u/a1/f.pdf', updated_at: AT, deleted_at: null }];
const local = (courseId = 'x') => ({
  courses: { x: { id: 'x', name: 'x', updatedAt: AT }, y: { id: 'y', name: 'y', updatedAt: AT } },
  grades: [], studySessions: [], exams: [], actions: [],
  assignments: [{ id: 'a1', courseId, title: 'essay', updatedAt: courseId === 'y' ? MOVED : AT }],
  attachments: [{ id: 'f1', assignmentId: 'a1', storagePath: 'u/a1/f.pdf' }],
});

/** What a live update does: merge, then the pusher's diff with the new stamps. */
function live(state, pulls) {
  let stamps = null;
  const ops = [];
  for (const remote of pulls) {
    stamps = mergeStamps(stamps, remote);
    const next = applyRemotePull(state, remote);
    ops.push(...diffPushes(snapshotPushState(state), snapshotPushState(next), next, stamps));
    state = next;
  }
  return { state, deletes: ops.filter((o) => o.kind.startsWith('delete_')) };
}

const subjects = { subjects: [course('x', GONE), course('y')] };
const moved = { assignments: [asgn('y')] };
const deletes = (state, remote, queued) => findUnsynced(state, remote, { queuedIds: queued }).filter((o) => o.kind.startsWith('delete_')).map((o) => [o.kind, o.payload.id]);

describe('an assignment moved out of a course that was then deleted', () => {
  it.each([
    ['together', [{ ...subjects, ...moved }]],
    ['course first', [subjects, moved]],
    ['move first', [moved, subjects]],
  ])('keeps itself and its file in a live update (%s)', (_name, pulls) => {
    const r = live(local(), pulls);
    expect(r.deletes).toEqual([]);
    expect(r.state.assignments.map((a) => a.courseId)).toEqual(['y']);
    expect(readFileSync(new URL('../App.jsx', import.meta.url), 'utf8')).not.toContain('goneCourseFileOps');
  });

  it('keeps both in a full pull', () => {
    expect(deletes(local(), { ...subjects, ...moved, attachments })).toEqual([]);
  });

  it('keeps both while the move is still queued here', () => {
    const queued = new Set(['a1']);
    expect(live(local('y'), [subjects]).deletes).toEqual([]);
    expect(deletes(local('y'), { ...subjects, assignments: [asgn('x')], attachments }, queued)).toEqual([]);
    expect(deletes(local('y'), { ...subjects, assignments: [asgn('x', { deleted_at: GONE })], attachments }, queued)).toEqual([]);
  });
});

describe('an assignment that stayed in the deleted course', () => {
  it('goes, with its file, at the full pull and not before', () => {
    const r = live(local(), [subjects]);
    expect(r.deletes).toEqual([]);
    expect(deletes(r.state, { ...subjects, assignments: [asgn('x')], attachments })).toEqual([['delete_assignment', 'a1'], ['delete_attachment', 'f1']]);
  });

  it('has its file removed when it is already tombstoned', () => {
    expect(deletes({}, { ...subjects, assignments: [asgn('x', { deleted_at: GONE })], attachments })).toEqual([['delete_attachment', 'f1']]);
    expect(deletes({}, { ...subjects, assignments: [asgn('x', { deleted_at: GONE })], attachments }, new Set(['f1']))).toEqual([]);
  });

  it('keeps the file when only the assignment was deleted', () => {
    expect(deletes({}, { subjects: [course('x')], assignments: [asgn('x', { deleted_at: GONE })], attachments })).toEqual([]);
  });

  it('is still pushed as a delete when this device deletes it', () => {
    const before = local();
    const after = { ...before, assignments: [] };
    const stamps = mergeStamps(null, { subjects: [course('x'), course('y')] });
    expect(diffPushes(snapshotPushState(before), snapshotPushState(after), after, stamps).map((o) => o.kind)).toEqual(['delete_assignment']);
  });
});
