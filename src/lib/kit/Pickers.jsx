// v1.24 polish kit — B2 picker, date and time fields. These replace the
// native <select>s (design pass 2 counted about 70 across the app).
//
// PickerField looks like a text field with a chevron and an optional leading
// mark (a course dot). Phone: a sheet listing the options as radios. Tablet
// and desktop: a menu anchored under the field, the field's width (min 240).
// Above ten options both get a search field that takes focus first.
//
// DateField shows the date the locale's way (weekday, day, month; the year
// only when it isn't this year), with a calendar icon and no chevron.
// Phone: a date sheet with quick chips, a month grid and Cancel / Set date.
// Wider tiers: a popover calendar that picks on click.

import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Field } from './Fields.jsx';
import { Icon } from './icons.jsx';
import { Menu } from './Menu.jsx';
import { Sheet } from './Overlay.jsx';
import { fieldDate, filterOptions, needsSearch, quickDates } from './logic.js';
import { useShellTier } from '../useShell.js';
import { formatLocale, parseLocalDate, toLocalISO } from '../dates.js';
import { monthGrid, weekStartFor, withinBounds } from '../pickerFallback.js';
import '../../i18n/kitStrings.js';
import './kit.css';

/** options: { value, label, mark? }[] (mark: a colour for the leading dot). */
export function PickerField({ label, value, options, onChange, placeholder, helper, error, onBlur, hideLabel }) {
  const { t } = useTranslation();
  const tier = useShellTier();
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const current = options.find((o) => o.value === value);
  const search = needsSearch(options);
  const searchLabel = t('kit.search', { count: options.length });
  const dot = (c) => (c ? <span className="kit-dot" style={{ background: c }} aria-hidden="true" /> : null);
  const close = () => { setOpen(false); setQuery(''); onBlur?.(); };
  const choose = (v) => { onChange(v); close(); };
  const shown = filterOptions(options, query);

  return (
    <Field label={label} helper={helper} error={error} hideLabel={hideLabel}>
      {(a) => (
        <>
          <button ref={ref} type="button" className="kit-box" {...a} aria-haspopup={tier === 'phone' ? 'dialog' : 'listbox'}
            aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {dot(current?.mark)}
            <span className={'kit-box-value' + (current ? '' : ' kit-box-value--empty')}>{current ? current.label : placeholder || t('kit.choose')}</span>
            <Icon name="chevDown" />
          </button>
          {open && tier !== 'phone' && (
            <Menu anchorRef={ref} role="listbox" label={label} width={240}
              search={search} searchLabel={searchLabel} onClose={close}
              items={options.map((o) => ({ key: o.value, label: o.label, mark: dot(o.mark), selected: o.value === value, onSelect: () => onChange(o.value) }))} />
          )}
          {open && tier === 'phone' && (
            <Sheet title={label} onClose={close}>
              {search && (
                <label className="kit-menu-search" style={{ margin: 0 }}>
                  <Icon name="search" size={18} />
                  <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={searchLabel} aria-label={searchLabel} />
                </label>
              )}
              <div role="listbox" aria-label={label} style={{ margin: '0 -20px' }}>
                {shown.map((o) => (
                  <button key={o.value} type="button" role="option" aria-selected={o.value === value} className="kit-menu-item"
                    ref={o.value === value ? (n) => n?.scrollIntoView?.({ block: 'center' }) : undefined}
                    style={{ minHeight: 52, padding: '0 24px' }} onClick={() => choose(o.value)}>
                    {dot(o.mark)}<span style={{ flex: 1 }}>{o.label}</span>{o.value === value && <Icon name="check" size={18} />}
                  </button>
                ))}
                {!shown.length && <div className="kit-menu-none">{t('kit.noMatches')}</div>}
              </div>
            </Sheet>
          )}
        </>
      )}
    </Field>
  );
}

/** The month grid with quick chips. `onPick` gets a YYYY-MM-DD string. */
export function Calendar({ value, onPick, min, max, quick = true }) {
  const { t } = useTranslation();
  const locale = formatLocale();
  const today = toLocalISO(new Date());
  const anchor = parseLocalDate(value || today);
  const [view, setView] = useState({ y: anchor.getFullYear(), m: anchor.getMonth() });
  const ws = weekStartFor(locale);
  const cells = monthGrid(view.y, view.m, ws);
  const dows = cells.slice(0, 7).map((c) => ({
    short: parseLocalDate(c.iso).toLocaleDateString(locale, { weekday: 'narrow' }),
    long: parseLocalDate(c.iso).toLocaleDateString(locale, { weekday: 'long' }),
  }));
  const title = new Date(view.y, view.m, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const shift = (d) => setView(({ y, m }) => { const n = new Date(y, m + d, 1); return { y: n.getFullYear(), m: n.getMonth() }; });
  const pick = (iso) => { const p = parseLocalDate(iso); setView({ y: p.getFullYear(), m: p.getMonth() }); onPick(iso); };
  return (
    <div className="kit-cal">
      {quick && (
        <div className="kit-cal-quick">
          {quickDates(today).map((q) => (
            <button key={q.id} type="button" className="kit-chip" aria-checked={value === q.value} role="radio"
              disabled={!withinBounds(q.value, min, max)} onClick={() => pick(q.value)}>{t('kit.' + q.id)}</button>
          ))}
        </div>
      )}
      <div className="kit-cal-head">
        <button type="button" className="kit-ic-btn" onClick={() => shift(-1)} aria-label={t('kit.prevMonth')}><Icon name="chevLeft" className="kit-flip" /></button>
        <span className="kit-cal-month" aria-live="polite">{title}</span>
        <button type="button" className="kit-ic-btn" onClick={() => shift(1)} aria-label={t('kit.nextMonth')}><Icon name="chevRight" className="kit-flip" /></button>
      </div>
      <div className="kit-cal-grid" role="grid" aria-label={title}>
        {dows.map((d, i) => <abbr key={i} className="kit-cal-dow" title={d.long} style={{ textDecoration: 'none' }}>{d.short}</abbr>)}
        {cells.map((c) => (
          <button key={c.iso} type="button" aria-pressed={c.iso === value} disabled={!withinBounds(c.iso, min, max)}
            className={'kit-cal-day' + (c.inMonth ? '' : ' kit-cal-day--out') + (c.iso === today ? ' kit-cal-day--today' : '')}
            aria-label={parseLocalDate(c.iso).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            onClick={() => pick(c.iso)}>{c.day}</button>
        ))}
      </div>
    </div>
  );
}

function Popover({ anchorRef, onClose, label, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => { // placed straight on the node: under the field, kept on screen
    const r = anchorRef.current?.getBoundingClientRect();
    const el = ref.current;
    if (!r || !el) return;
    const rtl = document.documentElement.dir === 'rtl';
    el.style.top = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - el.offsetHeight - 8)) + 'px';
    el.style.left = Math.max(8, Math.min(rtl ? r.right - el.offsetWidth : r.left, window.innerWidth - el.offsetWidth - 8)) + 'px';
    el.style.visibility = 'visible';
  }, [anchorRef]);
  return (
    <Sheet variant="popover" title={label} onClose={onClose}>
      <div ref={ref} className="kit-pop" style={{ visibility: 'hidden' }}>{children}</div>
    </Sheet>
  );
}

/**
 * The open date picker: a sheet with Set date on a phone, else a popover under
 * `anchorRef` that picks on click. `required`: Set date waits for a day.
 */
export function DatePopup({ label, value, onChange, onClose, anchorRef, quick = true, min, max, required }) {
  const { t } = useTranslation();
  const tier = useShellTier();
  const [draft, setDraft] = useState(value);
  if (tier !== 'phone') return (
    <Popover anchorRef={anchorRef} onClose={onClose} label={label}>
      <Calendar value={value} onPick={(iso) => { onChange(iso); onClose(); }} min={min} max={max} quick={quick} />
    </Popover>
  );
  return (
    <Sheet title={label} onClose={onClose} actions={(
      <>
        <button type="button" className="kit-btn kit-btn--text" onClick={onClose}>{t('common.cancel')}</button>
        <button type="button" className="kit-btn kit-btn--primary" onClick={() => { if (required && !draft) return; onChange(draft); onClose(); }}>{t('kit.setDate')}</button>
      </>
    )}>
      <Calendar value={draft} onPick={setDraft} min={min} max={max} quick={quick} />
    </Sheet>
  );
}

/** value: YYYY-MM-DD. `quick` adds Today / Tomorrow / Next week. */
export function DateField({ label, value, onChange, quick = true, min, max, helper, error, onBlur }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const locale = formatLocale();
  const close = () => { setOpen(false); onBlur?.(); };
  return (
    <Field label={label} helper={helper} error={error}>
      {(a) => (
        <>
          <button ref={ref} type="button" className="kit-box" {...a} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
            <Icon name="calendar" />
            <span className={'kit-box-value' + (value ? '' : ' kit-box-value--empty')}>{value ? fieldDate(value, locale) : t('kit.chooseDate')}</span>
          </button>
          {open && <DatePopup label={label} value={value} onChange={onChange} onClose={close} anchorRef={ref} quick={quick} min={min} max={max} />}
        </>
      )}
    </Field>
  );
}

/** value: HH:MM. The native time input, dressed as a field: the platform picker is the right one here. */
export function TimeField({ label, value, onChange, helper, error, onBlur, step }) {
  return (
    <Field label={label} helper={helper} error={error}>
      <input className="kit-input" type="time" value={value || ''} step={step} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} />
    </Field>
  );
}
