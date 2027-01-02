// StudyDesk#591 — after five days of use, one card on Next Up invites the
// person to try new versions early. Counted and remembered on this device
// only; nothing is sent. Either answer is the last one.
import { daysUsed } from './lastVisit.js';
import { readTimerSnapshot } from './timerSnapshot.js';

const KEY = 'studydesk-early-access';
export const EARLY_ACCESS_URL = 'https://limecore.dev/#early-access';
export const AFTER_DAYS = 5;

// A block that was paused and left alone this long is not a session any more.
const PAUSED_FOR = 4 * 3600 * 1000;

const answered = () => {
  try { return localStorage.getItem(KEY) === '1'; } catch { return true; } // private mode: it could not be "once"
};

/** A focus session or its break, running or paused a moment ago. */
function inSession(now) {
  if (readTimerSnapshot(now)) return true;
  try {
    const started = JSON.parse(localStorage.getItem('sd-timer'))?.phaseStartedAt;
    return typeof started === 'number' && now - started < PAUSED_FOR;
  } catch { return false; }
}

export const earlyAccessDue = (now = Date.now()) => !answered() && daysUsed() >= AFTER_DAYS && !inSession(now);

export function endEarlyAccess() {
  try { localStorage.setItem(KEY, '1'); } catch { /* private mode: never shown */ }
}
