// v1.23 (StudyDesk#329) — the timer tick's two device-level settings.
//
// Kept in localStorage only, not in app state: only Settings and the lazily
// loaded controller (timerTick.js) read them, and app state is in the startup
// bundle, which has no room to spare (check:bundle-size). App's hook
// (app/useTimerTick.js) inlines the key and event name for the same reason;
// they must match the ones here.
export const TICK_KEY = 'studydesk-timer-tick';
export const TICK_QUIET_KEY = 'studydesk-timer-tick-quiet';
// StudyDesk#332 (v1.24) — Android: keep ticking while the app is in the background.
export const TICK_BG_KEY = 'studydesk-timer-tick-bg';
export const TICK_EVENT = 'studydesk:timer-tick-change';

const read = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };

/** Off unless chosen. */
export const tickEnabled = () => read(TICK_KEY);
/** Tick while the phone is on silent / Do Not Disturb. Off unless chosen. */
export const tickWhenQuiet = () => read(TICK_QUIET_KEY);

/** Keep ticking in the background (Android, a foreground service). Off unless chosen. */
export const tickInBackground = () => read(TICK_BG_KEY);

export function setTickPref(key, on) {
  try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* private mode: stays off */ }
  window.dispatchEvent(new Event(TICK_EVENT));
}
