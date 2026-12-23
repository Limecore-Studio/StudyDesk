// StudyDesk#528 (handoff 1.2) — after a delete, focus goes to the next row (or
// the one before), or to the section's Add button when the list is empty. Call
// while the doomed row is still on the page, with focus inside it.

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const first = (el) => (el.matches(FOCUSABLE) ? el : el.querySelector(FOCUSABLE));

export function keepFocusNear() {
  const el = typeof document === 'undefined' ? null : document.activeElement;
  if (!el || el === document.body) return;
  const dialog = el.closest?.('[role="dialog"], [role="alertdialog"]');
  const chain = [];
  for (let node = el; node && node !== document.body; node = node.parentElement) {
    chain.push({ node, parent: node.parentElement, near: [node.nextElementSibling, node.previousElementSibling] });
  }
  requestAnimationFrame(() => {
    // Still there, or focus has been put somewhere since: leave it.
    if (el.isConnected || (document.activeElement && document.activeElement !== document.body)) return;
    // The sheet itself closed: focus goes back to whatever opened it.
    if (dialog && !dialog.isConnected) return;
    // The outermost removed element is not always the row, so try each level.
    for (const { node, near } of chain) {
      if (node.isConnected) break;
      for (const sibling of near) {
        const target = sibling?.isConnected ? first(sibling) : null;
        if (target) { target.focus(); return; }
      }
    }
    for (const { parent } of chain) {
      if (!parent?.isConnected || parent === document.body) continue;
      const target = parent.querySelector('.kit-sec-add') || first(parent);
      if (target) { target.focus(); return; }
    }
  });
}
