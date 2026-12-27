// v1.24 polish kit — B1 page header, B3 list-detail, B6 empty state and B7
// section header (design pass 2, Shared Patterns). Same props as NCC and
// LimeLog: see v124-polish-kit-api.md in the Limecore notes.

import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from './icons.jsx';
import { Menu } from './Menu.jsx';
import '../../i18n/kitStrings.js';
import './kit.css';

/**
 * One bar per page: back (subpages only) · title · date · one primary action ·
 * ⋯ · `end` (the avatar). Back calls `back.onClick`, so a course page can use
 * the same step as Android Back (lib/backNav.js). On a crowded phone bar the
 * date hides first; the title wraps rather than truncating.
 */
export function PageHeader({ title, date, back, primary, more, end }) {
  const { t } = useTranslation();
  const moreRef = useRef(null);
  const [open, setOpen] = useState(false);
  return (
    <header className={'kit-hdr' + (primary && more?.length ? ' kit-hdr--crowded' : '')}>
      {back && (
        <button type="button" className="kit-ic-btn" onClick={back.onClick} aria-label={back.label || t('kit.back')} title={back.label || t('kit.back')}>
          <Icon name="back" className="kit-flip" />
        </button>
      )}
      <h1 className="kit-hdr-title">{title}</h1>
      {date && <span className="kit-hdr-date">{date}</span>}
      {primary && (
        <button type="button" className="kit-btn kit-btn--primary kit-hdr-primary" onClick={primary.onClick}>
          <Icon name="plus" size={16} />{primary.label}
        </button>
      )}
      {more?.length > 0 && (
        <>
          <button ref={moreRef} type="button" className="kit-ic-btn" aria-label={t('kit.more')} title={t('kit.more')}
            aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <Icon name="more" />
          </button>
          {open && <Menu anchorRef={moreRef} items={more} onClose={() => setOpen(false)} />}
        </>
      )}
      {end}
    </header>
  );
}

/**
 * B3 — a list beside its detail on tablet and desktop (list 340 or 380 wide,
 * detail capped at 720). On a phone it is one or the other: the detail when
 * there is one, else the list. `empty` fills the detail pane when nothing is
 * selected on the wider tiers.
 */
export function ListDetail({ list, detail, empty = null, listWidth = 340, tier }) {
  if (tier === 'phone') return <div className="kit-ld kit-ld--phone">{detail || list}</div>;
  return (
    <div className="kit-ld" style={{ '--kit-list-w': listWidth + 'px' }}>
      <div className="kit-ld-list">{list}</div>
      <div className="kit-ld-detail"><div className="kit-ld-detail-in">{detail || empty}</div></div>
    </div>
  );
}

/** B7 — label, a hairline that fills, and a quiet "+ Add". Collapsible when `onToggle` is given. */
export function SectionHeader({ label, addLabel, onAdd, extra, collapsed, onToggle, id }) {
  return (
    <div className="kit-sec">
      {onToggle && (
        <button type="button" className="kit-ic-btn kit-sec-toggle" aria-expanded={!collapsed} aria-controls={id} onClick={onToggle} aria-label={label}>
          <Icon name="chevDown" />
        </button>
      )}
      <h2 className="kit-sec-label" style={{ margin: 0 }}>{label}</h2>
      <span className="kit-sec-rule" aria-hidden="true" />
      {extra}
      {onAdd && (
        <button type="button" className="kit-sec-add" onClick={onAdd}>
          <Icon name="plus" size={16} />{addLabel}
        </button>
      )}
    </div>
  );
}

/** B6 — one sentence and one action; three skeleton rows while loading, never "No …". */
export function EmptyState({ icon, text, actionLabel, onAction, loading }) {
  const { t } = useTranslation();
  if (loading) {
    return <div className="kit-skel" role="status" aria-label={t('kit.loading')}><span /><span /><span /></div>;
  }
  return (
    <div className="kit-empty">
      {icon && <Icon name={icon} size={28} />}
      <p className="kit-empty-text">{text}</p>
      {onAction && <button type="button" className="kit-btn" onClick={onAction}>{actionLabel}</button>}
    </div>
  );
}
