// Turning feed events into assignment rows.
//
// ── The identity problem, and why the id is derived ──────────────────────
//
// An imported event has to become a real assignment: that is what "due dates
// arrive on their own" means, and it is why the feature removes typing rather
// than adding a second list to check. Real rows also mean the imported dates
// sync to a second device, appear in Next Up, and count towards everything
// else — none of which a parallel local-only list would do.
//
// That creates an identity question. The feed is re-fetched on a schedule, so
// the same event must land on the same row every time or a term duplicates
// itself every six hours. The obvious answer — a `feed_uid` column with a
// unique index — needs DDL and, worse, would put a fragment of a capability
// URL's contents into the shared database, which is exactly what the
// device-only decision exists to prevent.
//
// So the id is DERIVED from the event UID: a deterministic UUID, computed by
// hashing the feed's own identifier. Three things fall out of that, and the
// third is the one that made the decision:
//
//   1. Re-fetching is idempotent for free. Same UID, same uuid, and the
//      existing upsert path converges with no new column and no lookup table.
//   2. No feed data reaches the server. The uuid is a hash; the UID it came
//      from is not recoverable from it, and nothing about the subscription is
//      stored anywhere but the device.
//   3. TWO DEVICES AGREE. A device-side mapping table would work on the
//      device that built it and duplicate everything on any other. A student
//      who subscribes on their phone and then their laptop gets one set of
//      rows, because both devices compute the same id from the same event.
//
// The namespace prefix is what stops a feed UID colliding with anything else
// this app hashes, now or later.

import { normalizeDueTime } from './dueAt.js';

const NAMESPACE = 'studydesk.calendar-feed.v1:';

/**
 * A stable UUID for one feed event.
 *
 * SHA-256 through Web Crypto, laid out as a v5-shaped UUID (version 5 is
 * precisely "name-based, SHA-1"; this is the same idea with a stronger hash,
 * and the version nibble is set so the value is a well-formed UUID that
 * Postgres will accept in a `uuid` column).
 *
 * Async because `crypto.subtle` is. Every caller here is already async.
 */

export async function idForUid(feedUid) {
  return uuidFromName(`${NAMESPACE}${String(feedUid ?? '')}`);
}

// ── limecore#96 — ids scoped to the account and the feed ──────────────────
//
// The v1 id hashed the event UID alone. An LMS gives an assignment the same
// UID for every student, so two classmates importing the same course minted
// the SAME row id: the second one's upsert hit the first one's row, RLS
// refused it, and their deadlines never synced. Worse, anyone could work out
// those ids and claim them first.
//
// v2 hashes the account and the feed's URL in too. Two devices on one account
// subscribed to the same feed still agree (point 3 above); two accounts never
// collide; and an id cannot be guessed without the account's own feed URL,
// which never leaves the device. A guest has no account yet: "guest" stands
// in, and the rows move to the account's ids on the first refresh after
// sign-in, like every older id (rekeyPlan below).
const NAMESPACE_V2 = 'studydesk.calendar-feed.v2:';

/** The id for one feed event, for this account and feed. */
export async function idForEvent(feedUid, { userId, feedUrl } = {}) {
  return uuidFromName(`${NAMESPACE_V2}${userId || 'guest'}
${feedUrl || ''}
${String(feedUid ?? '')}`);
}

/** Ids this event may still sit under locally, from before: v1 (UID only)
 *  and, for an account, the guest-scoped v2 id of a feed added as a guest. */
export async function legacyIdsForEvent(feedUid, scope = {}) {
  const ids = [await idForUid(feedUid)];
  if (scope.userId) ids.push(await idForEvent(feedUid, { ...scope, userId: null }));
  return ids;
}

/**
 * limecore#96 — the moves that bring this feed's existing rows onto their
 * scoped ids, as [{from, to}]. A row moves when it sits under an older id and
 * nothing sits under the new one yet. It does NOT move when assignment
 * attachments hang off its id (their storage paths carry it, so a move would
 * orphan them); that row keeps its old id, which still works for its owner.
 * The caller re-keys locally; the pusher then uploads the new id and
 * tombstones the old one, so other devices drop it, and an older app version
 * cannot bring it back (a content upsert never clears deleted_at).
 */
export async function rekeyPlan(items, scope, assignments, attachments = []) {
  const have = new Set((assignments || []).map((a) => a.id));
  const pinned = new Set((attachments || []).filter((x) => !x.deletedAt).map((x) => x.assignmentId));
  // StudyDesk#496: a row without a course cannot be uploaded under a new id,
  // while its old id may still hold it on the server. It stays.
  for (const a of assignments || []) if (a.courseId === null) pinned.add(a.id);
  const out = [];
  for (const item of items || []) {
    if (!item?.uid) continue;
    const to = await idForEvent(item.uid, scope);
    if (have.has(to)) continue;
    for (const from of await legacyIdsForEvent(item.uid, scope)) {
      if (from === to || !have.has(from)) continue;
      if (!pinned.has(from)) out.push({ from, to });
      break;
    }
  }
  return out;
}

/** Every id this event's row may have locally: scoped, then older ones. */
export async function allIdsForEvent(feedUid, scope = {}) {
  return [await idForEvent(feedUid, scope), ...(await legacyIdsForEvent(feedUid, scope))];
}

async function uuidFromName(input) {
  const bytes = await sha256(input);
  const hex = Array.from(bytes.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');

  // Version 5, variant RFC 4122. Without these the string is still 32 hex
  // digits but is not a valid UUID, and Postgres accepts it while other
  // tooling does not — a difference that would surface much later and much
  // more confusingly than a rejected insert.
  const v = `${hex.slice(0, 12)}5${hex.slice(13, 16)}`;
  const variantNibble = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const rest = `${variantNibble}${hex.slice(17, 32)}`;

  return `${v.slice(0, 8)}-${v.slice(8, 12)}-${v.slice(12, 16)}-${rest.slice(0, 4)}-${rest.slice(4, 16)}`;
}

async function sha256(text) {
  const enc = new TextEncoder().encode(text);
  if (globalThis.crypto?.subtle?.digest) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', enc);
    return new Uint8Array(buf);
  }
  // Fallback for an insecure context, where `crypto.subtle` is absent. Four
  // FNV-1a passes with different offset bases, giving 128 bits.
  //
  // Weaker than SHA-256 and deliberately not pretended otherwise — but the
  // property that matters here is collision resistance across ONE user's few
  // hundred calendar events, not resistance to an adversary, because nothing
  // about this value is a secret or a credential.
  const out = new Uint8Array(32);
  const bases = [0x811c9dc5, 0x01000193, 0xdeadbeef, 0xcafebabe];
  for (let k = 0; k < 4; k++) {
    let h = bases[k] >>> 0;
    for (let i = 0; i < enc.length; i++) {
      h ^= enc[i];
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    out[k * 4] = (h >>> 24) & 0xff;
    out[k * 4 + 1] = (h >>> 16) & 0xff;
    out[k * 4 + 2] = (h >>> 8) & 0xff;
    out[k * 4 + 3] = h & 0xff;
  }
  return out;
}

/**
 * Feed items → assignment payloads.
 *
 * @param {Array} items      from `toFeedItems`
 * @param {string|null|function} courseId  the course the user filed this feed
 *   under, or (v1.19, #187) a function from item to course id, so each item can
 *   go to its own source course's mapping (see courseForItem)
 *
 * The `type` is set to a fixed marker rather than guessed from the title.
 * The build plan is explicit about why:
 *
 *   > "ICS carries titles, dates and descriptions — not assignment type,
 *      points or submission status. This is 'due dates arrive on their own',
 *      not 'Canvas mirrored'; say so in the reply to #44 so nobody expects
 *      the latter."
 *
 * Inferring "Quiz" from a title containing the word quiz is exactly how a
 * feature starts being read as a full mirror, and it would be wrong often
 * enough to be worse than blank. `type` is free text (see assignTypes.js), so
 * a marker is a legal value the user can change.
 */
export async function toAssignments(items, courseId, scope = null) {
  const out = [];
  for (const item of items || []) {
    if (!item.uid || !item.dueDate) continue;
    out.push({
      // StudyDesk#235: which event this row is, for applyFeedChanges. Never
      // stored: the reducer and the push read named fields only.
      uid: item.uid,
      // limecore#96: scoped to the account and the feed (see idForEvent).
      id: scope ? await idForEvent(item.uid, scope) : await idForUid(item.uid),
      courseId: (typeof courseId === 'function' ? courseId(item) : courseId) || null,
      title: item.title || item.uid,
      type: 'imported',
      dueDate: item.dueDate,
      // v1.14 Item 5 — this used to read "`assignments` has no time column",
      // and the feed's time was folded into the notes to avoid losing it. The
      // column exists now, so the time goes where it belongs and stops
      // crowding the first line of every imported note.
      //
      // An all-day event is not a deadline at 00:00 — it is a day with no time
      // on it, which is precisely what an empty due time means.
      dueTime: item.allDay ? '' : normalizeDueTime(item.time),
      // The location, description and source URL still go here: there is no
      // more honest place for them, and unlike the time they were never
      // pretending to be structured.
      notes: buildNotes(item),
      done: false,
    });
  }
  return out;
}

/**
 * StudyDesk#235 — the rows a refresh should write, and nothing else.
 *
 * Every refresh used to rewrite every imported row from the feed (title,
 * date, notes) and re-add any the user had deleted, so a student's own notes
 * or a corrected date lasted until the next poll, and a deleted one kept
 * coming back. Now:
 *   - an event new to this feed is added, unless its row already exists here
 *     (then the user's copy stands);
 *   - an event the feed changed updates ONLY the changed fields of the user's
 *     row; their other edits, their course choice and `done` stay;
 *   - an unchanged event writes nothing;
 *   - a row the user deleted is never brought back by a refresh.
 * `localFor(id)` is the row as this device holds it (by its current id).
 */
export function applyFeedChanges(rows, changes, localFor) {
  const out = [];
  for (const { uid, ...row } of rows) {
    const ch = changes?.get(uid);
    const local = localFor(row.id);
    if (!ch) continue;
    if (!local) {
      if (ch === 'added') out.push(row);
      continue;
    }
    if (ch === 'added') continue;
    const patch = { ...local, id: row.id };
    if (ch.has('title')) patch.title = row.title;
    if (ch.has('dueDate')) patch.dueDate = row.dueDate;
    if (ch.has('time') || ch.has('allDay')) patch.dueTime = row.dueTime;
    if (ch.has('notes') || ch.has('location')) patch.notes = row.notes;
    out.push(patch);
  }
  return out;
}

function buildNotes(item) {
  const parts = [];
  // The time is no longer prepended here — it is a real field now, and having
  // it in both places would leave a stale copy in the notes the first time
  // someone edits the deadline.
  if (item.location) parts.push(item.location);
  if (item.notes) parts.push(item.notes);
  const joined = parts.join('\n');
  // A description in a feed can be kilobytes of boilerplate. Truncated with
  // an ellipsis rather than dropped, so the user can see there was more.
  return joined.length > 2000 ? `${joined.slice(0, 1999)}…` : (joined || null);
}

// ── v1.19 (#187) — which course an imported item belongs to ──────────────
//
// A feed used to be filed under ONE course (or none), so a term of items from
// six courses all landed on one of them, or on none — and an assignment with
// no course never syncs (useCloudPushers skips it). The feed itself says which
// course each item is from. Checked against the generator's own source
// (instructure/canvas-lms app/models/calendar_event.rb, 2026-10-22), not
// assumed:
//
//   URL      …/calendar?include_contexts=course_<id>&month=…#assignment_<id>
//   SUMMARY  "<title> [<course_code>]" when the item belongs to a course
//
// The course id from the URL is the key (a course code can repeat across
// sections); the bracketed code is the label. A feed from elsewhere that only
// brackets a code still groups by it; one with neither is not mappable and
// stays on the feed's default course, exactly as before.

const CONTEXT_RE = /[?&]include_contexts=(course_\d+)/;
const CODE_RE = /\s\[([^[\]]+)\]\s*$/;

/** `{ key, label }` for the source course an item came from, or null. */
export function sourceCourse(item) {
  const code = CODE_RE.exec(item?.title || '')?.[1]?.trim() || null;
  const ctx = CONTEXT_RE.exec(item?.url || '')?.[1] || null;
  if (ctx) return { key: ctx, label: code || `#${ctx.slice('course_'.length)}` };
  if (code) return { key: `code:${code}`, label: code };
  return null;
}

/** The source courses in a feed's items, with how many items each has. */
export function sourceCourses(items) {
  const byKey = new Map();
  for (const it of items || []) {
    const s = sourceCourse(it);
    if (!s) continue;
    const cur = byKey.get(s.key);
    if (cur) cur.count++;
    else byKey.set(s.key, { ...s, count: 1 });
  }
  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The StudyDesk course an item goes to: its source course's mapping when
 * there is one (and the course still exists), else the feed's default.
 */
export function courseForItem(item, feed, courseExists = () => true) {
  const s = sourceCourse(item);
  const mapped = s ? feed?.courseMap?.[s.key] : null;
  if (mapped && courseExists(mapped)) return mapped;
  // StudyDesk#496: the default can be a course that has since been deleted.
  return feed?.courseId && courseExists(feed.courseId) ? feed.courseId : null;
}

/**
 * StudyDesk#496 — the rows a saved course mapping moves. "Not mapped" is for
 * later imports: the server cannot hold an assignment without a course, so a
 * row that is in a live course leaves it only for a course the user picked.
 *
 * @param {Array} rows         `toAssignments` of the feed's items, newly mapped
 * @param {Array} items        those items
 * @param {object} courseMap   source course key → picked course id
 * @returns the user's own rows, each with its new course
 */
export function rowsToMove(rows, items, courseMap, assignments, courseExists) {
  const picked = new Map(items.map((i) => [i.uid, courseMap?.[sourceCourse(i)?.key]]));
  const byId = new Map(assignments.map((a) => [a.id, a]));
  return rows.flatMap(({ uid, id, courseId }) => {
    const cur = byId.get(id);
    if (!cur || !courseId || cur.courseId === courseId) return [];
    if (picked.get(uid) !== courseId && cur.courseId && courseExists(cur.courseId)) return [];
    return [{ ...cur, courseId }];
  });
}
