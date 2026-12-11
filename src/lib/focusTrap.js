// v1.24 polish (B4) — Tab and Shift+Tab wrap inside a modal layer: the
// confirm dialog and the kit's sheets. Kept tiny and DOM-light because the
// confirm dialog is part of startup.

export const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Where Tab should go instead of the browser's default, or null to let the
 * browser move focus. `index` is the focused element's position among the
 * `count` focusables (-1 when focus is outside the layer).
 */
export function trapStep(count, index, shift) {
  if (count <= 0) return null;
  if (index < 0) return shift ? count - 1 : 0; // focus escaped: pull it back in
  if (shift && index === 0) return count - 1;
  if (!shift && index === count - 1) return 0;
  return null;
}

/** Keydown handler body: wraps Tab inside `container`. */
export function trapTab(e, container) {
  if (e.key !== 'Tab' || !container) return;
  const f = [...container.querySelectorAll(FOCUSABLE)].filter((n) => n.offsetParent !== null);
  const next = trapStep(f.length, f.indexOf(document.activeElement), e.shiftKey);
  if (next === null) return;
  e.preventDefault();
  f[next].focus();
}
