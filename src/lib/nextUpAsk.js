// StudyDesk#598, #596, #597: Next Up asks for one thing at a time. The order is
// decided here and nowhere else. Loaded with FirstDay.jsx, not at startup.
//
//   back    past deadlines, on the day someone returns after two weeks away
//   past    past deadlines that are still open
//   ios     "Add StudyDesk to your Home Screen" (Safari on an iPhone, once)
//   early   "Want to try new things first?" (from the fifth day of use, once)
//   remind  "Want reminders?" (Android, after setup)
//   more    "What else is due?" (after setup, until there are three deadlines)
//   steps   "Next steps"
//   tour    "New here?"
//   widget  the home screen widget (Android, from the second day, once)
//
// On the first day `remind` and `more` come before Next steps, because they are
// about the deadline that was just added. From the second day it is the other
// way round, so a question nobody answers can't hold back the suggestion to
// study. The iPhone and early-access cards are answered with one tap and never
// return, so they go before the setup suggestions, which could otherwise hold
// them back for good. The iPhone one comes first and from the first visit: the
// added app starts without what was typed into Safari. The widget waits for all
// the others, and for the opt-in questions above the page (widgetOffer.js).
// While the page itself asks for a course or a deadline, only `back`, `past`,
// `ios`, `early` and `tour` may sit beside that form.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { daysUntil } from './deadlines.js';
import { earlyAccessDue } from './earlyAccess.js';
import { isFirstDay, readFirstDay, tourLineDue } from './firstDay.js';
import { iosHintDue } from './iosHint.js';
import { outstandingSteps } from './firstSteps.js';
import { noteVisit } from './lastVisit.js';
import { pastDeadlines, pastHidden } from './pastDeadlines.js';
import { TIMER_CHANGE_EVENT } from './timerSnapshot.js';
import { readTourStatus } from './tour.js';
import { lookForWidget, widgetOfferDue } from './widgetOffer.js';

const FIRST_DAY = ['back', 'past', 'ios', 'early', 'remind', 'more', 'steps', 'tour', 'widget'];
const LATER = ['back', 'past', 'ios', 'early', 'steps', 'remind', 'more', 'tour', 'widget'];
const BESIDE_FORM = ['back', 'past', 'ios', 'early', 'tour'];

/** The one thing to ask, or null. `open` says which questions have something to ask. */
export function pickAsk(open, { firstDay = false, form = false } = {}) {
  return (firstDay ? FIRST_DAY : LATER).find((q) => open[q] && (!form || BESIDE_FORM.includes(q))) ?? null;
}

/** Whether Next Up is showing its course or deadline form. */
export function asksForm(state) {
  if (!Object.values(state.courses || {}).some((c) => !c.deletedAt)) return true;
  return ![...(state.assignments || []), ...(state.exams || [])].some((x) => x.dueDate && !x.done && daysUntil(x.dueDate) >= 0);
}

const ENOUGH = 3;
const deadlines = (state) => [...(state.assignments || []), ...(state.exams || [])].filter((x) => x.dueDate && !x.deletedAt).length;

export function nextUpAsk(state, { native = Capacitor.isNativePlatform() } = {}) {
  const marker = readFirstDay();
  const past = pastDeadlines(state);
  const open = {
    back: past.length > 0 && noteVisit(),
    past: past.length > 0 && !pastHidden(past),
    ios: !native && iosHintDue(),
    early: earlyAccessDue(),
    // Android only: elsewhere a deadline gives no reminder, so the question
    // would promise what does not happen.
    remind: !!marker?.remind && !state.notifEnabled && native,
    more: !!marker?.more && deadlines(state) < ENOUGH,
    steps: outstandingSteps(state).length > 0,
    tour: tourLineDue(marker) && readTourStatus() === null,
    widget: widgetOfferDue(),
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
  const onVisible = useCallback(() => {
    if (document.visibilityState !== 'visible') return;
    look((n) => n + 1);
    void lookForWidget(askAnswered);
  }, []);
  useEffect(() => {
    void lookForWidget(askAnswered);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('studydesk:consent', askAnswered);
    window.addEventListener(TIMER_CHANGE_EVENT, askAnswered);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('studydesk:consent', askAnswered);
      window.removeEventListener(TIMER_CHANGE_EVENT, askAnswered);
    };
  }, [onVisible]);
  return nextUpAsk(state);
}
