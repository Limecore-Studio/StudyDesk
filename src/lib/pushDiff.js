// The diff behind the assignment / exam / to-do pusher (useCloudPushers.js).
// Pure: no React, no storage. Split out so it can be tested (StudyDesk#232).

import { isInSync, isRemoteTombstone } from './syncStamps.js';

/** What the pusher compares between renders: each row's `updatedAt`, by id.
 *  Every mutation stamps it, so this is cheaper than deep equality and immune
 *  to unrelated field churn. Suggested to-dos are derived, never stored. */
export function snapshotPushState(state) {
  const snap = (list) => {
    const m = new Map();
    for (const x of list || []) m.set(x.id, x.updatedAt || '');
    return m;
  };
  return {
    assignments: snap(state.assignments),
    exams: snap(state.exams),
    actions: snap((state.actions || []).filter((a) => !a.suggested)),
    courseOf: new Map([...(state.assignments || []), ...(state.exams || [])].map((x) => [x.id, x.courseId])),
  };
}

/**
 * The outbox entries that turn `prev` into `next`.
 *
 * `stamps` is what the last pull returned (StudyDesk#72), or null before the
 * first one. A row whose stamp moved because a pull brought the server's copy
 * in is not a local edit, and a row that left because the pull carried its
 * tombstone was deleted elsewhere; re-queueing either only moves the server's
 * timestamp. With no pull yet, every change is a local one.
 *
 * A row that left with a course deleted elsewhere is not pushed as a delete
 * either (StudyDesk#480): the pull may not carry the row, which another device
 * may have moved to a live course. The reconciler deletes it from the full
 * pull, where the server's own row says which course it is in.
 *
 * @returns {{kind: string, payload: object}[]}
 */
export function diffPushes(prev, next, state, stamps) {
  const out = [];
  const byId = (list) => new Map((list || []).map((x) => [x.id, x]));
  const assignmentsById = byId(state.assignments);
  const examsById = byId(state.exams);
  const actionsById = byId(state.actions);
  const goneWithCourse = (id) => Boolean(stamps?.goneCourses?.has(prev.courseOf?.get(id)));

  for (const [id, s] of next.assignments) {
    if (prev.assignments.get(id) === s) continue;
    const a = assignmentsById.get(id);
    if (!a?.courseId) continue;
    if (isInSync('assignments', a, stamps)) continue;
    out.push({ kind: 'upsert_assignment', payload: { id, courseId: a.courseId, title: a.title, type: a.type, dueDate: a.dueDate, dueTime: a.dueTime, notes: a.notes, done: a.done, updatedAt: a.updatedAt } });
  }
  for (const id of prev.assignments.keys()) {
    if (!next.assignments.has(id) && !isRemoteTombstone('assignments', id, stamps) && !goneWithCourse(id)) out.push({ kind: 'delete_assignment', payload: { id } });
  }

  for (const [id, s] of next.exams) {
    if (prev.exams.get(id) === s) continue;
    const e = examsById.get(id);
    if (!e?.courseId) continue;
    if (isInSync('exams', e, stamps)) continue;
    // The exam itself: upsertExam (sync.js) picks the columns it sends (#389).
    out.push({ kind: 'upsert_exam', payload: e });
  }
  for (const id of prev.exams.keys()) {
    if (!next.exams.has(id) && !isRemoteTombstone('exams', id, stamps) && !goneWithCourse(id)) out.push({ kind: 'delete_exam', payload: { id } });
  }

  for (const [id, s] of next.actions) {
    if (prev.actions.get(id) === s) continue;
    const a = actionsById.get(id);
    if (!a) continue;
    if (isInSync('actions', a, stamps)) continue;
    out.push({ kind: 'upsert_action', payload: { id, text: a.text, bucket: a.bucket, courseId: a.courseId, done: a.done, updatedAt: a.updatedAt } });
  }
  for (const id of prev.actions.keys()) {
    if (!next.actions.has(id) && !isRemoteTombstone('actions', id, stamps)) out.push({ kind: 'delete_action', payload: { id } });
  }
  return out;
}

// Outbox kinds that can move a row between courses -> its pull key.
const MOVE_KEYS = { upsert_grade: 'grades', upsert_assignment: 'assignments', upsert_exam: 'exams' };

// Pull key -> the delete kind the pusher queues for it.
// StudyDesk#497: courses too, or a rename elsewhere outranks the local delete.
const DELETE_KINDS = { assignments: 'delete_assignment', exams: 'delete_exam', actions: 'delete_action', subjects: 'delete_subject', plannedSessions: 'delete_planned', commitments: 'delete_commitment' };

/**
 * StudyDesk#232. These three lists are deleted by removal, with no local
 * tombstone, so a pull that lands while the delete is still queued would put
 * the server's live copy straight back (the homework reappears). Drops, from a
 * pull, every live row whose newest queued outbox item is its delete.
 *
 * StudyDesk#489: while a course's delete is queued, also drops the server's
 * copy of a row that a queued edit is moving out of that course. Taken over
 * the local one, it would leave with the course and be queued as deleted.
 *
 * @param {object} remote  A full or partial pull.
 * @param {{kind: string, payload?: {id?: string}}[]} queued  The outbox items, oldest first.
 */
export function withoutQueuedDeletes(remote, queued) {
  if (!remote || !queued?.length) return remote;
  const last = new Map();
  for (const it of queued) {
    const id = it?.payload?.id;
    if (id) last.set(`${it.kind.replace(/^(upsert|delete)_/, '')}:${id}`, it.kind);
  }
  let out = remote;
  for (const [key, kind] of Object.entries(DELETE_KINDS)) {
    const rows = remote[key];
    if (!Array.isArray(rows)) continue;
    const noun = kind.slice('delete_'.length);
    const kept = rows.filter((r) => r.deleted_at || last.get(`${noun}:${r.id}`) !== kind);
    if (kept.length !== rows.length) out = { ...out, [key]: kept };
  }
  // StudyDesk#506: a row being brought back is not taken away by the tombstone
  // it is about to replace. A delete made after the revival still applies.
  const back = new Map(queued.filter((it) => it.payload?.revive).map((it) => [it.payload.id, Date.parse(it.payload.updatedAt)]));
  if (back.size && Array.isArray(out.assignments)) {
    out = { ...out, assignments: out.assignments.filter((r) => !r.deleted_at || !(Date.parse(r.updated_at) <= back.get(r.id))) };
  }
  const leaving = new Set(queued.filter((it) => it.kind === 'delete_subject').map((it) => it.payload?.id));
  if (!leaving.size) return out;
  const movedTo = new Map(queued.flatMap((it) => (it.payload?.keep || []).map((id) => [id, null])));
  for (const it of queued) {
    if (it.kind in MOVE_KEYS) movedTo.set(it.payload?.id, it.payload?.courseId ?? it.payload?.subjectId);
  }
  for (const key of Object.values(MOVE_KEYS)) {
    const rows = out[key];
    if (!Array.isArray(rows)) continue;
    const kept = rows.filter((r) => r.deleted_at || !leaving.has(r.subject_id)
      || !movedTo.has(r.id) || movedTo.get(r.id) === r.subject_id);
    if (kept.length !== rows.length) out = { ...out, [key]: kept };
  }
  return out;
}
