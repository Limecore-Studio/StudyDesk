// StudyDesk#330 (v1.24) — the optional tour of the main tabs.
//
// Offered to new users only, as a line on Next Up for the first week after
// setup (StudyDesk#569, lib/firstDay.js), with closing it just as easy as
// taking the tour. After that it is only reachable from Settings → Help
// ("Take the tour again"), and that is all existing users ever see of it.
//
// What it remembers is device-level and local (`sd-tour`): 'done' once the
// last step was reached, 'skipped' if it was declined or closed early. It is
// not account data, so it does not sync and the account wipe leaves it alone,
// like the onboarding flag. Nothing reads it to decide whether to show the
// tour unasked; it only picks the Help button's wording.
//
// The steps, in order. Each names a place App can go to (App.goFirstStep);
// the screen is features/help/Tour.jsx, the strings help.* (helpStrings.js).

export const TOUR_KEY = 'sd-tour';

export const TOUR_STEPS = ['list', 'calendar', 'timer', 'notes', 'grades', 'timetable'];

export function readTourStatus(storage = globalThis.localStorage) {
  try {
    const v = storage?.getItem(TOUR_KEY);
    return v === 'done' || v === 'skipped' ? v : null;
  } catch {
    return null;
  }
}

function write(status, storage) {
  try { storage?.setItem(TOUR_KEY, status); } catch { /* private mode */ }
}

/** The closed tour. */
export const TOUR_CLOSED = { open: false, step: 0 };

/**
 * The tour's state machine: `{ open, step }`. Actions: 'start', 'next',
 * 'back', 'close' (Esc, the close button, or Skip), 'finish'.
 * Side effect: 'close' records 'skipped' unless the tour was finished before
 * (a replay closed early must not forget that), 'finish' records 'done'.
 */
export function tourReduce(state, action, storage = globalThis.localStorage) {
  switch (action) {
    case 'start':
      return { open: true, step: 0 };
    case 'next':
      if (!state.open) return state;
      if (state.step >= TOUR_STEPS.length - 1) return tourReduce(state, 'finish', storage);
      return { ...state, step: state.step + 1 };
    case 'back':
      return state.open && state.step > 0 ? { ...state, step: state.step - 1 } : state;
    case 'close':
      if (readTourStatus(storage) !== 'done') write('skipped', storage);
      return TOUR_CLOSED;
    case 'finish':
      write('done', storage);
      return TOUR_CLOSED;
    default:
      return state;
  }
}

/** Onboarding's answer to "Take a quick tour?": declining records 'skipped'. */
export function declineTour(storage = globalThis.localStorage) {
  if (readTourStatus(storage) !== 'done') write('skipped', storage);
}
