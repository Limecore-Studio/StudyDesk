// StudyDesk#597: offer the Next Up home screen widget, once per device.
//
// Due from the second day of use, on Android, when no StudyDesk widget is
// placed and the launcher can add one from an app. Only the native side knows
// the last two, so they are looked up (lookForWidget) and remembered here.
// It also waits for the opt-in questions at the top of the page (ConsentPrompt).
import { Capacitor } from '@capacitor/core';
import { readConsent } from './consent.js';
import { isGuestMode } from './guestMode.js';
import { usedBefore } from './lastVisit.js';

const KEY = 'studydesk-widget-offered';
let possible = false;

const answered = () => {
  try { return localStorage.getItem(KEY) === '1'; } catch { return true; } // private mode: it could not be "once"
};

const consentAsked = () => {
  const { opens, update } = readConsent();
  return update === undefined || (opens === undefined && !isGuestMode());
};

export const widgetOfferDue = () => possible && !answered() && !consentAsked() && usedBefore();

/** Added or declined: not offered again on this device. */
export function endWidgetOffer() {
  try { localStorage.setItem(KEY, '1'); } catch { /* private mode: never offered */ }
}

/** Ask the native side again; `changed` runs when the answer is a new one. */
export async function lookForWidget(changed) {
  if (Capacitor.getPlatform() !== 'android' || answered()) return;
  let now = false;
  try {
    const { widgetCanBeAdded } = await import('./widgetBridge.js');
    now = await widgetCanBeAdded();
  } catch { /* the chunk did not load: not offered now */ }
  if (now === possible) return;
  possible = now;
  changed?.();
}
