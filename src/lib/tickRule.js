// v1.23 (StudyDesk#329) — when the timer tick plays. See tickSound.js for the
// reasoning behind each case.

/**
 * @param {{ enabled: boolean, snap: object|null, visible: boolean,
 *           quiet: boolean, tickWhenQuiet: boolean }} s
 */
export function shouldTick({ enabled, snap, visible, quiet, tickWhenQuiet }) {
  if (!enabled || !snap || !visible) return false;
  if (snap.isBreak) return false;
  if (quiet && !tickWhenQuiet) return false;
  return true;
}
