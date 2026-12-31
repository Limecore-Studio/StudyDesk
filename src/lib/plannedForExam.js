// StudyDesk#154: the blocks the exam planner made for an exam. They carry the
// exam's id as their series (acceptSteps in examPlanner.js), which is how they
// are found again when the exam is planned anew, deleted, ticked off or moved.
import { toLocalISO } from './dates.js';

/** Still owed and still ahead. Past, logged and dropped blocks are not in it. */
export function earlierPlan(plannedSessions, examId, now) {
  return blocksAhead(plannedSessions, [examId], now);
}

/** The same for several exams, optionally only blocks on `from` or later and
 *  before `until` (local days). */
export function blocksAhead(plannedSessions, examIds, now, { from, until } = {}) {
  const ids = new Set(examIds);
  return (plannedSessions || []).filter((p) => {
    if (!p || !p.seriesId || !ids.has(p.seriesId) || p.deletedAt || p.fulfilledBy || p.dismissedAt) return false;
    const at = new Date(p.startsAt);
    if (!(at.getTime() > now.getTime())) return false;
    const day = toLocalISO(at);
    return (!from || day >= from) && (!until || day < until);
  });
}
