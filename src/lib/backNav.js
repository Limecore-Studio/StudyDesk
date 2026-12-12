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

// Layers above the page close first, one per Back, the same as Esc (#378, and
// the #387 review): the confirm dialog (cancel), a kit sheet or form (a form's
// own close, so a changed form asks "Discard changes?"), a Settings subpage.
// Each pushes itself when it opens, so the newest is on top; only with none
// open does backStep move the page.
const layers = [];
export function pushBackLayer(fn) {
  layers.push(fn);
  return () => layers.includes(fn) && layers.splice(layers.lastIndexOf(fn), 1);
}
/** Back on the topmost layer; false when there is none (App then runs backStep). */
export function runBackLayers() {
  const top = layers.at(-1);
  top?.();
  return !!top;
}
