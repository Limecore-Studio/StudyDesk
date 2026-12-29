// StudyDesk#568 — the user's own course order (`sortOrder`, subjects.sort_order).
// One order for every list and picker. Courses without a number (new ones, or
// all of them until the user arranges them) come after, in the order they had.

const place = (c) => c.sortOrder ?? Infinity;

/** Every course that is not deleted, in the user's order. */
export function orderedCourses(courses) {
  // Infinity - Infinity is NaN: equal, and the sort is stable.
  return Object.values(courses || {}).filter((c) => c && !c.deletedAt).sort((a, b) => (place(a) - place(b)) || 0);
}

/** The ones still being studied. */
export const activeCourses = (courses) => orderedCourses(courses).filter((c) => !c.archivedAt);

/** What to save for `list`, courses in their new order. Always the whole list,
 *  under one id: in the queue a newer order then replaces an older one, which
 *  otherwise could fail, be sent again later and bring old places back. */
export const orderPayload = (list) => ({ id: 'course-order', moves: list.map((c, i) => ({ id: c.id, sortOrder: i })) });
