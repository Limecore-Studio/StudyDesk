// StudyDesk#528 (handoff 1.2, 1.3) — the undo bar. Its window waits while it is
// hovered with a mouse or holds focus; `onHold(true | false)` stops and starts
// the caller's timer.
import { useRef } from 'react';

export default function UndoBar({ onHold, className = '', children }) {
  const by = useRef({ hover: false, focus: false });
  const set = (key, on) => {
    by.current[key] = on;
    onHold(by.current.hover || by.current.focus);
  };
  return (
    <div className={'undo-bar' + className} role="status" aria-live="polite"
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') set('hover', true); }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') set('hover', false); }}
      onFocus={() => set('focus', true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) set('focus', false); }}>
      {children}
    </div>
  );
}

/** The bar's line. Only `name`, a part of `title`, is cut when it is too long. */
export function UndoText({ title, name }) {
  const at = name ? title.indexOf(name) : -1;
  if (at < 0) return <span className="undo-bar-text">{title}</span>;
  return (
    <span className="undo-bar-text undo-bar-text--named">
      <span>{title.slice(0, at)}</span><bdi>{name}</bdi><span>{title.slice(at + name.length)}</span>
    </span>
  );
}
