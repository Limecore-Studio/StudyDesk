import { describe, it, expect } from 'vitest';
import { applyRemotePull } from './merge.js';
import { findUnsynced } from './reconcile.js';
import { snapshotPushState, diffPushes } from './pushDiff.js';
import { stampsFromPull } from './syncStamps.js';

// NCC#471 — a course deleted in NCC arrives as a subjects tombstone only; its
// assignments and exams are still live on the server.
const AT = '2026-12-01T10:00:00.000Z';
const GONE = '2026-12-20T10:00:00.000Z';
const subject = (deleted_at = null) => ({ id: 'c1', name: 'Maths', credits: 1, semester: 'S1', created_at: AT, updated_at: deleted_at || AT, deleted_at });
const row = (id, extra = {}) => ({ id, subject_id: 'c1', title: id, due_date: '2027-01-10', updated_at: AT, deleted_at: null, ...extra });
const local = () => ({
  courses: { c1: { id: 'c1', name: 'Maths', updatedAt: AT }, c2: { id: 'c2', name: 'Art', updatedAt: AT } },
  grades: [], studySessions: [],
  assignments: [{ id: 'a1', courseId: 'c1', title: 'a1', updatedAt: AT }, { id: 'a2', courseId: 'c2', title: 'a2', updatedAt: AT }],
  exams: [{ id: 'e1', courseId: 'c1', title: 'e1', updatedAt: AT }],
  actions: [{ id: 't1', courseId: 'c1', text: 'revise', updatedAt: AT }],
});
const remote = () => ({
  subjects: [subject(GONE)],
  assignments: [row('a1')],
  exams: [row('e1')],
  attachments: [{ id: 'f1', assignment_id: 'a1', storage_path: 'u/a1/f.pdf', updated_at: AT, deleted_at: null }],
});

describe('a course deleted elsewhere (NCC#471)', () => {
  it('drops its assignments and exams locally, and leaves to-dos and other courses', () => {
    const next = applyRemotePull(local(), remote());
    expect(next.assignments.map((a) => a.id)).toEqual(['a2']);
    expect(next.exams).toEqual([]);
    expect(next.actions.map((a) => a.id)).toEqual(['t1']);
  });

  // StudyDesk#480: the pusher no longer deletes these; the reconciler does,
  // from the server's own rows (next test).
  it('a pull of the subjects table alone does the same, and pushes no delete', () => {
    const before = local();
    const pulled = { subjects: [subject(GONE)] };
    const after = applyRemotePull(before, pulled);
    const ops = diffPushes(snapshotPushState(before), snapshotPushState(after), after, stampsFromPull(pulled));
    expect(ops.filter((o) => o.kind.startsWith('delete_'))).toEqual([]);
  });

  it('tombstones the rows the server still holds, with their files, once', () => {
    const fresh = { courses: {}, assignments: [], exams: [] }; // a device that never had them
    const ops = findUnsynced(fresh, remote()).map((o) => [o.kind, o.payload.id]);
    expect(ops).toEqual([['delete_assignment', 'a1'], ['delete_exam', 'e1'], ['delete_attachment', 'f1']]);
    const done = remote();
    for (const k of ['assignments', 'exams', 'attachments']) done[k][0].deleted_at = GONE;
    expect(findUnsynced(fresh, done)).toEqual([]);
    expect(findUnsynced(fresh, remote(), { queuedIds: new Set(['a1', 'e1', 'f1']) }).filter((o) => o.kind !== 'delete_attachment')).toEqual([]);
  });

  it('never pushes a local-only assignment or exam under the deleted course', () => {
    const ops = findUnsynced(local(), { subjects: [subject(GONE), { ...subject(), id: 'c2' }] });
    expect(ops.filter((o) => ['upsert_assignment', 'upsert_exam'].includes(o.kind)).map((o) => o.payload.id)).toEqual(['a2']);
  });
});
