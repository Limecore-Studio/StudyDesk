// StudyDesk#413 — the final-result calculator for the chosen school system.
// The rules are the system definition's `diploma` block (src/systems); the
// arithmetic is src/systems/diploma/*. This file only collects the input and
// shows the standing, the checks and what it takes to reach a better result.
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Sheet } from '../../lib/kit/Overlay.jsx';
import { engineFor } from '../../systems/diploma/index.js';
import { loadDiplomaInput, saveDiplomaInput } from '../../lib/diplomaStore.js';
import NumberInput from '../../lib/NumberInput.jsx';
import { parseWhole } from '../../lib/numberText.js';
import { fmtNum } from '../../lib/units.js';
import '../../i18n/diplomaStrings.js'; // dip.*
import { systemName } from './systemText.js';
import './diploma.css';

const clampInt = (raw, lo, hi) => {
  if (raw === '' || raw == null) return null;
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null;
};

function Num({ value, onChange, label, lo = 0, hi = 15 }) {
  // Text that is not a plain whole number ("8," on the way to "8,5") is kept
  // until the field is left, so its comma does not vanish (StudyDesk#515).
  const [draft, setDraft] = useState(null);
  return (
    <NumberInput className="dip-num" inputMode="numeric" min={lo} max={hi} step="1"
      value={draft ?? value ?? ''} aria-label={label} onBlur={() => setDraft(null)}
      onChange={(e) => {
        const text = e.target.value;
        setDraft(/^\d*$/.test(text) ? null : text);
        onChange(clampInt(parseWhole(text), lo, hi));
      }} />
  );
}

function Status({ ok, pending }) {
  const { t } = useTranslation();
  const key = pending ? 'open' : ok ? 'ok' : 'fail';
  return <span className={`dip-st dip-st--${key}`}>{t(`dip.st.${key}`)}</span>;
}

function Verdict({ passed }) {
  const { t } = useTranslation();
  const key = passed === true ? 'passed' : passed === false ? 'failed' : 'open';
  return <div className={`dip-verdict dip-verdict--${key}`} role="status">{t(`dip.res.${key}`)}</div>;
}

const noteText = (tenths) => fmtNum(tenths / 10, 1);

function Dia({ params, input, set, r }) {
  const { t } = useTranslation();
  const courses = input.courses;
  const setCourse = (i, patch) => set({ ...input, courses: courses.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const exams = Array.from({ length: params.exams.count }, (_, i) => input.exams[i] ?? { written: null, oral: null, core: false });
  const setExam = (i, patch) => set({ ...input, exams: exams.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const ck = (c, key, extra) => (
    <li key={key} className="dip-ck"><span>{t(`dip.dia.ck.${key}`, { ...c, min: extra })}</span><Status ok={c.ok} pending={c.pending} /></li>
  );
  return (
    <>
      <h3 className="dip-h">{t('dip.dia.blockI')}</h3>
      <p className="dip-note">{t('dip.dia.blockIBody')}</p>
      {courses.map((c, i) => (
        <div key={i} className="dip-course">
          <div className="dip-course-head">
            <input className="dip-text" type="text" value={c.name ?? ''} maxLength={40} placeholder={t('dip.dia.course')}
              aria-label={t('dip.dia.course')} onChange={(e) => setCourse(i, { name: e.target.value })} />
            <button type="button" className="kit-btn kit-btn--quiet" aria-label={t('dip.removeNamed', { course: c.name || `${t('dip.dia.course')} ${i + 1}` })}
              onClick={() => set({ ...input, courses: courses.filter((_, j) => j !== i) })}>{t('dip.remove')}</button>
          </div>
          <div className="dip-halves dip-halves--four">
            {[0, 1, 2, 3].map((h) => (
              <label key={h} className="dip-half">
                <span>{t('dip.dia.halfShort', { n: h + 1 })}</span>
                <Num value={c.halves?.[h]} label={`${c.name || t('dip.dia.course')} ${t('dip.dia.half', { n: h + 1 })}`}
                  onChange={(v) => { const halves = [...(c.halves ?? [])]; halves[h] = v; while (halves.length && halves[halves.length - 1] == null) halves.pop(); setCourse(i, { halves }); }} />
              </label>
            ))}
          </div>
        </div>
      ))}
      <div className="dip-row">
        <button type="button" className="kit-btn kit-btn--quiet" onClick={() => set({ ...input, courses: [...courses, { name: '', halves: [] }] })}>{t('dip.dia.addCourse')}</button>
        <span className="dip-note">{t('dip.dia.entered', { n: r.q.count, need: r.q.need })}</span>
      </div>
      {r.q.eI != null
        ? <p className="dip-fig">{t('dip.dia.eI', { points: r.q.eI })}</p>
        : r.q.eIProjected != null && <p className="dip-fig dip-fig--soft">{t('dip.dia.eIProj', { points: r.q.eIProjected })}</p>}
      <ul className="dip-cks">
        {r.q.checks.map((c) => ck(c, c.id === 'minSum' ? 'minSumQ' : c.id, params.q.minPoints))}
      </ul>

      <h3 className="dip-h">{t('dip.dia.blockII')}</h3>
      {exams.map((e, i) => (
        <div key={i} className="dip-course">
          <div className="dip-course-head"><strong>{t('dip.dia.exam', { n: i + 1 })}</strong>
            <label className="dip-check"><input type="checkbox" checked={Boolean(e.core)} onChange={(ev) => setExam(i, { core: ev.target.checked })} /> {t('dip.dia.core')}</label>
          </div>
          <div className="dip-halves">
            <label className="dip-lbl">{t('dip.dia.written')} <Num value={e.written} label={`${t('dip.dia.exam', { n: i + 1 })} ${t('dip.dia.written')}`} onChange={(v) => setExam(i, { written: v })} /></label>
            <label className="dip-lbl">{t('dip.dia.oral')} <Num value={e.oral} label={`${t('dip.dia.exam', { n: i + 1 })} ${t('dip.dia.oral')}`} onChange={(v) => setExam(i, { oral: v })} /></label>
            {r.a.results[i] != null && <span className="dip-note">{t('dip.dia.end', { points: r.a.results[i] })}</span>}
          </div>
        </div>
      ))}
      {r.a.eII != null && <p className="dip-fig">{t('dip.dia.eII', { points: r.a.eII })}</p>}
      <ul className="dip-cks">
        {r.a.checks.map((c) => ck(c, c.id === 'minSum' ? 'minSumA' : c.id, params.exams.minPoints))}
      </ul>

      <h3 className="dip-h">{t('dip.title')}</h3>
      {r.total != null && (
        <p className="dip-big">{t('dip.dia.total', { points: r.total })}{r.tenths != null && r.passed !== false && <span> · {t('dip.dia.note', { note: noteText(r.tenths) })}</span>}</p>
      )}
      <p className="dip-note">{t('dip.dia.minTotal')}</p>
      <Verdict passed={r.passed} />

      <h3 className="dip-h">{t('dip.dia.targets')}</h3>
      {r.q.eI == null && r.q.fulfilled !== false
        ? <p className="dip-note">{t('dip.dia.targetWait', { need: r.q.need })}</p>
        : <ul className="dip-cks">{r.targets.map((x) => (
          <li key={x.tenths} className="dip-ck">
            <span>{x.reachable
              ? t('dip.dia.targetRow', { note: noteText(x.tenths), total: x.minTotal, sum: x.needSum })
              : t(x.why === 'exams' ? 'dip.dia.targetOutExams' : 'dip.dia.targetOut', { note: noteText(x.tenths) })}</span>
          </li>
        ))}</ul>}
    </>
  );
}

function Ib({ params, input, set, r }) {
  const { t } = useTranslation();
  const subjects = Array.from({ length: params.subjects }, (_, i) => input.subjects[i] ?? { level: 'SL', grade: null });
  const setSub = (i, patch) => set({ ...input, subjects: subjects.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const letters = Object.keys(params.coreMatrix);
  const letter = (key, label) => (
    <label className="dip-lbl">{label}
      <select className="dip-sel" value={input[key] ?? ''} onChange={(e) => set({ ...input, [key]: e.target.value || null })}>
        <option value="" />
        {letters.map((l) => <option key={l} value={l}>{l}</option>)}
      </select>
    </label>
  );
  return (
    <>
      {subjects.map((s, i) => (
        <div key={i} className="dip-course">
          <div className="dip-halves">
            <strong>{t('dip.ib.subject', { n: i + 1 })}</strong>
            <select className="dip-sel" aria-label={`${t('dip.ib.subject', { n: i + 1 })} ${t('dip.ib.level')}`} value={s.level} onChange={(e) => setSub(i, { level: e.target.value })}>
              <option value="HL">HL</option><option value="SL">SL</option>
            </select>
            <Num value={s.grade} lo={1} hi={7} label={`${t('dip.ib.subject', { n: i + 1 })} ${t('dip.ib.grade')}`} onChange={(v) => setSub(i, { grade: v })} />
          </div>
        </div>
      ))}
      <div className="dip-halves">
        {letter('tok', t('dip.ib.tok'))}
        {letter('ee', t('dip.ib.ee'))}
        <label className="dip-check"><input type="checkbox" checked={Boolean(input.cas)} onChange={(e) => set({ ...input, cas: e.target.checked })} /> {t('dip.ib.cas')}</label>
      </div>
      {r.coreKnown && <p className="dip-fig">{t('dip.ib.core', { points: r.core })}</p>}
      <p className="dip-big">{t('dip.ib.total', { points: r.total })}</p>
      <ul className="dip-cks">
        {r.rules.map((x) => (
          <li key={x.id} className="dip-ck"><span>{t(`dip.ib.rule.${x.id === 'max3orBelow' ? 'max3' : x.id}`)}</span><Status ok={!x.failing} pending={x.pending} /></li>
        ))}
      </ul>
      <Verdict passed={r.passed} />
    </>
  );
}

function Us({ params, input, set, r }) {
  const { t } = useTranslation();
  if (!r.rows.length) return <p className="dip-note">{t('dip.us.none')}</p>;
  return (
    <>
      <p className="dip-note">{t('dip.us.intro')}</p>
      {r.rows.map((row) => (
        <div key={row.id} className="dip-course">
          <div className="dip-course-head">
            <strong>{row.name}</strong>
            <span className="dip-note">{fmtNum(row.percent, 1)} · {t('dip.us.credits', { n: fmtNum(row.credits, 1) })}</span>
            <select className="dip-sel" aria-label={`${row.name} ${t('dip.us.level')}`} value={row.level}
              onChange={(e) => set({ ...input, levels: { ...input.levels, [row.id]: e.target.value } })}>
              {params.levels.map((l) => <option key={l.id} value={l.id}>{t(`dip.us.${l.id === 'ap' ? 'ap' : l.id}`)}</option>)}
            </select>
          </div>
        </div>
      ))}
      <p className="dip-big">{t('dip.us.unweighted')}: {fmtNum(r.unweighted, 2)}</p>
      <p className="dip-big">{t('dip.us.weighted')}: {fmtNum(r.weighted, 2)}</p>
    </>
  );
}

function Tariff({ params, input, set, r }) {
  const { t } = useTranslation();
  return (
    <>
      <p className="dip-note">{t('dip.al.intro')}</p>
      {input.entries.map((e, i) => (
        <div key={i} className="dip-course">
          <div className="dip-halves">
            <select className="dip-sel" aria-label={t('dip.al.add')} value={e.grade}
              onChange={(ev) => set({ ...input, entries: input.entries.map((x, j) => (j === i ? { grade: ev.target.value } : x)) })}>
              {params.grades.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <span className="dip-note">{params.points[e.grade]}</span>
            <button type="button" className="kit-btn kit-btn--quiet" aria-label={t('dip.removeNamed', { course: `${i + 1}: ${e.grade}` })}
              onClick={() => set({ ...input, entries: input.entries.filter((_, j) => j !== i) })}>{t('dip.remove')}</button>
          </div>
        </div>
      ))}
      {input.entries.length < params.maxEntries && (
        <button type="button" className="kit-btn kit-btn--quiet" onClick={() => set({ ...input, entries: [...input.entries, { grade: params.grades[0] }] })}>{t('dip.al.add')}</button>
      )}
      <p className="dip-big">{t('dip.al.total', { points: r.total })}</p>
      <p className="dip-note">{t('dip.al.note')}</p>
    </>
  );
}

const BODY = { dia900: Dia, ib45: Ib, gpa: Us, tariff: Tariff };

/**
 * @param {object} system   the school system definition
 * @param {Array<{id,name,grade,credits}>} courses  the app's courses with their effective grades (US GPA)
 */
export default function DiplomaSheet({ system, courses, onClose }) {
  const { t } = useTranslation();
  const found = engineFor(system);
  const { engine, params, id: engineId } = found;
  const [input, setInput] = useState(() => loadDiplomaInput(system.id, engine.defaultInput()));
  useEffect(() => { saveDiplomaInput(system.id, input); }, [system.id, input]);

  const result = useMemo(
    () => engine.compute(params, input, (courses ?? []).map((c) => ({ id: c.id, name: c.name, credits: c.credits, percent: c.grade }))),
    [engine, params, input, courses],
  );
  const Body = BODY[engineId];
  const v = system.verification?.diploma ?? 'convention';
  return (
    <Sheet title={`${t('dip.title')} · ${systemName(t, system)}`} onClose={onClose}
      actions={<button type="button" className="kit-btn kit-btn--text" onClick={onClose}>{t('common.close')}</button>}>
      <div className="dip">
        <p className={`dip-basis dip-basis--${v}`}>{t(`dip.v${v[0].toUpperCase()}${v.slice(1)}`)}</p>
        <p className="dip-estimate" role="note">{t('dip.estimate')}</p>
        <Body params={params} input={input} set={setInput} r={result} />
        <p className="dip-note dip-local">{t('dip.local')}</p>
      </div>
    </Sheet>
  );
}
