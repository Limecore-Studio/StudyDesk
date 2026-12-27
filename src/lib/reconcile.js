// ── Local-only row reconciliation ──────────────────────────────────────────
//
// v1.12 Item 1, issue #38.
//
// **The defect this exists to close.** Every `outbox.enqueue` call site in the
// app is gated on `if (session)`. A mutation made while `session` is null is
// therefore not queued — it is *dropped*, silently and permanently. Nothing in
// the app ever re-pushes it: `pullAllStudyData` is pull-only, and the diff
// pusher in `App.jsx` re-pushes a row only when it changes again, against a
// baseline recorded after the pull. A row created in a session-null window and
// never touched afterwards stays local forever.
//
// `session` is null more often than the gating implies:
//   * **Every cold start**, until `adoptSession()` resolves — a second or two,
//     on every single launch.
//   * **`SESS-1`**, the daily forced sign-out, for *hours* at a time. It was
//     live across the entire history of every current user and was only fixed
//     in `v1.11`.
//
// **Why that produces a foreign-key error rather than just a missing row.**
// The parent and the child are created in different moments. A course created
// during a session-null window is dropped; the exam added to it a day later,
// with a session, is queued normally — against a `subject_id` the server has
// never seen. `exams_subject_id_fkey` then fails on every drain, forever.
// That is issue #38, and no user action could fix it: "Retry now" re-drains
// the same doomed item and "Pull latest now" only pulls.
//
// **Why fixing the gates alone would not have been enough.** `v1.11` fixed
// `SESS-1`, which stops *new* orphans. It does nothing for rows already
// stranded — which is exactly why the reporter is still broken after it. The
// queue cannot heal itself, so something has to notice the divergence and
// re-push. That is this module.
//
// Converging on *state* rather than replaying *events* also covers losses this
// module was not written for: a crash between dispatch and enqueue, a
// quota-exceeded `saveItems`, an app reinstall that wipes the queue. Anything
// that leaves a row local-only is repaired on the next pull.

/**
 * Rows present locally but absent from the server, ready to enqueue.
 *
 * @param {object} state   The app reducer state (`courses` map + entity arrays).
 * @param {object} remote  The result of `sync.pullAllStudyData()`.
 * @param {object} [opts]
 * @param {boolean} [opts.syncedBefore]  This device has completed a full pull
 *   for this account before, so rows it held then were already offered to the
 *   server (StudyDesk#243).
 * @param {Set<string>} [opts.queuedIds]  Row ids that already have an outbox
 *   item, queued or in flight (StudyDesk#234).
 * @param {number} [opts.now]
 * @returns {Array<{kind: string, payload: object}>}
 */
import { assignmentAttachmentOps } from './childDeletes.js';
import { heldIds } from './autoSaveHold.js';

// StudyDesk#243. `purge_soft_deleted()` hard-deletes the tombstones of
// subjects, grades and study_sessions 90 days after `deleted_at`. A row this
// device still holds whose tombstone was purged looks exactly like a row that
// never reached the server. A delete always comes after the last edit of the
// row it removed, so a row edited in the last 90 days cannot be one of those;
// the 10-day margin covers clock skew.
//
// limecore#89: the purge is about to cover every StudyDesk table (assignments,
// exams, notes, terms, timetable, planned blocks, commitments, attendance,
// counters). The guard applies to every table this module rescues, BEFORE that
// purge runs, so no install ever re-uploads a row whose tombstone it removed.
export const PURGE_SAFE_MS = 80 * 24 * 60 * 60 * 1000;

/** True when a row absent from the server may be a purged deletion rather
 *  than an unsynced row (see above). Only on a device that has synced this
 *  account before; a guest signing in or a fresh install rescues everything. */
export function mayBePurged(row, { syncedBefore, now = Date.now() } = {}) {
  if (!syncedBefore) return false;
  const at = new Date(row?.updatedAt || 0).getTime();
  return !(now - at < PURGE_SAFE_MS);
}

export function findUnsynced(state, remote, opts = {}) {
  const { syncedBefore = false, queuedIds = null, now = Date.now() } = opts;
  // StudyDesk#243: on a device that has synced this account before, a course,
  // grade or session absent from the server and untouched for longer than the
  // purge window is far more likely deleted elsewhere (its tombstone since
  // purged) than never pushed: every earlier pull here already offered it.
  // Re-pushing it would bring the deletion back on every device and in NCC.
  // A device with no earlier sync (a guest signing in, a fresh install)
  // rescues everything, as before.
  const maybePurged = (row) => mayBePurged(row, { syncedBefore, now });
  // StudyDesk#234: a row already in the outbox is on its way with its real
  // snapshot. A reconcile payload coalesced onto it (or appended behind the
  // in-flight copy) replaced that snapshot with this one.
  const queued = (row) => Boolean(queuedIds?.has(row.id));
  // Compare against EVERY remote row, including soft-deleted ones. A course
  // the user deleted on another device comes back from the pull carrying its
  // `deleted_at` tombstone, so it is present here and correctly skipped.
  // Comparing against live rows only would resurrect deleted courses on every
  // pull — the one way this repair could actively damage data.
  const remoteIds = (rows) => new Set((rows || []).map((r) => r.id));

  const remoteSubjects = remoteIds(remote?.subjects);
  const remoteExams = remoteIds(remote?.exams);
  const remoteAssignments = remoteIds(remote?.assignments);
  const remoteGrades = remoteIds(remote?.grades);
  // v1.13 Item 1a — see the study-session block below for why these were
  // missing and why that mattered more than the four above.
  const remoteSessions = remoteIds(remote?.sessions);
  const remotePlanned = remoteIds(remote?.plannedSessions);
  const remoteTerms = remoteIds(remote?.academicTerms);
  const remoteTimetable = remoteIds(remote?.timetableEntries);
  const remoteCommitments = remoteIds(remote?.commitments);
  const remoteNotes = remoteIds(remote?.notes);
  const remoteAttendance = remoteIds(remote?.attendance);
  // Attendance is also indexed by its NATURAL key, because that — not `id` —
  // is what the server considers the row's identity (a total unique index on
  // user/entry/date). A row this device pushed under its own uuid can come
  // back under the id the server actually stored it as, and an id-only check
  // would read that as "missing remotely" and re-enqueue it on every
  // reconcile. Harmless now that `upsertAttendance` no longer sends `id`, but
  // it is pointless queue churn and it was one leg of the v1.13 ping-pong.
  const remoteAttendanceKeys = new Set(
    (remote?.attendance || []).map((r) => `${r.timetable_entry_id}::${r.date}`),
  );

  const out = [];

  // ── Parents first ────────────────────────────────────────────────────────
  // Not for ordering — `outbox.drain` handles that by rank — but because the
  // child passes below consult this set to avoid queueing a child whose parent
  // cannot exist.
  const courses = Object.values(state?.courses || {}).filter(Boolean);
  const pushedSubjects = new Set();
  for (const c of courses) {
    if (!c.id || c.deletedAt || remoteSubjects.has(c.id) || queued(c) || maybePurged(c)) continue;
    pushedSubjects.add(c.id);
    out.push({
      kind: 'upsert_subject',
      payload: {
        id: c.id,
        name: c.name,
        credits: c.credits,
        semester: c.semester,
        schoolYear: c.schoolYear,
        color: c.color,
        // StudyDesk#237: an insert without these is an active course stamped
        // now, which the next pull's archive merge took over the local archive.
        archivedAt: c.archivedAt ?? null,
        archivedEditedAt: c.archivedEditedAt ?? undefined,
        // StudyDesk#440: a course repaired this way used to arrive without its
        // weights by kind. Null here would clear the server's, so only send them.
        kindWeights: c.kindWeights ?? undefined,
        termWeights: c.termWeights ?? undefined,
        gradeScale: c.gradeScale ?? undefined,
        sortOrder: c.sortOrder ?? undefined,
        updatedAt: c.updatedAt,
      },
    });
  }

  // A child is safe to push only if its parent is already on the server or is
  // being pushed in this same batch. Queueing a child whose course was deleted
  // locally would manufacture exactly the poison item this module exists to
  // clear — the repair must not become a new source of the bug.
  const parentWillExist = (id) => !!id && (remoteSubjects.has(id) || pushedSubjects.has(id));

  // NCC#471 — NCC deletes a course and leaves its assignments and exams to
  // StudyDesk, their only writer. Tombstone the live ones (and their files),
  // and push nothing new under such a course. `study_actions` stay, as in
  // `deleteSubject`.
  const goneSubjects = new Set((remote?.subjects || []).filter((r) => r.deleted_at).map((r) => r.id));
  const orphaned = (rows) => (rows || []).filter((r) => !r.deleted_at && goneSubjects.has(r.subject_id) && !queued(r));
  const orphanAssignments = orphaned(remote?.assignments);
  // StudyDesk#488: the pull's tables are read one by one, so a row can have been
  // moved to a live course before `subjects` was read. Each delete carries the
  // course it was decided on and the push checks it (sync.js).
  for (const r of orphanAssignments) out.push({ kind: 'delete_assignment', payload: { id: r.id, ifCourseId: r.subject_id } });
  for (const r of orphaned(remote?.exams)) out.push({ kind: 'delete_exam', payload: { id: r.id, ifCourseId: r.subject_id } });
  // Their files, and those of assignments already tombstoned under such a
  // course (#469). Only here, never from a live, partial pull: the server's
  // own row says which course the assignment is in now (#480). One with a
  // change still queued on this device waits for the next pull.
  const files = (remote?.attachments || []).filter((r) => !queued(r))
    .map((r) => ({ id: r.id, storagePath: r.storage_path, assignmentId: r.assignment_id, deletedAt: r.deleted_at }));
  const fileOwners = (remote?.assignments || []).filter((r) => goneSubjects.has(r.subject_id) && !queued(r));
  // A file goes only once the server says its assignment is deleted (#488).
  const ownerOf = new Map(files.map((f) => [f.id, f.assignmentId]));
  for (const [kind, payload] of assignmentAttachmentOps(files, fileOwners.map((r) => r.id))) {
    out.push({ kind, payload: { ...payload, ifAssignmentDeleted: ownerOf.get(payload.id) } });
  }

  for (const e of state?.exams || []) {
    if (!e?.id || e.deletedAt || remoteExams.has(e.id) || queued(e) || maybePurged(e)) continue;
    if (!parentWillExist(e.courseId) || goneSubjects.has(e.courseId)) continue;
    // The exam itself: upsertExam (sync.js) picks the columns it sends (#389).
    out.push({ kind: 'upsert_exam', payload: e });
  }

  for (const a of state?.assignments || []) {
    if (!a?.id || a.deletedAt || remoteAssignments.has(a.id) || queued(a) || maybePurged(a)) continue;
    if (!parentWillExist(a.courseId) || goneSubjects.has(a.courseId)) continue;
    out.push({
      kind: 'upsert_assignment',
      payload: {
        id: a.id,
        courseId: a.courseId,
        title: a.title,
        type: a.type,
        dueDate: a.dueDate,
        dueTime: a.dueTime,
        notes: a.notes,
        done: a.done,
        updatedAt: a.updatedAt,
      },
    });
  }

  for (const g of state?.grades || []) {
    if (!g?.id || g.deletedAt || remoteGrades.has(g.id) || queued(g) || maybePurged(g)) continue;
    if (!parentWillExist(g.subjectId)) continue;
    out.push({
      kind: 'upsert_grade',
      payload: {
        id: g.id,
        subjectId: g.subjectId,
        grade: g.grade,
        weight: g.weight,
        kind: g.kind ?? null,
        date: g.date,
        updatedAt: g.updatedAt,
      },
    });
  }

  // ── v1.13 Item 1a — study sessions ───────────────────────────────────────
  //
  // **This table was excluded from the v1.12 repair, and it is the one the
  // reported loss was in.**
  //
  // The v1.12 note said the remaining tables "either carry ON DELETE SET NULL
  // (so they cannot produce the FK failure) or have no reported loss." Both
  // halves are about issue #38, which is a FOREIGN KEY failure — and reasoning
  // from that symptom is what excluded study_sessions, because a nullable
  // subject_id genuinely cannot produce it.
  //
  // But the module's own header already gives the wider justification:
  // converging on STATE rather than replaying EVENTS repairs any loss that
  // leaves a row local-only, whatever caused it. Judged against that, the
  // exclusion had it backwards. Sessions cannot throw the FK error, so nothing
  // ever surfaced them as stuck; they simply stayed local and silent — and
  // there WAS a reported loss:
  //
  //   > "Offline sessions never synced; an app update then destroyed them.
  //      Five hours of logged study, gone from every device."   (`1cab0fb7`)
  //
  // Same account, five days later, reported that manual logging saved nothing
  // either (the 1.12.1 H1 hotfix). One person, failed twice through the same
  // gap, and this half of it was still open.
  //
  // A session with no course is legitimate — the timer can run unassigned —
  // so "no parent" and "parent missing" are different answers here and only
  // the second is a reason to hold the row back.
  for (const ss of state?.studySessions || []) {
    // StudyDesk#253: an automatic save in its Undo window is not pushed yet.
    if (!ss?.id || ss.deletedAt || remoteSessions.has(ss.id) || heldIds.has(ss.id) || queued(ss) || maybePurged(ss)) continue;
    const linked = ss.subjectId ?? ss.courseId ?? null;
    if (linked && !parentWillExist(linked)) continue;
    out.push({
      kind: 'log_session',
      payload: {
        id: ss.id,
        subjectId: linked,
        startedAt: ss.startedAt,
        durationMinutes: ss.durationMinutes,
        notes: ss.notes,
        focusRating: ss.focusRating,
        aiDebriefRaw: ss.aiDebriefRaw,
        aiSubjectCovered: ss.aiSubjectCovered,
        aiComprehension: ss.aiComprehension,
        aiConfusionFlags: ss.aiConfusionFlags,
        aiSessionSummary: ss.aiSessionSummary,
        activity: ss.activity,
        updatedAt: ss.updatedAt,
      },
    });
  }

  // ── The term tree, and what hangs off it ─────────────────────────────────
  //
  // Terms are their own parent chain (a jakso hangs off a semester hangs off a
  // school year), so a term whose PARENT term is also local-only has to go in
  // the same batch or its FK fails for real. `upsert_term` is rank 0 in the
  // outbox and reconcile emits in array order, so ordering holds as long as
  // the local list is itself ordered parent-first — which the term editor
  // guarantees, since a child cannot be created before its parent exists.
  const pushedTerms = new Set();
  for (const tm of state?.academicTerms || []) {
    if (!tm?.id || tm.deletedAt || remoteTerms.has(tm.id) || queued(tm) || maybePurged(tm)) continue;
    pushedTerms.add(tm.id);
    out.push({
      kind: 'upsert_term',
      payload: {
        id: tm.id,
        parentId: tm.parentId,
        level: tm.level,
        name: tm.name,
        startsOn: tm.startsOn,
        endsOn: tm.endsOn,
        position: tm.position,
        updatedAt: tm.updatedAt,
      },
    });
  }
  const termWillExist = (id) => !id || remoteTerms.has(id) || pushedTerms.has(id);

  for (const te of state?.timetableEntries || []) {
    if (!te?.id || te.deletedAt || remoteTimetable.has(te.id) || queued(te) || maybePurged(te)) continue;
    // Two parents, and both have to hold.
    if (!termWillExist(te.termId)) continue;
    if (te.subjectId && !parentWillExist(te.subjectId)) continue;
    out.push({
      kind: 'upsert_timetable',
      payload: {
        id: te.id,
        termId: te.termId,
        subjectId: te.subjectId,
        title: te.title,
        weekday: te.weekday,
        startsAt: te.startsAt,
        endsAt: te.endsAt,
        room: te.room,
        color: te.color,
        weekParity: te.weekParity,
        seriesId: te.seriesId,
        updatedAt: te.updatedAt,
      },
    });
  }

  // Planned blocks are intentions, not evidence — they must never become a
  // study_sessions row (NEXUS_V19_BUILD_PLAN Item 14a). Pushing them through
  // their own kind keeps that separation: `upsert_planned` writes
  // planned_sessions and touches nothing else.
  for (const ps of state?.plannedSessions || []) {
    if (!ps?.id || ps.deletedAt || remotePlanned.has(ps.id) || heldIds.has(ps.id) || queued(ps) || maybePurged(ps)) continue;
    if (ps.subjectId && !parentWillExist(ps.subjectId)) continue;
    out.push({
      kind: 'upsert_planned',
      payload: {
        id: ps.id,
        subjectId: ps.subjectId,
        startsAt: ps.startsAt,
        durationMinutes: ps.durationMinutes,
        title: ps.title,
        notes: ps.notes,
        fulfilledBy: ps.fulfilledBy,
        dismissedAt: ps.dismissedAt,
        seriesId: ps.seriesId,
        updatedAt: ps.updatedAt,
      },
    });
  }

  // Commitments have no parent at all — training, clubs, shifts are not
  // attached to a course — so there is no guard to apply.
  for (const cm of state?.commitments || []) {
    if (!cm?.id || cm.deletedAt || remoteCommitments.has(cm.id) || queued(cm) || maybePurged(cm)) continue;
    out.push({
      kind: 'upsert_commitment',
      payload: {
        id: cm.id,
        title: cm.title,
        color: cm.color,
        weekday: cm.weekday,
        startsOn: cm.startsOn,
        endsOn: cm.endsOn,
        intervalWeeks: cm.intervalWeeks,
        startTime: cm.startTime,
        endTime: cm.endTime,
        notes: cm.notes,
        updatedAt: cm.updatedAt,
      },
    });
  }

  // ── v1.13 Item 1b — notebook entries ─────────────────────────────────────
  //
  // In from the start rather than added after the first loss report. The
  // build plan's argument for shipping durability BEFORE the notebook is
  // exactly this: "Notes are far more precious to a student than session
  // logs, so putting a notebook on that storage layer means the next
  // data-loss report is somebody's exam revision rather than their timer
  // history."
  //
  // `course_id` is nullable and `ON DELETE SET NULL`, so an unfiled note and
  // a note whose course was deleted are both legitimate and neither is a
  // reason to hold it back. Only a course that is about to exist nowhere is.
  for (const n of state?.notes || []) {
    if (!n?.id || n.deletedAt || remoteNotes.has(n.id) || queued(n) || maybePurged(n)) continue;
    if (n.courseId && !parentWillExist(n.courseId)) continue;
    out.push({
      kind: 'upsert_note',
      payload: {
        id: n.id,
        courseId: n.courseId,
        title: n.title,
        lessonDate: n.lessonDate,
        content: n.content,
        // StudyDesk#234: without these the server stored layout = null under
        // a 'now' stamp, and the next pull wiped the arrangement everywhere.
        layout: n.layout ?? null,
        updatedAt: n.updatedAt,
        // Deliberately dropped when the session is not on the server: the
        // note is worth far more than its session link, and an FK to a
        // session that never synced would fail the whole upsert. The link is
        // a nicety; the writing is the point.
        // Tests the sessions this pass is ITSELF pushing as well as the ones
        // already remote. v1.13 review: it checked `remote.sessions` only, a
        // few lines below emitting `log_session` items for exactly the
        // sessions an offline user's notes are linked to — so reconcile, whose
        // whole job here is rescuing that user's data, pushed `session_id:
        // null` for their notes and the next pull's LWW wrote that null back
        // over the local link. The rescue severed the thing it was rescuing.
        //
        // `log_session` ranks 0 and drains before `upsert_note`, so a session
        // queued in this same pass will exist by the time the note is written.
        sessionId: n.sessionId && (
          remoteIds(remote?.sessions).has(n.sessionId)
          || out.some((o) => o.kind === 'log_session' && o.payload?.id === n.sessionId)
        ) ? n.sessionId : null,
      },
    });
  }

  // ── v1.13 Tier 2 — attendance (#31) ──────────────────────────────────────
  //
  // In from the start, same reasoning as the notebook: a table that can hold
  // local-only rows gets repaired, rather than waiting for someone to report
  // that their attendance record vanished.
  //
  // The parent is the timetable entry, and it must exist — an attendance row
  // is meaningless without the lesson it records, and its FK cascades.
  for (const a of state?.attendance || []) {
    if (!a?.id || a.deletedAt || remoteAttendance.has(a.id) || queued(a) || maybePurged(a)) continue;
    if (remoteAttendanceKeys.has(`${a.timetableEntryId}::${a.date}`)) continue;
    if (!a.timetableEntryId) continue;
    const parentPushed = out.some((o) => o.kind === 'upsert_timetable' && o.payload.id === a.timetableEntryId);
    if (!remoteTimetable.has(a.timetableEntryId) && !parentPushed) continue;
    out.push({
      kind: 'upsert_attendance',
      payload: {
        id: a.id,
        timetableEntryId: a.timetableEntryId,
        date: a.date,
        status: a.status,
        note: a.note,
        updatedAt: a.updatedAt,
      },
    });
  }

  return out;
}

/**
 * Enqueue everything `findUnsynced` turns up. Returns the number queued so the
 * caller can report it.
 *
 * v1.13 Item 1a widened this from the four `subjects` foreign-key tables that
 * issue #38 named to every table that can hold a local-only row:
 * `study_sessions`, `academic_terms`, `timetable_entries`, `planned_sessions`
 * and `commitments` are now repaired too.
 *
 * The narrower scope was chosen because #38 presents as a FOREIGN KEY error,
 * and the excluded tables cannot throw one. That is true and it is the wrong
 * test: a row that fails loudly at least gets noticed, while a row that stays
 * local-only in silence is the shape that lost somebody five hours of study.
 *
 * `study_actions` remains out, and this one IS deliberate: only manual to-dos
 * live in `state.actions`, the Actions view derives its suggestions at render
 * time, and `applyRemotePull` already removes actions by tombstone rather than
 * keeping them — so a local-only action is a to-do the user can see and
 * re-create, not silent loss of recorded work. Attachments are out for the
 * reason `KIND_DISPATCH` gives: a File cannot survive the queue's JSON round
 * trip, so an upload has to be online and reports its own failure.
 */
export function reconcileUnsynced(state, remote, outbox, { userId } = {}) {
  const queuedIds = new Set();
  for (const it of outbox.queuedItems?.() || []) if (it?.payload?.id) queuedIds.add(it.payload.id);
  const syncedBefore = hasSyncedBefore(userId, outbox);
  const items = findUnsynced(state, remote, { syncedBefore, queuedIds });
  markFullPull(userId);
  // v1.18.1 (StudyDesk#146): in one batch. After the id migration every row
  // of an old install is local-only, and queueing them one by one froze the
  // first launch for seconds (see `outbox.enqueueMany`).
  if (items.length) outbox.enqueueMany(items);
  return items.length;
}

// StudyDesk#243: whether this device completed a full pull for this account
// before this one. It holds the user id, so it never vouches for another
// account. A device updated from a build without this key falls back to its
// outbox meta: a successful push means it has synced this account before (the
// meta is cleared on every account change, see accountWipe.js).
const FULL_PULL_KEY = 'sd-full-pull-user';

export function hasSyncedBefore(userId, outbox) {
  if (!userId) return false;
  try {
    if (localStorage.getItem(FULL_PULL_KEY) === userId) return true;
  } catch { /* storage blocked: fall back to the outbox */ }
  return Boolean(outbox.getStatus?.().lastSuccessAt);
}

function markFullPull(userId) {
  if (!userId) return;
  try { localStorage.setItem(FULL_PULL_KEY, userId); } catch { /* best effort */ }
}

/**
 * StudyDesk#496 — an assignment with no course here whose server row is in a
 * live course (a feed set to "Not mapped" by an earlier build) gets that course
 * back, keeping this device's other edits. If the user has deleted the course
 * since and the delete is not sent yet, the course stays: they could not see
 * the assignment was in it. Run on a full pull, before its merge.
 *
 * @returns {string[]} names of the courses kept from being deleted.
 */
export function repairCourseless(state, remote, outbox, dispatch) {
  const rows = new Map((remote?.assignments || []).map((r) => [r.id, r]));
  const subjects = new Map((remote?.subjects || []).map((s) => [s.id, s]));
  if (!remote?.assignments || !remote?.subjects) return [];
  const unsent = new Set(outbox.queuedItems().filter((i) => i.kind === 'delete_subject').map((i) => i.payload?.id));
  const kept = new Set();
  const give = [];
  const push = [];
  for (const a of state?.assignments || []) {
    const r = a.courseId ? null : rows.get(a.id);
    const subject = r && !r.deleted_at && subjects.get(r.subject_id);
    if (!subject || subject.deleted_at) continue;
    if (state.courses?.[r.subject_id]?.deletedAt) {
      if (!unsent.has(r.subject_id)) continue;
      kept.add(r.subject_id);
    }
    // Newer here: pushed, one tick past its own edit. Older: the merge takes
    // the server's row.
    const mine = Date.parse(a.updatedAt) > Date.parse(r.updated_at);
    const row = { ...a, courseId: r.subject_id, updatedAt: mine ? new Date(Date.parse(a.updatedAt) + 1).toISOString() : a.updatedAt };
    give.push(row);
    if (mine) push.push({ kind: 'upsert_assignment', payload: row });
  }
  outbox.settleCourseless(kept);
  if (give.length) dispatch({ type: 'REPAIR_COURSELESS', restore: [...kept], rows: give });
  if (push.length) outbox.enqueueMany(push);
  return [...kept].map((id) => subjects.get(id).name);
}
