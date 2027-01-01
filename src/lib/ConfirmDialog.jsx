// In-app replacement for window.confirm().
//
// Ported from nexus-command-center (NC-6) and LimeLog (LL-7), where the
// reasoning was worked out: on Android WebView the native dialog is the OS
// dialog, so its buttons come out in the *OS* language rather than the app's — a
// student running StudyDesk in Hindi got a translated message with English
// "OK / Cancel". It also renders LTR under dir="rtl", shows the package name as
// its title, and blocks the JS thread.
//
// Two of the three call sites this replaces are the account-deletion
// confirmations. An irreversible erasure spanning all three apps should not be
// gated behind a dialog titled com.StudyDesk.app.
//
// The API is deliberately promise-based and shaped like the thing it replaces,
// so a call site changes from
//     if (!confirm(msg)) return;
// to
//     if (!(await confirm(msg))) return;
// and nothing else about the surrounding logic moves. StudyDesk's callers all
// pass a plain string, so unlike the TypeScript ports this takes one rather
// than an options object.
//
// v1.24 polish (design pass 2, B4): its CSS is in styles/forms.css, out of the
// startup JS. Focus starts on Cancel, Esc cancels, focus returns to whatever
// opened the dialog, and the buttons stack when they don't fit side by side.
//
// The context and hook live in ./useConfirm.js so this module exports only a
// component — see the note there.

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmContext } from './useConfirm.js';
import { trapStep } from './trapStep.js';
import { pushBackLayer } from './backNav.js';


export function ConfirmProvider({ children }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState(null);
  const resolver = useRef(null);

  const titleId = useId();
  const msgId = useId();
  const opener = useRef(null);
  const cardRef = useRef(null);
  const confirm = useCallback((message, opts = {}) => {
    opener.current = document.activeElement;
    setPending({ message, ...opts });
    return new Promise((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const settle = useCallback((value) => {
    if (resolver.current) resolver.current(value);
    resolver.current = null;
    setPending(null);
    const back = opener.current;
    opener.current = null;
    if (back?.isConnected) setTimeout(() => back.focus?.({ preventScroll: true }), 0);
  }, []);

  useEffect(() => {
    if (!pending) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); settle(null); return; }
      // B4: Tab and Shift+Tab stay inside the dialog, also over a sheet.
      if (e.key === 'Tab') {
        e.stopPropagation();
        const b = [...(cardRef.current?.querySelectorAll('button') || [])];
        const n = trapStep(b.length, b.indexOf(document.activeElement), e.shiftKey);
        if (n !== null) { e.preventDefault(); b[n].focus(); }
      }
    };
    window.addEventListener('keydown', onKey, true);
    const popLayer = pushBackLayer(() => settle(null)); // Android Back cancels, as Esc does
    return () => { window.removeEventListener('keydown', onKey, true); popLayer(); };
  }, [pending, settle]);

  const value = useMemo(() => confirm, [confirm]);

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      {pending && (
        /* Dismissing by backdrop is a cancel, matching the native dialog.
           Backdrop, Esc and Back give null, the Cancel button false: where that
           button is an answer of its own ("Keep"), closing is not that answer. */
        <div className="cfd-backdrop" onClick={() => settle(null)}>
          <div ref={cardRef} className="cfd-card" role="alertdialog" aria-modal="true"
            aria-labelledby={pending.title ? titleId : undefined} aria-label={pending.title ? undefined : pending.message}
            aria-describedby={pending.title && pending.message ? msgId : undefined}
            onClick={(e) => e.stopPropagation()}>
            {pending.title && <h2 className="cfd-title" id={titleId}>{pending.title}</h2>}
            {pending.message && <p className="cfd-msg" id={msgId}>{pending.message}</p>}
            <div className="cfd-actions">
              {/* `alert: true` (limecore#136): a notice with OK only. */}
              {!pending.alert && (
                <button className="cfd-btn" onClick={() => settle(false)} autoFocus>
                  {pending.cancelLabel ?? t('common.cancel')}
                </button>
              )}
              <button className={pending.alert || pending.danger === false ? 'cfd-btn' : 'cfd-btn cfd-btn--go'} onClick={() => settle(true)} autoFocus={pending.alert}>
                {pending.confirmLabel ?? t('common.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
