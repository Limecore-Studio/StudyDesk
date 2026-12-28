// v1.24 polish kit — B2 fields and choice controls.
//
// Field owns the label (always visible, above the box), helper text and the
// error; it hands the control its id, aria-describedby and aria-invalid, so
// screen readers hear all three and FormSheet can find the first invalid
// field on submit. Placeholders are examples only, never the label.

import { cloneElement, isValidElement, useCallback, useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from './icons.jsx';
import { stepValue } from './logic.js';
import '../../i18n/kitStrings.js';
import './kit.css';

/** children: an element (gets the a11y props) or a function of them. */
export function Field({ label, helper, error, children, labelAs, hideLabel }) {
  const id = useId();
  const helpId = id + '-h', errId = id + '-e';
  const describedBy = [error ? errId : null, helper ? helpId : null].filter(Boolean).join(' ') || undefined;
  const a11y = { id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined };
  const control = typeof children === 'function' ? children(a11y) : isValidElement(children) ? cloneElement(children, a11y) : children;
  const Label = labelAs || 'label';
  return (
    <div className="kit-field">
      <Label className={'kit-label' + (hideLabel ? ' kit-sr' : '')} {...(Label === 'label' ? { htmlFor: id } : { id: id + '-l' })}>{label}</Label>
      {control}
      {error && <p className="kit-error" id={errId}><Icon name="alert" size={16} />{error}</p>}
      {helper && <p className="kit-helper" id={helpId}>{helper}</p>}
    </div>
  );
}

/** `as`: a drop-in for `<input>`, such as lib/NumberInput.jsx. */
export function TextField({ label, helper, error, value, onChange, onBlur, multiline, as, ...rest }) {
  const Tag = as || (multiline ? 'textarea' : 'input');
  return (
    <Field label={label} helper={helper} error={error}>
      <Tag className="kit-input" type={multiline ? undefined : rest.type || 'text'} value={value ?? ''}
        onChange={(e) => onChange(e.target.value)} onBlur={onBlur} {...rest} />
    </Field>
  );
}

export function Switch({ label, helper, checked, onChange }) {
  const id = useId();
  return (
    <label className="kit-switch" htmlFor={id}>
      <span className="kit-switch-text">
        <span>{label}</span>
        {helper && <span className="kit-helper" style={{ display: 'block' }}>{helper}</span>}
      </span>
      <input id={id} type="checkbox" role="switch" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="kit-switch-track" aria-hidden="true" />
    </label>
  );
}

/** Small integers with a known range; a bound reached disables that button and says why. Holding repeats. */
export function Stepper({ label, value, onChange, min = 0, max = 99, step = 1, helper, format = String }) {
  const { t } = useTranslation();
  const timer = useRef(null);
  const latest = useRef(value);
  useEffect(() => { latest.current = value; }, [value]);
  const bump = useCallback((d) => {
    const next = stepValue(latest.current, d, min, max).value;
    latest.current = next;
    onChange(next);
  }, [min, max, onChange]);
  const hold = (d) => {
    bump(d);
    clearInterval(timer.current);
    timer.current = setTimeout(() => { timer.current = setInterval(() => bump(d), 90); }, 400);
  };
  const stop = () => { clearTimeout(timer.current); clearInterval(timer.current); };
  const { atMin, atMax } = stepValue(value, 0, min, max);
  const why = atMin ? t('kit.minReached', { n: format(min) }) : atMax ? t('kit.maxReached', { n: format(max) }) : null;
  return (
    <Field label={label} helper={why || helper} labelAs="span">
      {(a) => (
        <div className="kit-step" role="group" aria-labelledby={a.id + '-l'} aria-describedby={a['aria-describedby']}>
          <button type="button" className="kit-ic-btn" aria-label={t('kit.decrease')} disabled={atMin}
            onPointerDown={() => hold(-step)} onPointerUp={stop} onPointerLeave={stop} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), bump(-step))}>
            <Icon name="minus" />
          </button>
          <output className="kit-step-val" aria-live="polite">{format(value)}</output>
          <button type="button" className="kit-ic-btn" aria-label={t('kit.increase')} disabled={atMax}
            onPointerDown={() => hold(step)} onPointerUp={stop} onPointerLeave={stop} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), bump(step))}>
            <Icon name="plus" />
          </button>
        </div>
      )}
    </Field>
  );
}

/** 2–6 options. Single: pill with a check; multi: square chips (value is an array). Wraps, never scrolls.
 *  `plain` leaves out the check mark; `after` is a control on the same line that is not one of the options. */
export function ChipGroup({ label, options, value, onChange, multi, error, helper, plain, after }) {
  const on = (v) => (multi ? (value || []).includes(v) : value === v);
  const toggle = (v) => {
    if (!multi) return onChange(v);
    const set = new Set(value || []);
    if (set.has(v)) set.delete(v); else set.add(v);
    return onChange(options.map((o) => o.value).filter((x) => set.has(x)));
  };
  const onKey = (e, i) => { // arrow keys move along a single-choice group, as radios do
    if (multi || !['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const rtl = document.documentElement.dir === 'rtl';
    const fwd = e.key === 'ArrowDown' || e.key === (rtl ? 'ArrowLeft' : 'ArrowRight');
    const n = (i + (fwd ? 1 : -1) + options.length) % options.length;
    onChange(options[n].value);
    e.currentTarget.parentElement.children[n]?.focus();
  };
  return (
    <Field label={label} helper={helper} error={error} labelAs="span">
      {(a) => {
        const group = (
        <div className={after ? 'kit-chips-in' : 'kit-chips' + (multi ? ' kit-chips--multi' : '')} role={multi ? 'group' : 'radiogroup'}
          aria-labelledby={a.id + '-l'} aria-describedby={a['aria-describedby']} aria-invalid={a['aria-invalid']}
          // So FormSheet can move focus to a group with an error.
          tabIndex={a['aria-invalid'] ? -1 : undefined}>
          {options.map((o, i) => (
            <button key={o.value} type="button" className="kit-chip" role={multi ? 'checkbox' : 'radio'} aria-checked={on(o.value)}
              tabIndex={multi || on(o.value) || (value == null && i === 0) ? 0 : -1}
              onClick={() => toggle(o.value)} onKeyDown={(e) => onKey(e, i)}>
              {on(o.value) && !plain && <Icon name="check" size={16} />}{o.label}
            </button>
          ))}
        </div>
        );
        return after ? <div className="kit-chips">{group}{after}</div> : group;
      }}
    </Field>
  );
}

/** 2–3 modes that change the rest of the form. Labels wrap rather than truncate.
 *  v2.1: a pill track whose fill slides to the chosen side. */
export function Segmented({ label, options, value, onChange, hideLabel }) {
  const at = options.findIndex((o) => o.value === value);
  return (
    <Field label={label} labelAs="span" hideLabel={hideLabel}>
      {(a) => (
        <div className="kit-seg" role="radiogroup" aria-labelledby={a.id + '-l'} style={{ '--n': options.length, '--at': at }}>
          {at >= 0 && <span className="kit-seg-fill" aria-hidden="true" />}
          {options.map((o) => (
            <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
          ))}
        </div>
      )}
    </Field>
  );
}

