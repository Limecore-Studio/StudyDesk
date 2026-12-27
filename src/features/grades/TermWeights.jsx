// StudyDesk#261 — combining a course's terms into its final grade: a trimester
// that counts a third, or a second semester that counts double. The terms come
// from the timetable (lib/courseTerms.js) and the maths is lib/courseAverage.js
// (rule 6); this edits the numbers and shows each term's average and share.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cleanTermWeights, termBreakdown } from '../../lib/courseAverage.js';
import { startingSet, termSets } from '../../lib/courseTerms.js';
import { parseDecimal } from '../../lib/numberText.js';
import { toLocalISO } from '../../lib/dates.js';
import { fmtNum } from '../../lib/units.js';
import NumberInput from '../../lib/NumberInput.jsx';
import { PickerField } from '../../lib/kit/Pickers.jsx';
import '../../i18n/systemsStrings.js'; // sys.*
import '../../i18n/courseGradingStrings.js'; // cg.*

export default function TermWeights({ course, grades, terms, onSave, onGo }) {
  const { t } = useTranslation();
  const saved = cleanTermWeights(course.termWeights);
  const [draft, setDraft] = useState(null); // { key, weights: { termId: string } } while editing

  // Terms deleted from the timetable since are still the course's.
  const found = termSets(terms);
  const savedKey = saved?.map((w) => w.id).join();
  const sets = saved && !found.some((s) => s.key === savedKey) ? [{ key: savedKey, terms: saved }, ...found] : found;

  const open = (set) => setDraft({
    key: set.key,
    // Equal weights to start with.
    weights: Object.fromEntries(set.terms.map((x) => [x.id, String((set.key === savedKey ? saved.find((w) => w.id === x.id)?.weight : null) ?? 1)])),
  });
  const latest = grades.reduce((d, g) => (g.date > d ? g.date : d), '');
  const edit = () => open(startingSet(sets, saved, course.archivedAt && latest ? latest : toLocalISO(new Date())));

  if (draft) {
    const set = sets.find((s) => s.key === draft.key) || sets[0];
    const save = () => {
      // An empty field counts as 0: that term is left out.
      onSave(cleanTermWeights(set.terms.map((x) => ({ ...x, weight: parseDecimal(draft.weights[x.id]) || 0 }))));
      setDraft(null);
    };
    return (
      <div className="gv2-kw" role="group" aria-label={t('cg.termsTitle')}>
        <div className="gv2-ghead-label">{t('cg.termsTitle')}</div>
        <p className="gv2-kw-note">{t('cg.termsBody')}</p>
        {sets.length > 1 && (
          <PickerField label={t('cg.termsWhich')} value={set.key} onChange={(k) => open(sets.find((s) => s.key === k))}
            options={sets.map((s) => ({ value: s.key, label: s.terms.map((x) => x.name).join(', ') }))} />
        )}
        {set.terms.map((x, i) => (
          <label key={x.id} className="gv2-kw-row">
            <bdi>{x.name}</bdi>
            <NumberInput min="0" step="1" value={draft.weights[x.id]} autoFocus={i === 0}
              aria-label={t('sys.wkAria', { kind: x.name })}
              onChange={(e) => setDraft({ ...draft, weights: { ...draft.weights, [x.id]: e.target.value } })} />
          </label>
        ))}
        <div className="gv2-kw-actions">
          <button type="button" className="kit-btn kit-btn--primary" onClick={save}>{t('cg.termsSave')}</button>
          <button type="button" className="kit-btn" onClick={() => setDraft(null)}>{t('common.cancel')}</button>
        </div>
      </div>
    );
  }

  if (!sets.length && !onGo) return null;
  return (
    <div className="gv2-kw">
      <div className="gv2-ghead">
        <span className="gv2-ghead-label">{t('cg.termsTitle')}</span>
        {sets.length
          ? <button type="button" className="kit-btn" onClick={edit}>{saved ? t('cg.termsEdit') : t('cg.termsSet')}</button>
          : <button type="button" className="kit-btn" onClick={() => onGo('timetable')}>{t('cg.termsNeed')}</button>}
        {saved && <button type="button" className="kit-btn" onClick={() => onSave(null)}>{t('cg.termsClear')}</button>}
      </div>
      {!saved && <p className="gv2-kw-note">{t('cg.termsOff')}</p>}
      {saved && (
        <ul className="gv2-kw-list">
          {termBreakdown(grades, course.kindWeights, saved).map((r) => (
            <li key={r.id}>
              <bdi>{r.name}</bdi>
              <span>
                {r.mean !== null && <b><bdi>{fmtNum(r.mean, 2)}</bdi></b>}
                <bdi>{r.weight === 0 ? t('sys.wkNever') : r.mean === null ? t('sys.wkNotYet') : t('sys.wkShare', { pct: Math.round(r.share * 100) })}</bdi>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
