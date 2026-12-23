// v1.24 polish (B4) — Tab and Shift+Tab wrap inside the kit's sheets. The
// pure step is lib/trapStep.js, which the confirm dialog (startup) uses alone.
import { trapStep } from './trapStep.js';

export const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Keydown handler body: wraps Tab inside `container`. */
export function trapTab(e, container) {
  if (e.key !== 'Tab' || !container) return;
  const f = [...container.querySelectorAll(FOCUSABLE)].filter((n) => n.offsetParent !== null);
  // StudyDesk#528: a delete made in a sheet leaves its undo bar outside it, so
  // the bar is one more stop in the sheet's Tab circle.
  const undo = document.querySelector?.('.undo-bar button');
  if (undo && f.length) {
    const onBar = document.activeElement === undo;
    if (onBar || f.indexOf(document.activeElement) === (e.shiftKey ? 0 : f.length - 1)) {
      e.preventDefault();
      (onBar ? f[e.shiftKey ? f.length - 1 : 0] : undo).focus();
      return;
    }
  }
  const next = trapStep(f.length, f.indexOf(document.activeElement), e.shiftKey);
  if (next === null) return;
  e.preventDefault();
  f[next].focus();
}
