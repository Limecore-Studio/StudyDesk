// v1.24 polish kit — the kit's hooks and handlers, in their own module so the
// component files export components only (React fast refresh).

import { useCallback, useMemo, useRef, useState } from 'react';
import { firstError, isDirty } from './logic.js';

/** onKeyDown for a focusable row: Enter or Space edits, Delete or Backspace deletes (after confirm). */
export function rowKeyHandler({ onEdit, onDelete }) {
  return (e) => {
    if (e.target !== e.currentTarget) return;
    if ((e.key === 'Enter' || e.key === ' ') && onEdit) { e.preventDefault(); onEdit(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && onDelete) { e.preventDefault(); onDelete(); }
  };
}

/**
 * Swipe-to-delete on the phone: dragging the row toward the start (left in
 * LTR, right in RTL) past half the panel reveals a 96 px Delete; tapping it
 * calls onDelete, which confirms. Vertical scrolling is left alone.
 */
export function useSwipeDelete(enabled = true) {
  const [open, setOpen] = useState(false);
  const [dx, setDx] = useState(0);
  const start = useRef(null);
  const sign = () => (document.documentElement.dir === 'rtl' ? 1 : -1);
  const handlers = enabled ? {
    onPointerDown: (e) => { if (e.pointerType !== 'mouse') start.current = { x: e.clientX, y: e.clientY, dx: open ? 96 : 0 }; },
    onPointerMove: (e) => {
      const s = start.current;
      if (!s) return;
      const moved = (e.clientX - s.x) * sign();
      if (Math.abs(e.clientY - s.y) > Math.abs(e.clientX - s.x) && !dx) { start.current = null; return; }
      setDx(Math.max(0, Math.min(96, s.dx + moved)));
    },
    onPointerUp: () => { if (start.current) { setOpen(dx > 48); setDx(0); } start.current = null; },
    onPointerCancel: () => { start.current = null; setDx(0); },
  } : {};
  const offset = dx || (open ? 96 : 0);
  return {
    open,
    close: () => setOpen(false),
    handlers,
    style: { transform: offset ? `translateX(${offset * sign()}px)` : undefined },
  };
}

/**
 * Form state with B2 validation: an error shows once its field was left
 * (blur) or after a submit; `submit()` returns false when anything is invalid
 * (FormSheet then focuses the first invalid field). `validate(values)` returns
 * { field: message }.
 */
export function useKitForm(initial, validate = () => ({})) {
  const [start] = useState(initial);
  const [values, setValues] = useState(initial);
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const errors = useMemo(() => validate(values) || {}, [validate, values]);
  const shown = useMemo(() => {
    const out = {};
    for (const k of Object.keys(errors)) if (errors[k] && (submitted || touched[k])) out[k] = errors[k];
    return out;
  }, [errors, touched, submitted]);
  const set = useCallback((name, v) => setValues((s) => ({ ...s, [name]: v })), []);
  const blur = useCallback((name) => setTouched((s) => (s[name] ? s : { ...s, [name]: true })), []);
  const submit = useCallback((order) => { setSubmitted(true); return firstError(errors, order) === null; }, [errors]);
  return { values, set, blur, errors: shown, submit, dirty: isDirty(start, values) };
}
