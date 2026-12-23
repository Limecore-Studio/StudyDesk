// What a calendar feed import may write, for a signed-in account.
//
// The rule (StudyDesk#506, #508-#511): before an import writes a row, it looks
// at the server's copy. A live one is taken, never written over with an older or
// unknown one. A deleted one is brought back only if the import is adding it and
// no user is known to have deleted it, with `revive` on its queued upsert: a
// content upsert never clears `deleted_at`.
import { readJson, writeJson } from './localStore.js';

// Deletes made on this device: id -> { by: 'app' | 'user', at }. The delete sent
// for it carries the same `at` as its `deleted_at`.
const KEY = 'studydesk-calendar-removed';

export function deletions() {
  const v = readJson(KEY, {});
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

export function rememberDeleted(ids, by, at) {
  writeJson(KEY, { ...deletions(), ...Object.fromEntries(ids.map((id) => [id, { by, at }])) });
}

export function forgetDeleted(ids) {
  const left = deletions();
  const had = ids.filter((id) => id in left);
  if (!had.length) return;
  for (const id of had) delete left[id];
  writeJson(KEY, left);
}

const time = (iso) => Date.parse(iso) || 0;

/**
 * @param {object[]} candidates  The feed's rows, as `toAssignments` made them.
 * @param server   What `sync.assignmentStates` returned, deleted rows included.
 * @param queued   The outbox items, oldest first, held deletes included.
 * @returns how the server's copies divide: `alive` rows to merge, and `dead(id)`.
 */
export function serverView(server, queued) {
  const rows = new Map(server.map((r) => [r.id, r]));
  const deletes = new Map(queued.filter((i) => i.kind === 'delete_assignment').map((i) => [i.payload?.id, i.payload]));
  const dead = (id) => deletes.has(id) || Boolean(rows.get(id)?.deleted_at);
  return { rows, deletes, dead, alive: server.filter((r) => !dead(r.id)) };
}

/**
 * The rows an import writes, out of `candidates`.
 *
 * @param {object[]} fresh   What `applyFeedChanges` would write, made against
 *                           this device's rows with `view.alive` merged in.
 * @param adding   Whether the import is adding this row (new, or moving ids).
 * @param first    The subscription's first import for this account.
 * @param gone     Ids the user deleted while the server was being asked.
 * @param local    This device's assignments, by id.
 * @param live     Whether a course id is a live course here.
 */
export function importRows(candidates, fresh, { view, queued, ledger, adding, first, gone, local, live, now }) {
  const edits = new Map(queued.filter((i) => i.kind === 'upsert_assignment').map((i) => [i.payload?.id, i.payload]));
  const known = candidates.filter((c) => view.rows.has(c.id) || view.deletes.has(c.id));
  const noneAlive = known.every((c) => view.dead(c.id));
  // When the row was deleted: by the queued delete, else by the server's.
  const deletedAt = (id) => view.deletes.get(id)?.at ?? time(view.rows.get(id)?.deleted_at);
  // A delete this device made, unless the row was deleted again afterwards.
  const current = (id) => ledger[id] && !(deletedAt(id) > ledger[id].at);
  // This device removed the feed, taking some rows: the others were gone before.
  const mine = known.some((c) => ledger[c.id]?.by === 'app' && current(c.id));
  const bringBack = (id) => {
    const rec = ledger[id];
    if (rec?.by === 'user' && current(id)) return false;
    // The app deleted it. If someone deleted it again since, it stays deleted,
    // unless nothing is left: then that was a removal elsewhere, most likely.
    if (rec?.by === 'app') return current(id) || noneAlive;
    // No record. Only a new subscription, or a move to the account, may guess.
    return first && !mine && noneAlive;
  };
  const news = new Map(fresh.map((r) => [r.id, r]));
  const out = [];
  for (const c of candidates) {
    const { uid: _uid, ...row } = c;
    if (gone.has(row.id)) continue;
    if (!view.dead(row.id)) {
      if (news.has(row.id)) out.push(news.get(row.id));
      continue;
    }
    if (!adding(c) || !bringBack(row.id)) continue;
    // The newest copy of the deleted row keeps its ticks, notes and course.
    const r = view.rows.get(row.id);
    const copies = [
      r && { done: r.done, notes: r.notes, courseId: r.subject_id, at: time(r.updated_at) },
      local.has(row.id) && { ...local.get(row.id), at: time(local.get(row.id).updatedAt) },
      edits.has(row.id) && { ...edits.get(row.id), at: time(edits.get(row.id).updatedAt) },
    ].filter(Boolean).sort((a, b) => b.at - a.at);
    const copy = copies[0];
    const was = copy && live(copy.courseId) ? copy.courseId : null;
    // A course chosen for a new subscription wins; "No course" keeps the old one.
    const courseId = first ? row.courseId || was : was || row.courseId;
    if (!courseId) continue;
    // Newer than the tombstone, or the server declines it.
    const at = Math.max(now, time(r?.updated_at) + 1);
    out.push({
      ...row, courseId, done: Boolean(copy?.done), notes: copy?.notes || row.notes,
      revive: true, updatedAt: new Date(at).toISOString(),
    });
  }
  return out;
}
