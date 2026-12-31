// StudyDesk#598, #596, #597: Next Up asks for one thing at a time. The order is
// decided here and nowhere else. Loaded with FirstDay.jsx, not at startup.
//
//   back    past deadlines, on the day someone returns after two weeks away
//   past    past deadlines that are still open
//   remind  "Want reminders?" (Android, after setup)
//   steps   "Next steps"
//   tour    "New here?"
//
// On the first day the reminder question comes before Next steps, because it is
// about the deadline that was just added. From the second day it is the other
// way round, so a question nobody answers can't hold back the suggestion to
// study. While the page itself asks for a course or a deadline, only `back`,
// `past` and `tour` may sit beside that form.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { daysUntil } from './deadlines.js';
import { isFirstDay, readFirstDay, tourLineDue } from './firstDay.js';
import { outstandingSteps } from './firstSteps.js';
import { noteVisit } from './lastVisit.js';
import { pastDeadlines, pastHidden } from './pastDeadlines.js';
import { readTourStatus } from './tour.js';

const FIRST_DAY = ['back', 'past', 'remind', 'steps', 'tour'];
const LATER = ['back', 'past', 'steps', 'remind', 'tour'];
const BESIDE_FORM = ['back', 'past', 'tour'];

/** The one thing to ask, or null. `open` says which questions have something to ask. */
export function pickAsk(open, { firstDay = false, form = false } = {}) {
  return (firstDay ? FIRST_DAY : LATER).find((q) => open[q] && (!form || BESIDE_FORM.includes(q))) ?? null;
}

/** Whether Next Up is showing its course or deadline form. */
export function asksForm(state) {
  if (!Object.values(state.courses || {}).some((c) => !c.deletedAt)) return true;
  return ![...(state.assignments || []), ...(state.exams || [])].some((x) => x.dueDate && !x.done && daysUntil(x.dueDate) >= 0);
}

export function nextUpAsk(state, { native = Capacitor.isNativePlatform() } = {}) {
  const marker = readFirstDay();
  const past = pastDeadlines(state);
  const open = {
    back: past.length > 0 && noteVisit(),
    past: past.length > 0 && !pastHidden(past),
    // Android only: elsewhere a deadline gives no reminder, so the question
    // would promise what does not happen.
    remind: !!marker?.remind && !state.notifEnabled && native,
    steps: outstandingSteps(state).length > 0,
    tour: tourLineDue(marker) && readTourStatus() === null,
  };
  return pickAsk(open, { firstDay: isFirstDay(marker), form: asksForm(state) });
}

// The answers live in localStorage, which React does not see, and two places on
// the page show the result.
const listeners = new Set();
let version = 0;
const answered = () => version;
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function askAnswered() {
  version += 1;
  for (const fn of listeners) fn();
}

export function useNextUpAsk(state) {
  useSyncExternalStore(subscribe, answered, answered);
  // An app left open for two weeks comes back without starting again.
  const [, look] = useState(0);
  const onVisible = useCallback(() => { if (document.visibilityState === 'visible') look((n) => n + 1); }, []);
  useEffect(() => {
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [onVisible]);
  return nextUpAsk(state);
}
