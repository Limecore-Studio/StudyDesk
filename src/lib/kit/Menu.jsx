// v1.24 polish kit — the anchored menu and B5 row actions.
//
// Menu: opens under its anchor (above it when there is no room), at least as
// wide as the anchor. ↑/↓/Home/End move, Enter picks, Esc or a click outside
// closes, and focus goes back to the anchor. With `search` it heads the list
// with a filter field (PickerField uses this above ten options).
//
// Rows: tapping the row edits it; delete is the ⋯ menu, a swipe on the phone,
// or the Delete key on a focused row on desktop. Every delete goes through the
// app's confirm dialog (B4) — that is the caller's onDelete.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Icon } from './icons.jsx';
import { filterOptions, moveIndex, pickItem } from './logic.js';
import { pushBackLayer } from '../backNav.js';
import { rowKeyHandler, useSwipeDelete } from './hooks.js';
import { compositionTracking, isComposing } from '../imeSubmit.js';
import '../../i18n/kitStrings.js';
import './kit.css';

function place(anchor, width, height) {
  const r = anchor.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const w = Math.min(Math.max(width || 0, r.width, 200), vw - 16);
  const rtl = document.documentElement.dir === 'rtl';
  let left = rtl ? r.right - w : r.left;
  left = Math.min(Math.max(8, left), vw - w - 8);
  const below = vh - r.bottom - 8, above = r.top - 8;
  const up = height > below && above > below;
  return up ? { left, width: w, bottom: vh - r.top + 4, maxHeight: Math.min(360, above) }
    : { left, width: w, top: r.bottom + 4, maxHeight: Math.min(360, below) };
}

/**
 * items: { label, onSelect, danger?, disabled?, mark?, selected? }[].
 * `role` is 'menu' (actions) or 'listbox' (a picker's options).
 */
export function Menu({ anchorRef, items, onClose, width, search, searchLabel, role = 'menu', label }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const inputRef = useRef(null);
  const [query, setQuery] = useState('');
  const shown = useMemo(() => (search ? filterOptions(items, query) : items), [items, query, search]);
  const [active, setActive] = useState(() => Math.max(-1, items.findIndex((i) => i.selected)));
  const [pos, setPos] = useState(null);

  const close = useCallback((refocus = true) => {
    onClose();
    if (refocus) anchorRef.current?.focus();
  }, [onClose, anchorRef]);

  useLayoutEffect(() => {
    const a = anchorRef.current;
    if (!a) return undefined;
    const update = () => setPos(place(a, width, ref.current?.scrollHeight || 240));
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => { window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
  }, [anchorRef, width, shown.length]);

  // Focus once placed: an element is not focusable while visibility is hidden.
  const placed = Boolean(pos);
  useEffect(() => {
    if (placed) (search ? inputRef.current : ref.current)?.focus({ preventScroll: true });
  }, [placed, search]);

  // Android Back closes the menu, as Esc does.
  useEffect(() => pushBackLayer(() => close()), [close]);

  useEffect(() => {
    const away = (e) => {
      if (!ref.current?.contains(e.target) && !anchorRef.current?.contains(e.target)) close(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [anchorRef, close]);

  useEffect(() => { // keep the active option in view, opening scrolled to the selected one
    ref.current?.querySelector('[data-active=true]')?.scrollIntoView?.({ block: 'nearest' });
  }, [active, pos]);

  const pick = (item) => pickItem(item, close);
  const onKey = (e) => {
    // The search field may be mid-composition (Chinese, Hindi…): its Enter and arrows belong to the IME.
    if (isComposing(e, e.currentTarget)) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === 'Tab') { close(false); return; }
    if (e.key === 'Enter') { e.preventDefault(); pick(shown[active]); return; }
    const next = moveIndex(shown, active, e.key);
    if (next !== active) { e.preventDefault(); setActive(next); }
  };

  const itemRole = role === 'listbox' ? 'option' : 'menuitem';
  return createPortal(
    <div ref={ref} className="kit-menu" role={role} aria-label={label} tabIndex={-1} onKeyDown={onKey} {...compositionTracking()}
      style={pos ? { ...pos, visibility: 'visible' } : { visibility: 'hidden', top: 0, left: 0 }}>
      {search && (
        <label className="kit-menu-search">
          <Icon name="search" size={18} />
          <input ref={inputRef} type="text" value={query} placeholder={searchLabel} aria-label={searchLabel}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }} />
        </label>
      )}
      {shown.map((item, i) => (
        <button key={item.key ?? item.label} type="button" role={itemRole} tabIndex={-1}
          className={'kit-menu-item' + (item.danger ? ' kit-menu-item--danger' : '')}
          aria-selected={role === 'listbox' ? !!item.selected : undefined}
          data-active={i === active} disabled={item.disabled}
          onMouseEnter={() => setActive(i)} onClick={() => pick(item)}>
          {item.mark}
          <span style={{ flex: 1 }}>{item.label}</span>
          {item.selected && <Icon name="check" size={18} />}
        </button>
      ))}
      {!shown.length && <div className="kit-menu-none">{t('kit.noMatches')}</div>}
    </div>,
    document.body,
  );
}

/** The ⋯ on a row: `items`, Edit and Delete (always visible on a phone, on hover/focus on desktop). */
export function RowActions({ label, items: extra = [], onEdit, onDelete, editLabel, deleteLabel }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const items = [
    ...extra,
    ...(onEdit ? [{ label: editLabel || t('common.edit'), onSelect: onEdit }] : []),
    // StudyDesk#528: delete is last, in the danger colour, with the bin.
    ...(onDelete ? [{ label: deleteLabel || t('common.delete'), onSelect: onDelete, danger: true, mark: <Icon name="trash" size={18} /> }] : []),
  ];
  return (
    <>
      <button ref={ref} type="button" className="kit-ic-btn kit-row-more" aria-haspopup="menu" aria-expanded={open}
        aria-label={t('kit.actionsFor', { name: label })} title={t('kit.more')}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>
        <Icon name="more" />
      </button>
      {open && <Menu anchorRef={ref} items={items} onClose={() => setOpen(false)} />}
    </>
  );
}



/**
 * A list row with all of B5 wired: the row body is one button that opens the
 * edit form; the ⋯ sits beside it (not inside, so there are no nested
 * controls); swipe reveals Delete on the phone; Delete on a focused row asks.
 */
export function ListRow({ label, onEdit, onDelete, editLabel, deleteLabel, children, className = '' }) {
  const { t } = useTranslation();
  const swipe = useSwipeDelete(Boolean(onDelete));
  return (
    <div className={'kit-row kit-swipe ' + className}>
      {onDelete && swipe.open && (
        <button type="button" className="kit-swipe-panel" onClick={() => { swipe.close(); onDelete(); }}>
          {deleteLabel || t('common.delete')}
        </button>
      )}
      <div className="kit-swipe-body kit-row-in" style={swipe.style} {...swipe.handlers}>
        <button type="button" className="kit-row-main" onClick={onEdit} onKeyDown={rowKeyHandler({ onDelete })}>
          {children}
        </button>
        {onDelete && <RowActions label={label} onEdit={onEdit} onDelete={onDelete} editLabel={editLabel} deleteLabel={deleteLabel} />}
      </div>
    </div>
  );
}
