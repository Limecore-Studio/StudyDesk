// StudyDesk#225 — a course's own grade scale, for a school that grades some
// courses on another range. Without one the course uses the account's. The
// overall average converts it (lib/courseScale.js), and this says so.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SCALE_PRESETS, cleanCourseScale, describeScale, normalizeScale, scaleFor } from '../../lib/gradeScale.js';
import { parseDecimal } from '../../lib/numberText.js';
import NumberInput from '../../lib/NumberInput.jsx';
import { Segmented } from '../../lib/kit/Fields.jsx';
import { PickerField } from '../../lib/kit/Pickers.jsx';
import '../../i18n/courseGradingStrings.js'; // cg.*

const ACCOUNT = 'account';
const OWN = 'own';
const BOUNDS = [['min', 'settings.scaleMin'], ['max', 'settings.scaleMax'], ['passMark', 'settings.scalePass']];
const presetScale = (p) => normalizeScale(p.scale || scaleFor(p.mode));
const presetOf = (scale) => SCALE_PRESETS.find((p) => JSON.stringify(presetScale(p)) === JSON.stringify(scale));

export default function CourseScale({ course, grades, accountLabel, accountScale, onSave }) {
  const { t } = useTranslation();
  const own = cleanCourseScale(course.gradeScale);
  const [draft, setDraft] = useState(null); // { pick, min, max, passMark, direction } while editing

  const name = (scale) => { const p = presetOf(scale); return p ? t(p.labelKey) : describeScale(scale, t); };
  const same = t('cg.scaleSame', { scale: accountLabel });

  if (draft) {
    const bounds = Object.fromEntries(BOUNDS.map(([k]) => [k, parseDecimal(draft[k])]));
    const usable = draft.pick !== OWN || (Object.values(bounds).every(Number.isFinite) && bounds.min !== bounds.max);
    const chosen = draft.pick === ACCOUNT ? null
      : draft.pick === OWN ? normalizeScale({ ...bounds, direction: draft.direction })
      : presetScale(SCALE_PRESETS.find((p) => p.id === draft.pick));
    const limits = chosen || accountScale;
    const outside = usable ? grades.filter((g) => g.grade < limits.min || g.grade > limits.max).length : 0;
    return (
      <div className="gv2-kw" role="group" aria-label={t('settings.gradeScale')}>
        <PickerField label={t('settings.gradeScale')} value={draft.pick} onChange={(pick) => setDraft({ ...draft, pick })}
          options={[{ value: ACCOUNT, label: same }, ...SCALE_PRESETS.map((p) => ({ value: p.id, label: t(p.labelKey) })), { value: OWN, label: t('cg.scaleOwn') }]} />
        {draft.pick === OWN && (
          <>
            {BOUNDS.map(([k, label]) => (
              <label key={k} className="gv2-kw-row">
                <span>{t(label)}</span>
                <NumberInput step="0.5" value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
              </label>
            ))}
            <Segmented label={t('settings.scaleDirection')} value={draft.direction} onChange={(direction) => setDraft({ ...draft, direction })}
              options={[{ value: 'up', label: t('settings.scaleHighBest') }, { value: 'down', label: t('settings.scaleLowBest') }]} />
          </>
        )}
        {grades.length > 0 && <p className="gv2-kw-note">{t('cg.scaleKeeps')}</p>}
        {outside > 0 && <p className="gv2-kw-note" role="status">{t('cg.scaleOutside', { count: outside })}</p>}
        <div className="gv2-kw-actions">
          <button type="button" className="kit-btn kit-btn--primary" disabled={!usable} onClick={() => { onSave(chosen); setDraft(null); }}>{t('cg.scaleSave')}</button>
          <button type="button" className="kit-btn" onClick={() => setDraft(null)}>{t('common.cancel')}</button>
        </div>
      </div>
    );
  }

  const start = own || accountScale;
  return (
    <div className="gv2-kw">
      <div className="gv2-ghead">
        <span className="gv2-ghead-label">{t('settings.gradeScale')}</span>
        <button type="button" className="kit-btn" onClick={() => setDraft({
          pick: own ? presetOf(own)?.id || OWN : ACCOUNT,
          min: String(start.min), max: String(start.max), passMark: String(start.passMark), direction: start.direction,
        })}>{t('cg.scaleChange')}</button>
      </div>
      <p className="gv2-kw-note">{own ? name(own) : same}</p>
      {own && <p className="gv2-kw-note">{t('cg.scaleConverts')}</p>}
    </div>
  );
}
