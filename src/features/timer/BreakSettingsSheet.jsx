// StudyDesk#416 — the timer's break lengths and the sessions before a long one.
// The focus length stays on the timer itself: it changes from block to block.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormSheet } from '../../lib/kit/Overlay.jsx';
import { Stepper } from '../../lib/kit/Fields.jsx';
import { BREAK_LIMITS } from '../../lib/focusTimer.js';
import { fmtMins, fmtNum } from '../../lib/units.js';
import '../../i18n/timerBreakStrings.js';

/** `onClock`: a break has begun, so the new length starts with the next one. */
export default function BreakSettingsSheet({ value, onSave, onClose, onClock }) {
  const { t } = useTranslation();
  const [v, setV] = useState(value);
  const field = (key, label, format) => (
    <Stepper label={label} value={v[key]} min={BREAK_LIMITS[key][0]} max={BREAK_LIMITS[key][1]}
      format={format} onChange={(n) => setV((cur) => ({ ...cur, [key]: n }))} />
  );
  const dirty = Object.keys(value).some((k) => v[k] !== value[k]);
  return (
    <FormSheet title={t('tmb.title')} submitLabel={t('common.save')} dirty={dirty} onClose={onClose} onSubmit={() => onSave(v)}>
      <div className="pomo-breaks-form">
        {field('shortMin', t('tmb.short'), fmtMins)}
        {field('longMin', t('tmb.long'), fmtMins)}
        {field('rounds', t('tmb.rounds'), (n) => fmtNum(n))}
      </div>
      {onClock && <p className="kit-helper">{t('tmb.onClock')}</p>}
    </FormSheet>
  );
}
