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

/**
 * StudyDesk#332 — what the background tick service should be doing.
 * Returns null for "stopped", or { endsAt } (epoch ms; 0 for a stopwatch,
 * which has no end) for "running".
 *
 * Only while a focus block runs, never in a break, and only with both the
 * tick and "keep ticking in the background" on. Whether it is AUDIBLE is not
 * decided here: the service is silent while the app is on screen (the web
 * tick plays then) and applies the ringer / DND rule itself.
 *
 * @param {{ native: boolean, enabled: boolean, background: boolean,
 *           snap: object|null, now: number }} s
 */
export function backgroundTickPlan({ native, enabled, background, snap, now }) {
  if (!native || !enabled || !background || !snap || snap.isBreak) return null;
  if (snap.mode === 'stopwatch') return { endsAt: 0 };
  // secs is whole seconds left, floored, so the end is up to a second later.
  return { endsAt: now + snap.secs * 1000 + 999 };
}
