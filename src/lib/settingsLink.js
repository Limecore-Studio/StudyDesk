// StudyDesk#377/#378 (v1.24 polish) — open Settings at one of its pages.
// The Grades summary line ("term · scale · rule") opens Settings → Grades.
// The page travels in a module variable rather than the store: it is a
// one-shot navigation hint, not state worth persisting or syncing.
let pending = null;

export function openSettingsPage(dispatch, page) {
  pending = page;
  dispatch({ type: 'SET_VIEW', view: 'settings' });
}

/** The page asked for, once; null after the first read. */
export function takeSettingsPage() {
  const p = pending;
  pending = null;
  return p;
}
