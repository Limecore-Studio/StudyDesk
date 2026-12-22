// StudyDesk#506 — a feed added again mints the same row ids as before, and the
// server still holds those rows as deleted: removing the feed did that. Only the
// first import after subscribing may bring them back, each with an explicit
// `revive` on its queued upsert. A content upsert never clears `deleted_at`.
import { readJson, writeJson } from './localStore.js';

// The rows this device deleted by removing a feed. Ids only.
const KEY = 'studydesk-calendar-removed';

export function removedIds() {
  const v = readJson(KEY, []);
  return new Set(Array.isArray(v) ? v : []);
}

export function rememberRemoved(ids) {
  writeJson(KEY, [...new Set([...removedIds(), ...ids])]);
}

export function forgetRemoved(ids) {
  const left = removedIds();
  for (const id of ids) left.delete(id);
  writeJson(KEY, [...left]);
}

/**
 * The rows a first import writes.
 *
 * A row is dead when the server holds it as deleted or its delete is still
 * queued here. Dead rows come back when this device's removal took them, so one
 * the user had deleted by hand stays deleted. A device that did not do the
 * removal brings them back only when nothing of the feed is left alive: with
 * some alive, the others were deleted on purpose, and are not shown.
 *
 * @param {object[]} candidates  The feed's rows, as `toAssignments` made them.
 * @param {object[]} fresh       What `applyFeedChanges` would write of them.
 * @param server   What `sync.assignmentStates` returned for them.
 * @param queued   The outbox items, oldest first.
 * @param local    This device's assignments, by id.
 * @param live     Whether a course id is a live course here.
 */
export function firstImportRows(candidates, fresh, { server, queued, removed, local, live, now }) {
  const rows = new Map(server.map((r) => [r.id, r]));
  const deletes = new Set(queued.filter((i) => i.kind === 'delete_assignment').map((i) => i.payload?.id));
  const edits = new Map(queued.filter((i) => i.kind === 'upsert_assignment').map((i) => [i.payload?.id, i.payload]));
  const known = candidates.filter((c) => rows.has(c.id) || deletes.has(c.id));
  const dead = (id) => deletes.has(id) || Boolean(rows.get(id)?.deleted_at);
  const mine = known.some((c) => removed.has(c.id));
  const noneAlive = known.every((c) => dead(c.id));
  const news = new Map(fresh.map((r) => [r.id, r]));
  const out = [];
  for (const { uid: _uid, ...c } of candidates) {
    const r = rows.get(c.id);
    const prior = edits.get(c.id) || (r && { courseId: r.subject_id, done: r.done, notes: r.notes });
    // The user's own ticks and notes outlive the removal; the rest is the feed's.
    const kept = prior ? { done: Boolean(prior.done), notes: prior.notes || c.notes } : {};
    if (!dead(c.id)) {
      if (news.has(c.id)) out.push({ ...news.get(c.id), ...kept });
      continue;
    }
    if (!(mine ? removed.has(c.id) : noneAlive)) continue;
    const row = local.get(c.id) || { ...c, ...kept };
    // "No course" chosen: the course it was in, which the server requires.
    const courseId = row.courseId || (live(prior?.courseId) ? prior.courseId : null);
    if (!courseId) continue;
    // Newer than the tombstone, or the server declines it.
    const at = Math.max(now, (Date.parse(r?.updated_at) || 0) + 1);
    out.push({ ...row, id: c.id, courseId, revive: true, updatedAt: new Date(at).toISOString() });
  }
  return out;
}
