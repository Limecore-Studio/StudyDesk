// StudyDesk#497 — a course whose delete is still queued must not come back
// because another device edited it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as outbox from './outbox.js';
import { withoutQueuedDeletes } from './pushDiff.js';
import { applyRemotePull } from './merge.js';
import { reducer } from './appReducer.js';

const store = new Map();
vi.stubGlobal('localStorage', {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
});
// Offline: everything stays queued.
vi.stubGlobal('navigator', { onLine: false });

const OLD = '2026-12-01T10:00:00.000Z';
const LATER = '2099-01-01T10:00:00.000Z';
const state = () => ({
  courses: { X: { id: 'X', name: 'Maths', updatedAt: OLD, deletedAt: null } },
  grades: [], assignments: [{ id: 'a', courseId: 'X', title: 't', updatedAt: OLD }], exams: [], actions: [],
});
const renamed = () => ({
  subjects: [{ id: 'X', name: 'Renamed', updated_at: LATER, deleted_at: null }],
  assignments: [{ id: 'a', subject_id: 'X', title: 't', updated_at: OLD, deleted_at: null }],
});
const pullInto = (s, remote = renamed()) => applyRemotePull(s, withoutQueuedDeletes(remote, outbox.queuedItems()));
let deleted;
beforeEach(() => {
  store.clear();
  deleted = reducer(state(), { type: 'DELETE_COURSE', id: 'X' });
  outbox.enqueue('delete_subject', { id: 'X' });
});

describe('a pull while a course delete is queued (#497)', () => {
  it.each([['full', renamed()], ['live, subjects only', { subjects: renamed().subjects }]])('%s pull: the course stays deleted', (_n, remote) => {
    const next = pullInto(deleted, remote);
    expect(next.courses.X.deletedAt).toBeTruthy();
    expect(next.courses.X.name).toBe('Maths');
    expect(next.assignments).toEqual([]);
  });

  it('still takes a deletion made elsewhere', () => {
    const remote = { subjects: [{ id: 'X', name: 'Maths', updated_at: LATER, deleted_at: LATER }] };
    expect(pullInto(deleted, remote).courses.X.deletedAt).toBe(LATER);
  });

  it('brings the course back when it is restored on purpose after the delete', () => {
    outbox.enqueue('upsert_subject', { id: 'X', name: 'Maths' });
    expect(pullInto(deleted).courses.X.deletedAt).toBeFalsy();
  });

  it('brings it back once the delete is no longer queued (sent and then restored, or undone)', () => {
    outbox.clear();
    const next = pullInto(deleted);
    expect(next.courses.X).toMatchObject({ name: 'Renamed', deletedAt: null });
    expect(next.assignments).toHaveLength(1);
  });

  it('leaves other courses alone', () => {
    const remote = { subjects: [{ id: 'Y', name: 'New', updated_at: LATER, deleted_at: null }] };
    expect(pullInto(deleted, remote).courses.Y.name).toBe('New');
  });
});
