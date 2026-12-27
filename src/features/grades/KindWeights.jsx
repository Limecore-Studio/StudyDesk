// StudyDesk#412 — a course's weights by kind of grade (exam 60 / test 30 /
// oral 10, the "30% + 60% + 10%" of #261). Shown in the course detail. The
// maths is lib/courseAverage.js; this only edits the numbers and says what they
// do: each kind's share, and how many grades are left out because they have
// no kind that counts.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { gradeByKind, cleanKind, cleanKindWeights, countedGrades, termBreakdown } from '../../lib/courseAverage.js';
import { draftFrom } from './kindDraft.js';
import NumberInput from '../../lib/NumberInput.jsx';
import { parseDecimal } from '../../lib/numberText.js';
import '../../i18n/systemsStrings.js'; // sys.*

export default function KindWeights({ course, grades, kindIds, onSave }) {
  const { t } = useTranslation();
  const weights = cleanKindWeights(course.kindWeights);
  const [draft, setDraft] = useState(null); // { kind: string } while editing

  const edit = () => setDraft(draftFrom(weights, kindIds));
  const save = () => {
    // A blank field is not listed; a typed 0 is, and means "never counts" (StudyDesk#430).
    onSave(cleanKindWeights(Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, parseDecimal(v)]))));
    setDraft(null);
  };

  if (draft) {
    return (
      <div className="gv2-kw" role="group" aria-label={t('sys.wkTitle')}>
        <div className="gv2-ghead-label">{t('sys.wkTitle')}</div>
        <p className="gv2-kw-note">{t('sys.wkBody')}</p>
        {Object.keys(draft).map((k, i) => (
          <label key={k} className="gv2-kw-row">
            <span>{t(`sys.kind.${k}`)}</span>
            {/* StudyDesk#528: "Set weights" lands in the first field. */}
            <NumberInput min="0" step="1" value={draft[k]} autoFocus={i === 0}
              aria-label={t('sys.wkAria', { kind: t(`sys.kind.${k}`) })}
              onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
          </label>
        ))}
        <div className="gv2-kw-actions">
          <button type="button" className="kit-btn kit-btn--primary" onClick={save}>{t('sys.wkSave')}</button>
          <button type="button" className="kit-btn" onClick={() => setDraft(null)}>{t('common.cancel')}</button>
        </div>
      </div>
    );
  }

  // Per term when the course combines terms (StudyDesk#261): a kind's share is
  // what it adds up to over the terms that count.
  const inUse = new Map();
  let leftOut = 0;
  for (const term of termBreakdown(grades, weights, course.termWeights)) {
    const figures = gradeByKind(term.grades, weights);
    if (term.weight > 0) leftOut += figures.leftOut;
    for (const r of term.share > 0 ? figures.byKind : []) inUse.set(r.kind, (inUse.get(r.kind) || 0) + r.share * term.share);
  }
  // StudyDesk#444: show the shares the average uses. A kind with no grade yet
  // is not in it. A course with no grades at all shows the split as set up.
  const listed = weights ? Object.entries(weights).filter(([k]) => cleanKind(k)) : [];
  const total = listed.reduce((s, [, w]) => s + w, 0);
  const empty = countedGrades(grades).length === 0;
  const shareText = (k, w) => {
    if (w === 0) return t('sys.wkNever');
    const share = inUse.size ? inUse.get(k) : empty ? w / total : undefined;
    return share === undefined ? t('sys.wkNotYet') : t('sys.wkShare', { pct: Math.round(share * 100) });
  };
  return (
    <div className="gv2-kw">
      <div className="gv2-ghead">
        <span className="gv2-ghead-label">{t('sys.wkTitle')}</span>
        <button type="button" className="kit-btn" onClick={edit}>{weights ? t('sys.wkEdit') : t('sys.wkSet')}</button>
        {weights && <button type="button" className="kit-btn" onClick={() => onSave(null)}>{t('sys.wkClear')}</button>}
      </div>
      {!weights && <p className="gv2-kw-note">{t('sys.wkOff')}</p>}
      {weights && (
        <ul className="gv2-kw-list">
          {listed.map(([k, w]) => (
            <li key={k}><span>{t(`sys.kind.${k}`, { defaultValue: k })}</span><span>{shareText(k, w)}</span></li>
          ))}
        </ul>
      )}
      {leftOut > 0 && <p className="gv2-kw-note">{t('sys.wkLeftOut', { count: leftOut })}</p>}
    </div>
  );
}
