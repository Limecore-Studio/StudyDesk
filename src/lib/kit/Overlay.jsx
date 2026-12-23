// v1.24 polish kit — B2 form containers.
//
// Sheet picks its container by tier unless told: a bottom sheet on the phone
// (top radius 20, handle, grows to 90 % then scrolls), a centred dialog on
// tablet and desktop (max 560 wide, 85 % tall), or a side sheet that takes
// the detail pane's place inside a list-detail page. Focus moves in, Tab stays
// inside, Esc and the scrim close, and focus returns to what opened it. The
// tab bar hides while any sheet is open.
//
// FormSheet adds the form behaviour: a sticky action bar (Cancel + one primary
// named by its verb; the top-bar Save is on hold), "Discard changes?" when
// closing with edits, submit that focuses the first invalid field instead of
// a disabled button, and Delete at the end of an edit form, confirmed first.

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Icon } from './icons.jsx';
import { useShellTier } from '../useShell.js';
import { useConfirm } from '../useConfirm.js';
import { resolveVariant } from './logic.js';
import { FOCUSABLE, trapTab } from '../focusTrap.js';
import { pushBackLayer } from '../backNav.js';
import '../../i18n/kitStrings.js';
import './kit.css';



let open = 0; // sheets open at once; the tab bar hides while any is
function markOverlay(delta) {
  open = Math.max(0, open + delta);
  if (open) document.body.dataset.kitOverlay = ''; else delete document.body.dataset.kitOverlay;
}


export function Sheet({ open: isOpen = true, title, onClose, actions, children, variant = 'auto', bodyRef, as = 'div', onSubmit }) {
  const { t } = useTranslation();
  const tier = useShellTier();
  const kind = resolveVariant(variant, tier);
  const ref = useRef(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  // StudyDesk#525: an old .modal form sits above sheets, so a sheet opened from
  // one (a picker on the phone) goes above it.
  const above = useMemo(() => Boolean(isOpen && typeof document !== 'undefined' && document.querySelector?.('.modal-overlay')), [isOpen]);
  useLayoutEffect(() => { closeRef.current = onClose; }, [onClose]);

  // Focus goes back to the opener a tick after closing, and a re-run of this
  // effect (React's development double-run, or a remount) cancels that. Done
  // at once, it blurred the first field on the way, which marked it as
  // visited and showed its error before anything was typed.
  const giveBack = useRef(null);
  useEffect(() => {
    if (!isOpen) return undefined;
    const pending = giveBack.current;
    clearTimeout(pending?.timer);
    const back = pending?.back || document.activeElement;
    markOverlay(1);
    const popLayer = pushBackLayer(() => closeRef.current?.());
    const el = ref.current;
    const first = el?.querySelector('.kit-sheet-body')?.querySelector(FOCUSABLE) || el?.querySelector('[aria-pressed=true]') || el?.querySelector(FOCUSABLE) || el;
    first?.focus({ preventScroll: true });
    return () => {
      popLayer();
      markOverlay(-1);
      giveBack.current = { back, timer: setTimeout(() => { giveBack.current = null; if (back?.isConnected) back.focus?.({ preventScroll: true }); }, 0) };
    };
  }, [isOpen]);

  const onKeyDown = useCallback((e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeRef.current?.(); return; }
    trapTab(e, ref.current);
  }, []);

  if (!isOpen) return null;
  const Tag = as;
  const scrim = 'kit-scrim' + (above ? ' kit-scrim--above' : '') + (kind === 'dialog' ? ' kit-scrim--center' : kind === 'side' ? ' kit-scrim--side' : '');
  if (kind === 'popover') { // the date popover: a focus-trapped layer over a clear scrim, no header
    return createPortal(
      <div className={'kit-scrim kit-scrim--clear' + (above ? ' kit-scrim--above' : '')} onPointerDown={(e) => { if (e.target === e.currentTarget) closeRef.current?.(); }}>
        <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={onKeyDown}>{children}</div>
      </div>,
      document.body,
    );
  }
  return createPortal(
    <div className={scrim} onPointerDown={(e) => { if (e.target === e.currentTarget) closeRef.current?.(); }}>
      <Tag ref={ref} className={'kit-sheet kit-sheet--' + kind} role="dialog" aria-modal="true" aria-labelledby={titleId}
        tabIndex={-1} onKeyDown={onKeyDown} onSubmit={onSubmit} noValidate={as === 'form' ? true : undefined}>
        {kind === 'sheet' && <div className="kit-sheet-handle" aria-hidden="true" />}
        <div className="kit-sheet-head">
          <h2 id={titleId} className="kit-sheet-title">{title}</h2>
          <button type="button" className="kit-ic-btn" onClick={() => closeRef.current?.()} aria-label={t('common.close')} title={t('common.close')}>
            <Icon name="close" />
          </button>
        </div>
        <div className="kit-sheet-body" ref={bodyRef}>{children}</div>
        {actions && <div className="kit-sheet-bar">{actions}</div>}
      </Tag>
    </div>,
    document.body,
  );
}

/**
 * onSubmit returns false (or a promise of false) when validation failed; the
 * first field with aria-invalid=true then gets focus and scrolls into view.
 * onDelete is called only after the confirm dialog says yes. With
 * `deleteConfirm={false}` it is called at once: the caller then asks its own
 * question, or offers an undo (StudyDesk#528).
 */
export function FormSheet({
  title, onClose, onSubmit, submitLabel, dirty, discardText,
  deleteLabel, onDelete, deleteConfirm, variant, children,
}) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const bodyRef = useRef(null);
  const [failed, setFailed] = useState(0);

  // After a failed submit, once React has rendered the errors: focus the first one.
  useEffect(() => {
    if (!failed) return;
    const bad = bodyRef.current?.querySelector('[aria-invalid="true"]');
    bad?.scrollIntoView?.({ block: 'center' });
    bad?.focus();
  }, [failed]);

  const requestClose = useCallback(async () => {
    if (dirty) {
      const ok = await confirm(discardText || t('kit.discardBody'), {
        title: t('kit.discardTitle'), confirmLabel: t('kit.discard'), cancelLabel: t('kit.keepEditing'),
      });
      if (!ok) return;
    }
    onClose();
  }, [dirty, confirm, discardText, onClose, t]);

  const submit = async (e) => {
    e.preventDefault();
    const ok = await onSubmit();
    if (ok === false) setFailed((n) => n + 1);
  };

  const remove = async () => {
    if (deleteConfirm === false) { onDelete(); return; }
    const c = deleteConfirm || {};
    if (await confirm(c.message || '', { title: c.title, confirmLabel: c.confirmLabel || deleteLabel })) onDelete();
  };

  return (
    <Sheet as="form" title={title} onClose={requestClose} onSubmit={submit} variant={variant} bodyRef={bodyRef}
      actions={(
        <>
          <button type="button" className="kit-btn kit-btn--text" onClick={requestClose}>{t('common.cancel')}</button>
          <button type="submit" className="kit-btn kit-btn--primary">{submitLabel}</button>
        </>
      )}>
      {children}
      {onDelete && (
        <button type="button" className="kit-btn kit-btn--quiet-danger kit-form-delete" onClick={remove}>
          <Icon name="trash" size={18} />{deleteLabel}
        </button>
      )}
    </Sheet>
  );
}
