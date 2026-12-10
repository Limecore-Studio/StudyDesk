// v1.23 (StudyDesk#329) — the optional timer tick's controller.
//
// Loaded only when the setting is on (app/useTimerTick.js), so none of this is
// in the startup bundle (check:bundle-size): most people never switch it on.
//
// It reads the same `sd-timer` snapshot as the in-app pill, so it cannot
// disagree with it about whether a block is running, and it lives at app level
// rather than in TimerView because TimerView unmounts when the user switches
// tabs mid-block. The rule for when it ticks is tickRule.js `shouldTick`.
import { readTimerSnapshot, subscribeTimer } from './timerSnapshot.js';
import { Capacitor } from '@capacitor/core';
import i18n from 'i18next';
import { shouldTick, backgroundTickPlan } from './tickRule.js';
import { playTick, stopTicks } from './tickSound.js';
import { phoneIsQuiet, tickService } from './focusMode.js';
import { tickWhenQuiet, tickInBackground } from './tickPrefs.js';
import '../i18n/tickBgStrings.js'; // tickBg.* (the service's notification)

// How often the ringer / DND state is re-read while ticking. A phone switched
// to silent mid-block goes quiet within this.
const QUIET_POLL_MS = 10_000;

/** Start following the timer. Returns the function that stops everything. */
export function startTimerTick() {
  // Unknown until asked: quiet, so the first tick never beats the check.
  let quiet = true;
  let tickId = null;
  let pollId = null;
  // Whether the last tick played. The audio device is released only when that
  // changes to false, not on every silent second: 1.23.0 rc closed and reopened
  // an AudioContext each second while silenced (StudyDesk#340).
  let sounding = false;

  const ask = () => phoneIsQuiet().then((q) => { quiet = q; });
  const due = () => shouldTick({
    enabled: true,
    snap: readTimerSnapshot(),
    visible: document.visibilityState === 'visible',
    quiet,
    tickWhenQuiet: tickWhenQuiet(),
  });
  const tick = () => {
    // Re-checked every second, so a pause, the end of a block or the switch
    // to a break is silent from the very next tick.
    if (due()) { playTick(); sounding = true; }
    else if (sounding) { stopTicks(); sounding = false; } // silenced mid-block
  };

  // StudyDesk#332 — the Android background tick (TimerTickService). Started
  // here while the app is on screen, because Android 12+ refuses to start a
  // foreground service from the background; once running it carries on when
  // the app is hidden and stops itself at the block's end. `sent` is what the
  // service was last told: null when stopped, undefined before the first call
  // (a WebView reload may have left one running, so the first "off" is sent).
  let sent;
  const native = Capacitor.isNativePlatform();
  const syncService = () => {
    if (!native) return;
    const plan = backgroundTickPlan({
      native, enabled: true, background: tickInBackground(),
      snap: readTimerSnapshot(), now: Date.now(),
    });
    if (!plan) {
      if (sent !== null) { sent = null; void tickService({ on: false }); }
      return;
    }
    if (document.visibilityState !== 'visible') return;
    const whenQuiet = tickWhenQuiet();
    // A running service is told again only when the end moved (+5 min, a
    // re-anchor) by more than the rounding of `secs`, or the quiet rule changed.
    if (sent && sent.whenQuiet === whenQuiet && Math.abs(sent.endsAt - plan.endsAt) < 2500) return;
    sent = { endsAt: plan.endsAt, whenQuiet };
    void tickService({
      on: true, endsAt: plan.endsAt, whenQuiet,
      title: i18n.t('tickBg.notifTitle'), text: i18n.t('tickBg.notifText'),
    });
  };

  const update = () => {
    syncService();
    const running = !!readTimerSnapshot() && document.visibilityState === 'visible';
    if (running && tickId === null) {
      void ask().then(tick);
      tickId = setInterval(tick, 1000);
      pollId = setInterval(ask, QUIET_POLL_MS);
    } else if (!running && tickId !== null) {
      clearInterval(tickId); clearInterval(pollId);
      tickId = null; pollId = null;
      stopTicks(); sounding = false;
    }
  };

  update();
  const unsubscribe = subscribeTimer(update);
  document.addEventListener('visibilitychange', update);
  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', update);
    clearInterval(tickId); clearInterval(pollId);
    stopTicks();
    // A setting switched off (or the app tearing down) ends the background tick too.
    if (native && sent !== null) void tickService({ on: false });
  };
}
