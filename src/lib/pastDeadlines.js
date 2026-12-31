// StudyDesk#598: open deadlines from before today. Next Up lists only what is
// ahead, so these were mentioned nowhere on it.
import { daysUntil } from './deadlines.js';

const KEY = 'studydesk-past-hidden';

/** [{ kind, id }], the shape doneList.toggleFor takes. Plan leaves archived
 *  courses to their own page, so their old deadlines are not counted here. */
export function pastDeadlines(state) {
  const open = (kind) => (x) => (x.dueDate && !x.done && !x.deletedAt && daysUntil(x.dueDate) < 0
    && !state.courses?.[x.courseId]?.archivedAt ? [{ kind, id: x.id }] : []);
  return [...(state.assignments || []).flatMap(open('assignment')), ...(state.exams || []).flatMap(open('exam'))];
}

function readHidden() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    return new Set(Array.isArray(v) ? v : []);
  } catch { return new Set(); }
}

/** Closed for these; it comes back when another deadline passes. */
export function hidePast(items) {
  try { localStorage.setItem(KEY, JSON.stringify(items.map((x) => x.id))); } catch { /* private mode */ }
}

export function pastHidden(items) {
  const hidden = readHidden();
  return items.every((x) => hidden.has(x.id));
}
