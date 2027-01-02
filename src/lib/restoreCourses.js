// Put archived courses back among the ones being studied, here and on the server.
import * as outbox from './outbox.js';
import { stampNow } from './serverClock.js';

export function restoreCourses(courses, { dispatch, session }) {
  if (!courses.length) return;
  const stamp = stampNow();
  for (const c of courses) dispatch({ type: 'RESTORE_COURSE', id: c.id, stamp });
  if (!session) return;
  const snapshot = {};
  for (const c of courses) snapshot[c.id] = c;
  outbox.enqueue('archive_courses', { courses: snapshot, at: null, stamp });
}
