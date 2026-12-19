// StudyDesk#412 — a course's weights by kind of grade (exam 60 / test 30 /
// oral 10, the "30% + 60% + 10%" of #261). Shown in the course detail. The
// maths is lib/courseAverage.js; this only edits the numbers and says what they
// do: each kind's share, and how many grades are left out because they have
// no kind that counts.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { gradeByKind, cleanKind, cleanKindWeights, countedGrades } from '../../lib/courseAverage.js';
import '../../i18n/systemsStrings.js'; // sys.*

export default function KindWeights({ course, grades, kindIds, onSave }) {
  const { t } = useTranslation();
  const weights = cleanKindWeights(course.kindWeights);
  const [draft, setDraft] = useState(null); // { kind: string } while editing

  const edit = () => setDraft(Object.fromEntries(kindIds.map((k) => [k, weights?.[k] != null ? String(weights[k]) : ''])));
  const save = () => {
    onSave(cleanKindWeights(Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v === '' ? 0 : v]))));
    setDraft(null);
  };

  if (draft) {
    return (
      <div className="gv2-kw" role="group" aria-label={t('sys.wkTitle')}>
        <div className="gv2-ghead-label">{t('sys.wkTitle')}</div>
        <p className="gv2-kw-note">{t('sys.wkBody')}</p>
        {kindIds.map((k) => (
          <label key={k} className="gv2-kw-row">
            <span>{t(`sys.kind.${k}`)}</span>
            <input type="number" inputMode="decimal" min="0" step="1" value={draft[k]}
              aria-label={t('sys.wkAria', { kind: t(`sys.kind.${k}`) })}
              onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
          </label>
        ))}
        <div className="gv2-kw-actions">
          <button type="button" className="kit-btn" onClick={save}>{t('sys.wkSave')}</button>
          <button type="button" className="kit-btn kit-btn--quiet" onClick={() => setDraft(null)}>{t('common.cancel')}</button>
        </div>
      </div>
    );
  }

  const figures = gradeByKind(grades, weights);
  const leftOut = weights ? (figures.used ? figures.noKind : countedGrades(grades).length) : 0;
  const total = weights ? Object.entries(weights).filter(([k]) => cleanKind(k)).reduce((s, [, w]) => s + w, 0) : 0;
  return (
    <div className="gv2-kw">
      <div className="gv2-ghead">
        <span className="gv2-ghead-label">{t('sys.wkTitle')}</span>
        <button type="button" className="kit-btn kit-btn--quiet" onClick={edit}>{weights ? t('sys.wkEdit') : t('sys.wkSet')}</button>
        {weights && <button type="button" className="kit-btn kit-btn--quiet" onClick={() => onSave(null)}>{t('sys.wkClear')}</button>}
      </div>
      {!weights && <p className="gv2-kw-note">{t('sys.wkOff')}</p>}
      {weights && (
        <ul className="gv2-kw-list">
          {Object.entries(weights).filter(([, w]) => w > 0).map(([k, w]) => (
            <li key={k}><span>{t(`sys.kind.${k}`, { defaultValue: k })}</span><span>{t('sys.wkShare', { pct: Math.round((w / total) * 100) })}</span></li>
          ))}
        </ul>
      )}
      {leftOut > 0 && <p className="gv2-kw-note">{t('sys.wkLeftOut', { count: leftOut })}</p>}
    </div>
  );
}
