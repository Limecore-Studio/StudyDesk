// The list of school systems (StudyDesk#411): one radio-style option per
// definition in src/systems/definitions, so a new system appears here by being
// added as data. Used by onboarding and by Settings → Grades.
//
// Choosing one hands back the definition; `chooseAction` (systems/index.js) turns it into the reducer action, so the caller
// only has to dispatch it. The selected system shows where its rules come from
// and how sure we are of them (`verification`), because a calculator that
// states a rule nobody can trace is worse than none.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SYSTEMS, scaleOfSystem } from '../../systems/index.js';
import { scaleFor, describeScale } from '../../lib/gradeScale.js';
import { systemName, systemNote } from './systemText.js'; // and sys.*
import './systems.css';

function regionNames(system, lng) {
  if (!system.regions.length) return '';
  try {
    const dn = new Intl.DisplayNames([lng], { type: 'region' });
    return system.regions.map((r) => dn.of(r) || r).join(', ');
  } catch { return system.regions.join(', '); }
}

function Details({ system, lng }) {
  const { t } = useTranslation();
  const v = system.verification.scale;
  return (
    <div className="sys-detail">
      <div className={`sys-verif is-${v}`}>{t(`sys.verif_${v}`)}</div>
      <div className="sys-checked">{t('sys.checkedOn', { date: new Date(`${system.checkedOn}T12:00:00`).toLocaleDateString(lng, { dateStyle: 'medium' }) })}</div>
      {Object.entries(system.conventionNotes ?? {}).map(([block, note]) => <p key={block} className="sys-note">{systemNote(t, system, block, note)}</p>)}
      {system.sources.length > 0 && (
        <details className="sys-sources">
          <summary>{t('sys.sources')}</summary>
          <ul>
            {system.sources.map((s) => (
              <li key={s.id}>
                <span className="sys-src-title">{s.title}</span>
                <span className="sys-src-meta">{s.publisher} · {s.edition}</span>
                {s.sections?.length > 0 && <span className="sys-src-meta">{s.sections.join('; ')}</span>}
                {s.note && <span className="sys-src-meta">{s.note}</span>}
                {s.url && <a href={s.url} target="_blank" rel="noopener noreferrer">{t('sys.open')}</a>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/**
 * @param {{ value: string|null, onChoose: (system: object) => void,
 *           onChooseNone?: () => void, withDetails?: boolean }} props
 *   `value` is the chosen system's id. `onChooseNone` shows the "Something
 *   else" option (leave the scale for the user to set up). `buttons`: where a
 *   pick closes the list, plain buttons instead of radios, because an arrow key
 *   picks a radio and nobody on a keyboard could get past the first ones.
 */
export default function SchoolSystemList({ value, onChoose, onChooseNone, withDetails = true, buttons = false }) {
  const { t, i18n } = useTranslation();
  const lng = (i18n.language || 'en').split('-')[0];
  // "Something else" is only marked once it has been picked: no system chosen
  // is also what every existing install looks like, and nothing was decided.
  const [pickedNone, setPickedNone] = useState(false);
  const none = pickedNone && value === null;
  // StudyDesk#528: one Tab stop, and the arrow keys move the choice, as radios do.
  const stop = none ? SYSTEMS.length : Math.max(0, SYSTEMS.findIndex((s) => s.id === value));
  const onKey = (e) => {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const radios = [...e.currentTarget.closest('[role="radiogroup"]').querySelectorAll('[role="radio"]')];
    const rtl = document.documentElement.dir === 'rtl';
    const step = e.key === 'ArrowDown' || e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 1 : -1;
    const next = radios[(radios.indexOf(e.currentTarget) + step + radios.length) % radios.length];
    next.focus();
    next.click();
  };
  const choice = (on, i) => (buttons ? {} : { role: 'radio', 'aria-checked': on, tabIndex: i === stop ? 0 : -1, onKeyDown: onKey });
  return (
    <div className="sys-list" role={buttons ? 'group' : 'radiogroup'} aria-label={t('sys.settingsLabel')}>
      {SYSTEMS.map((s, i) => {
        const on = value === s.id;
        const { mode, custom } = scaleOfSystem(s);
        return (
          <div key={s.id} className={`sys-opt${on ? ' on' : ''}`}>
            <button type="button" {...choice(on, i)} className="sys-opt-btn" onClick={() => { setPickedNone(false); onChoose(s); }}>
              <span className="sys-opt-name">{systemName(t, s)}</span>
              <span className="sys-opt-sub">
                {[regionNames(s, lng), describeScale(scaleFor(mode, custom), t)].filter(Boolean).join(' · ')}
              </span>
            </button>
            {on && withDetails && <Details system={s} lng={lng} />}
          </div>
        );
      })}
      {onChooseNone && (
        <div className={`sys-opt${none ? ' on' : ''}`}>
          <button type="button" {...choice(none, SYSTEMS.length)} className="sys-opt-btn" onClick={() => { setPickedNone(true); onChooseNone(); }}>
            <span className="sys-opt-name">{t('sys.other')}</span>
            <span className="sys-opt-sub">{t('sys.otherNote')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
