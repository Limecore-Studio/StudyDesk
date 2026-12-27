// StudyDesk#569 — "this device just finished setup".
//
// The reminder question, the tour line and the school-system question are for
// new people only, and an existing install cannot be told apart by its data:
// many have no grades, no school system and no tour status. So setup leaves a
// marker, and no marker means none of the three is ever asked. Each one is
// asked while its flag is true; answering or skipping it sets the flag to false.
//
// Device-level, like `studydesk-onboarded`: not synced, not tracked.
import { addDays, toLocalISO } from './dates.js';

const KEY = 'studydesk-first-day';
export const TOUR_LINE_DAYS = 7;

/** Setup finished. `remind`: Android only, the one place deadlines give reminders. */
export function startFirstDay({ remind }, today = toLocalISO(new Date())) {
  try { localStorage.setItem(KEY, JSON.stringify({ on: today, remind: !!remind, tour: true, system: true })); } catch { /* private mode: nothing is asked */ }
}

/** The marker, or null. */
export function readFirstDay() {
  try {
    const m = JSON.parse(localStorage.getItem(KEY));
    return m && typeof m === 'object' && typeof m.on === 'string' ? m : null;
  } catch { return null; }
}

/** 'remind' | 'tour' | 'system' has its answer and is not asked again. */
export function answerFirstDay(flag) {
  const m = readFirstDay();
  if (!m?.[flag]) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ...m, [flag]: false })); } catch { /* private mode */ }
}

/** The tour line goes by itself a week after setup. */
export const tourLineDue = (m, today = toLocalISO(new Date())) => !!m?.tour && today < addDays(m.on, TOUR_LINE_DAYS);

/** Set up today. */
export const isFirstDay = (m, today = toLocalISO(new Date())) => m?.on === today;

/** On the first day "Next steps" waits for the reminder answer: one question at a time. */
export const stepsWait = (m, today = toLocalISO(new Date())) => !!m?.remind && isFirstDay(m, today);

/**
 * Whether Grades opens on the school-system question. For a signed-in user it
 * waits for the first pull: grades or a choice may be on the way.
 */
export function askSchoolSystem(m, state, ready) {
  return !!m?.system && ready && !schoolSystemSettled(state);
}

/** A grade, a chosen system or another scale is an answer already. */
export function schoolSystemSettled(state) {
  return (state.grades || []).some((g) => !g.deletedAt) || !!state.schoolSystem || (state.gradeMode || 'ib') !== 'ib';
}
