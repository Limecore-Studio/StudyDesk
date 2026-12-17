// v1.24 polish (B4) — the pure half of the focus trap, small enough for
// startup (the confirm dialog). The DOM half for sheets is lib/focusTrap.js.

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
