import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { goneCourseFileOps } from './childDeletes.js';
import { findUnsynced } from './reconcile.js';

// StudyDesk#469 — the files of a course deleted in another app.
const GONE = '2026-12-20T10:00:00.000Z';
const subjects = [{ id: 'c1', deleted_at: GONE }];
const attachments = [{ id: 'f1', assignment_id: 'a1', storage_path: 'u/a1/f.pdf', deleted_at: null }];

describe('files of a course deleted elsewhere', () => {
  it('are queued when the delete arrives as a live update', () => {
    const state = {
      assignments: [{ id: 'a1', courseId: 'c1' }, { id: 'a2', courseId: 'c2' }],
      attachments: [{ id: 'f1', assignmentId: 'a1', storagePath: 'u/a1/f.pdf' }, { id: 'f2', assignmentId: 'a2' }],
    };
    expect(goneCourseFileOps(state, { subjects })).toEqual([['delete_attachment', { id: 'f1', storagePath: 'u/a1/f.pdf' }]]);
    expect(goneCourseFileOps(state, { grades: [] })).toEqual([]);
    expect(readFileSync(new URL('../App.jsx', import.meta.url), 'utf8')).toContain('goneCourseFileOps(stateRef.current, remote)');
  });

  it('are found by a later full pull when the assignment is already tombstoned', () => {
    const remote = { subjects, assignments: [{ id: 'a1', subject_id: 'c1', deleted_at: GONE }], attachments };
    expect(findUnsynced({}, remote).map((o) => [o.kind, o.payload.id])).toEqual([['delete_attachment', 'f1']]);
    expect(findUnsynced({}, remote, { queuedIds: new Set(['f1']) })).toEqual([]);
  });

  it('are kept for an assignment deleted under a course that still exists', () => {
    const remote = { subjects: [{ id: 'c1', deleted_at: null }], assignments: [{ id: 'a1', subject_id: 'c1', deleted_at: GONE }], attachments };
    expect(findUnsynced({}, remote)).toEqual([]);
  });
});
