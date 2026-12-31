// StudyDesk#594: what "Finish and save", Skip and a mode switch hand to the
// save sheet when a block is stopped before it runs out. TimerView keeps the
// clock; this only does the arithmetic, so it can be tested.
import { blockOnClock } from './focusTimer.js';

/** Under a minute is a misclick, not a session. */
export const MIN_LOGGABLE_SECS = 60;

/** Focus time on the clock worth saving, in seconds, or 0. A stopwatch counts
 *  up and has no phases; a countdown's break is not study time. Paused time is
 *  not on the clock in either. */
export function loggableSecs({ mode, phase, secsLeft, customFocus }) {
  if (mode !== 'stopwatch' && phase !== 'focus') return 0;
  const secs = mode === 'stopwatch' ? secsLeft : customFocus * 60 - secsLeft;
  return secs >= MIN_LOGGABLE_SECS ? secs : 0;
}

/** The session a stopped block gives the save sheet, or null. The caller clears
 *  the run id and start time right after, so a second call has nothing to give
 *  (StudyDesk#240). The run's id becomes the session's: finishing the same run
 *  on two devices makes one row, whichever device started it. */
export function stoppedSession(clock, { runId, phaseStartedAt, planId, task, courseId, activity }, now = Date.now()) {
  const secs = loggableSecs(clock);
  if (!secs || !blockOnClock(runId, phaseStartedAt)) return null;
  return {
    durationMinutes: Math.max(1, Math.round(secs / 60)),
    task,
    subjectId: courseId || null,
    activity,
    startedAt: new Date(phaseStartedAt || now - secs * 1000).toISOString(),
    planId,
    runId,
  };
}
