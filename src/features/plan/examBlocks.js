// StudyDesk#154: an exam that is deleted, ticked off or moved earlier, and a
// course that is deleted, can leave study blocks from the exam planner behind,
// with their reminders. This asks whether the ones still ahead should go too.
// Logged and past blocks are never part of it.
//
// Loaded when it is needed (App.jsx `examBlocks`), so startup does not carry it.
// `app` is { confirm, t, dispatch, getState }; getState gives the state as it is
// now, because a sync can change it while the question is on screen.
import { blocksAhead } from '../../lib/plannedForExam.js';
import { holdDelete, putBack } from '../../lib/heldDelete.js';
import { toggleFor } from '../../lib/doneList.js';
import * as outbox from '../../lib/outbox.js';
import '../../i18n/askStrings.js';

/** The blocks to remove: [] to keep them, null when the question was closed
 *  without an answer. Asked again if their number changed meanwhile. */
async function ask({ confirm, t }, find, { name, moved, title }) {
  let rows = find();
  while (rows.length) {
    const yes = await confirm(t(moved ? 'ask.blocksMoved' : 'ask.blocksAhead', { count: rows.length }), {
      title: title || t('ask.blocksTitle', { name }), confirmLabel: t('ask.remove'), cancelLabel: t('ask.blocksKeep'),
    });
    if (!yes) return yes === false ? [] : null;
    const now = find();
    if (now.length === rows.length) return now;
    rows = now;
  }
  return [];
}

/** Take `rows` out here. Returns what the server delete and Undo need. */
function takeOut({ dispatch, getState }, rows) {
  if (!rows.length) return { ops: [], back: () => {} };
  // In list order, so that each index is right again when its turn comes.
  const restore = rows.map((row) => putBack('plannedSessions', getState().plannedSessions, row));
  dispatch({ type: 'DELETE_PLANNED_MANY', ids: rows.map((r) => r.id) });
  return { ops: rows.map((r) => ['delete_planned', { id: r.id }]), back: () => restore.forEach((a) => dispatch(a)) };
}

/** Delete an exam, and its blocks if the user says so. One Undo for both. */
export async function deleteExam(app, { exam }) {
  const { t, dispatch, getState } = app;
  const rows = await ask(app, () => blocksAhead(getState().plannedSessions, [exam.id], new Date()), { name: exam.title });
  if (!rows) return;
  const { exams } = getState();
  const row = exams.find((e) => e.id === exam.id);
  if (!row) return;
  const restore = putBack('exams', exams, row);
  const { ops, back } = takeOut(app, rows);
  dispatch({ type: 'DELETE_EXAM', id: row.id });
  holdDelete({ title: t('done.deleted', { title: row.title }), name: row.title, ops: [['delete_exam', { id: row.id }], ...ops], restore, onUndo: back });
}

/** After the change itself: `ids` are the exams that are done, moved or gone.
 *  For a move, `from` is the new exam day and `until` the old one. */
export async function offerRemoval(app, { ids, name, from, until }) {
  const { t, getState } = app;
  const rows = await ask(app, () => blocksAhead(getState().plannedSessions, ids, new Date(), { from, until }), { name, moved: Boolean(from) });
  if (!rows?.length) return;
  const { ops, back } = takeOut(app, rows);
  holdDelete({ title: t('ask.blocksGone', { count: rows.length }), ops, onUndo: back });
}

/** StudyDesk#595: an exam moved to another course takes the blocks still ahead
 *  with it. Nothing to ask: they are that exam's blocks. Past and logged ones
 *  stay with the course they were studied under. */
export function moveBlocks({ dispatch, getState, signedIn }, { examId, courseId }) {
  const rows = blocksAhead(getState().plannedSessions, [examId], new Date()).filter((p) => p.subjectId !== courseId);
  if (!rows.length) return;
  rows.forEach((p) => dispatch({ type: 'EDIT_PLANNED', id: p.id, subjectId: courseId }));
  if (!signedIn()) return;
  // Every column, as the calendar sends it: one left out would be cleared.
  outbox.enqueueMany(rows.map((p) => ({ kind: 'upsert_planned', payload: {
    id: p.id, subjectId: courseId, startsAt: p.startsAt, durationMinutes: p.durationMinutes, title: p.title,
    notes: p.notes, fulfilledBy: null, dismissedAt: null, seriesId: p.seriesId,
  } })));
}

/** StudyDesk#598: tick many at once. `items` are { kind, id }. Each one gets the
 *  action a single tick gives, so it syncs the same way; the exams' blocks are
 *  asked about once for all of them, before anything changes, and one Undo
 *  takes it all back. Closing the question ticks nothing. */
export async function markAllDone(app, { items }) {
  const { t, dispatch, getState } = app;
  const rowOf = (x) => getState()[x.kind === 'exam' ? 'exams' : 'assignments'].find((r) => r.id === x.id);
  // Read again after the question: a sync may have ticked or removed some.
  const which = (done) => (x) => { const row = rowOf(x); return row && !row.deletedAt && Boolean(row.done) === done; };
  const exams = items.filter((x) => x.kind === 'exam').map((x) => x.id);
  const find = () => blocksAhead(getState().plannedSessions, exams, new Date());
  const of = [...new Set(find().map((p) => p.seriesId))];
  const rows = await ask(app, find, of.length === 1 ? { name: rowOf({ kind: 'exam', id: of[0] })?.title } : { title: t('ask.blocksTitleMany') });
  if (!rows) return;
  const ticked = items.filter(which(false));
  if (!ticked.length) return;
  const { ops, back } = takeOut(app, rows);
  ticked.forEach((x) => dispatch(toggleFor(x)));
  holdDelete({
    title: t('ask.markedMany', { count: ticked.length }), ops,
    onUndo: () => { back(); ticked.filter(which(true)).forEach((x) => dispatch(toggleFor(x))); },
  });
}
