// The Android Back button, step by step: close an open dialog first; from a
// course page go back to Plan (StudyDesk#380: it went to Next Up, the "Study"
// tab); from any other screen go to Next Up; on Next Up leave the app.
// The course page's header back control (design pass 2) uses the same step.
export const COURSE_BACK = { type: "SET_VIEW", view: "plan" };

/** 'close' | 'exit' | a reducer action. */
export function backStep(view, dialogOpen) {
  if (dialogOpen) return "close";
  if (view === "status") return COURSE_BACK;
  return view === "actions" ? "exit" : { type: "SET_VIEW", view: "actions" };
}

// StudyDesk#378: a screen with its own back step (a Settings subpage on a
// phone) registers it while it is open; it returns true when it handled Back.
let hook = null;
export function setBackHook(fn) { hook = fn; }
export function runBackHook() { return hook ? hook() === true : false; }
