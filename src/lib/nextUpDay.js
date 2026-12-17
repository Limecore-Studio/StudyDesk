// E2b (v1.24, accepted by the owner): when nothing is due, Next Up shows the
// rest of today: its lessons and the free windows still ahead. The same
// sources and the same free-window rule as the Calendar day panel (lessons,
// blockers, logged and planned study, the Study-until setting), so the two
// never disagree; only the window starts at "now", since a gap that has
// passed is no use on Next Up.
import { lessonsOn } from './timetable.js';
import { commitmentsOn } from './commitments.js';
import { buildEvents } from './calendar.js';
import { breakOn } from './breaks.js';
import { ribbonWindow, freeSlots } from './weekRibbon.js';

/** { lessons, gaps } for `iso`, free windows from `nowMin` (rounded up to the
 *  next quarter hour). Nothing on a break day or without a timetable. */
export function nextUpDay(state, iso, nowMin, { breaks = [], weekStart = 1 } = {}) {
  if (!(state.timetableEntries || []).length || breakOn(breaks, iso)) return { lessons: [], gaps: [] };
  const lessons = lessonsOn(state, iso, weekStart);
  const day = buildEvents(state).byDay.get(iso) || [];
  const busy = [...lessons, ...commitmentsOn(state, iso), ...day.filter((i) => i.kind === 'session' || i.kind === 'planned')];
  const win = ribbonWindow(busy, undefined, state.studyUntil);
  const from = Math.max(win.from, Math.ceil(nowMin / 15) * 15);
  return { lessons, gaps: from < win.to ? freeSlots(busy, { from, to: win.to }) : [] };
}
