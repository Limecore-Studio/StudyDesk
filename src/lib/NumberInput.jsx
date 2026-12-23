// StudyDesk#515 — the app's number field: a drop-in for `<input>`, so callers
// keep `e.target.value`, which is the text as typed (read it with
// lib/numberText.js). No letters or "1e5"; a minus only where `min` allows one.
import { cleanNumberText, stepText } from './numberText.js';

export default function NumberInput({ value, onChange, onKeyDown, min, max, step, inputMode = 'decimal', ...rest }) {
  const text = String(value ?? '');
  const signed = min === undefined || Number(min) < 0 || text.startsWith('-');
  const change = (e) => {
    const el = e.target;
    const next = cleanNumberText(el.value, signed);
    if (next === null) {
      // Refused: put the text and the caret back.
      const at = Math.max(0, (el.selectionStart ?? text.length) - (el.value.length - text.length));
      el.value = text;
      el.setSelectionRange?.(at, at);
      return;
    }
    if (next !== el.value) el.value = next;
    onChange(e);
  };
  const keyDown = (e) => {
    onKeyDown?.(e);
    const dir = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (!dir || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || rest.disabled || rest.readOnly) return;
    e.preventDefault();
    const next = stepText(text, dir, { min, max, step });
    if (next === text) return;
    e.target.value = next;
    onChange(e);
  };
  return (
    <input {...rest} type="text" inputMode={inputMode} autoComplete="off" data-num=""
      value={text} onChange={change} onKeyDown={keyDown} />
  );
}
