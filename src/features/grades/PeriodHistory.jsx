import { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { subjectEffectiveGrade } from '../../lib/gpa.js';
import { activeReport, reportText, subjectReport } from '../../lib/reportGrade.js';
import { gpaHistory, cumulativeGpa, storedOfficial, parseOfficial } from '../../lib/gpaOfficial.js';
import { getOfficial, subscribeOfficial, setOfficial, refreshOfficial } from '../../lib/gpaOfficialStore.js';
import { fmtNum } from '../../lib/units.js';
import { enterSubmit } from '../../lib/imeSubmit.js';
import '../../i18n/archiveStrings.js'; // archive.* (loaded on demand)

// v1.5 (5C) — Period/Jakso history: ARCHIVED courses grouped by school year →
// period (the `semester` tag), with a GPA per group, opened to show the
// courses. Lives in Settings, and (v1.24) in the Grades tab as GPA history.
//
// v1.24 (StudyDesk#352) — GPA history. Each past term and each school year
// shows its GPA, and the user can enter the OFFICIAL figure from the report
// card. It is shown instead of the calculated one wherever that GPA appears,
// marked official, with the calculated one beside it, and can be cleared.
// A cumulative line across past terms sits on top. The rules (which scale a
// figure applies on, how it feeds the cumulative) are in lib/gpaOfficial.js.
// StudyDesk#351: a term archived without a period is its own group; a year
// archived as a whole reads "Whole year".

const css = `
.ph-empty{font-size:13px;color:var(--muted);line-height:1.55;}
.ph-cum{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 14px;margin-bottom:14px;border:1px solid var(--border);border-radius:8px;background:var(--surface2);}
.ph-cum-label{font-family:var(--font-mono);font-size:10px;letter-spacing:0.12em;text-transform:uppercase;color:var(--muted2);}
.ph-cum-value{font-family:var(--font-display);font-size:30px;font-weight:700;line-height:1;color:var(--text);margin-top:6px;}
.ph-cum-side{font-family:var(--font-mono);font-size:11px;color:var(--muted);text-align:end;line-height:1.6;}
.ph-year{margin-bottom:6px;}
.ph-year + .ph-year{margin-top:16px;}
.ph-year-head{display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap;}
.ph-year-label{font-family:var(--font-mono);font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:var(--muted2);}
.ph-year-gpa{margin-inline-start:auto;font-family:var(--font-mono);font-size:11px;color:var(--muted);white-space:nowrap;display:flex;align-items:center;gap:8px;}
.ph-period{border:1px solid var(--border);border-radius:8px;background:var(--bg);margin-bottom:8px;overflow:hidden;}
.ph-period-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 13px;cursor:pointer;}
.ph-period-name{font-family:var(--font-display);font-size:15px;font-weight:600;display:flex;align-items:center;gap:8px;min-width:0;}
.ph-period-meta{font-family:var(--font-mono);font-size:11px;color:var(--muted);text-align:end;white-space:nowrap;}
.ph-gpa{font-family:var(--font-display);font-weight:600;color:var(--text);}
.ph-official{display:inline-flex;align-items:center;gap:6px;}
.ph-badge{font-family:var(--font-mono);font-size:9px;letter-spacing:0.1em;text-transform:uppercase;color:var(--bg);background:var(--text);border-radius:3px;padding:2px 5px;}
.ph-calc{color:var(--muted2);font-size:10px;}
.ph-caret{color:var(--muted2);font-size:11px;}
.ph-courses{border-top:1px solid var(--border);padding:4px 13px 10px;}
.ph-course{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;font-size:13px;}
.ph-course + .ph-course{border-top:1px dashed var(--border);}
.ph-course-name{display:flex;align-items:center;gap:8px;min-width:0;}
.ph-dot{width:9px;height:9px;border-radius:50%;flex-shrink:0;}
.ph-course-grade{font-family:var(--font-mono);font-size:12px;color:var(--text);white-space:nowrap;}
.ph-course-grade.none{color:var(--muted2);}
.ph-link{background:none;border:1px solid var(--border2);color:var(--muted);font-family:var(--font-mono);font-size:9px;letter-spacing:0.08em;text-transform:uppercase;padding:4px 8px;border-radius:4px;cursor:pointer;}
.ph-link:hover{color:var(--text);border-color:var(--text);}
.ph-edit{border-top:1px solid var(--border);margin-top:6px;padding-top:12px;display:flex;flex-direction:column;gap:8px;}
.ph-year > .ph-edit{border:1px solid var(--border);border-radius:8px;padding:12px 13px;margin:0 0 8px;}
.ph-edit-label{font-family:var(--font-mono);font-size:10px;letter-spacing:0.12em;text-transform:uppercase;color:var(--muted2);}
.ph-edit-hint{font-size:12px;color:var(--muted);line-height:1.5;}
.ph-edit-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.ph-edit-row input[type="text"]{width:7.5em;}
.ph-check{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--text);cursor:pointer;}
.ph-check input{margin:0;accent-color:var(--text);}
.ph-err{font-size:12px;color:var(--danger, #b3261e);}
.ph-note{font-size:12px;color:var(--muted);}
`;

const fmt = (n) => (n == null ? '—' : fmtNum(n, 2));

/** The GPA as shown: the official figure when one applies, else calculated. */
function GpaReadout({ label, calc, official, t }) {
  if (official) {
    return (
      <span className="ph-official" title={t('archive.officialTitle')}>
        <span className="ph-badge">{t('archive.official')}</span>
        <span className="ph-gpa">{fmt(official.value)}</span>
        {calc != null && <span className="ph-calc">{t('archive.calculated', { value: fmt(calc) })}</span>}
      </span>
    );
  }
  if (calc == null) return null;
  return <>{label} <span className="ph-gpa">{fmt(calc)}</span></>;
}

function OfficialEditor({ scope, schoolYear, period, calc, mode, entries, onDone, t }) {
  const id = useId();
  const stored = storedOfficial(entries, scope, schoolYear, period);
  const same = stored && stored.gradeMode === mode ? stored : null;
  const [text, setText] = useState(same ? String(same.value) : '');
  const [inCum, setInCum] = useState(same ? same.inCumulative : true);
  const [err, setErr] = useState('');
  const save = () => {
    const value = parseOfficial(text);
    if (value == null) { setErr(t('archive.invalid')); return; }
    void setOfficial({ scope, schoolYear, period, value, gradeMode: mode, inCumulative: inCum });
    onDone();
  };
  const clear = () => {
    void setOfficial({ scope, schoolYear, period, value: null, gradeMode: mode, inCumulative: true });
    onDone();
  };
  return (
    <div className="ph-edit" onClick={(e) => e.stopPropagation()}>
      <label className="ph-edit-label" htmlFor={id}>{t(scope === 'year' ? 'archive.officialYear' : 'archive.officialTerm')}</label>
      <div className="ph-edit-hint">{t('archive.officialHint')}</div>
      {stored && !same && <div className="ph-note">{t('archive.otherScale', { value: fmt(stored.value) })}</div>}
      <div className="ph-edit-row">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          value={text}
          placeholder={calc != null ? fmt(calc) : ''}
          onChange={(e) => { setText(e.target.value); setErr(''); }}
          {...enterSubmit((e) => { e.preventDefault(); save(); })}
        />
        <button type="button" className="btn" onClick={save}>{t('common.save')}</button>
        {same && <button type="button" className="btn-outline" onClick={clear}>{t('archive.clear')}</button>}
        <button type="button" className="btn-outline" onClick={onDone}>{t('common.cancel')}</button>
      </div>
      <label className="ph-check">
        <input type="checkbox" checked={inCum} onChange={(e) => setInCum(e.target.checked)} />
        {t('archive.inCumulative')}
      </label>
      {err && <div className="ph-err" role="alert">{err}</div>}
    </div>
  );
}

export default function PeriodHistory({ courses, grades, mode = 'ib', scale = null }) {
  // v1.19 (#178) — report grades when the scale's report-card rule is on.
  const report = mode === 'custom' ? activeReport(scale) : null;
  const { t } = useTranslation();
  const entries = useSyncExternalStore(subscribeOfficial, getOfficial);
  // Another device's figures, when signed in (a no-op as a guest or before
  // the table exists).
  useEffect(() => { refreshOfficial().catch(() => {}); }, []);

  const history = useMemo(
    () => gpaHistory(courses, grades, mode, scale, entries),
    // `scale` is rebuilt by the caller each render; mode and the stored scale decide it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [courses, grades, mode, entries, JSON.stringify(scale)],
  );
  const cumulative = useMemo(() => cumulativeGpa(history), [history]);

  const [open, setOpen] = useState(() => new Set());
  const [editing, setEditing] = useState(null);
  const toggle = (key) =>
    setOpen((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });

  if (history.length === 0) {
    return (
      <>
        <style>{css}</style>
        <div className="ph-empty">{t('history.empty')}</div>
      </>
    );
  }

  // Same two-branches-for-three-modes bug as the Grades hero: history rows
  // captioned a custom average "IB". Named scales are not used here — the row
  // is a dense one-liner and a long user-chosen name would crowd out the date.
  const gpaLabel = mode === 'us' ? t('history.gpaUs')
    : mode === 'custom' ? t('history.gpaCustom')
    : t('history.gpaIb');

  return (
    <>
      <style>{css}</style>
      {cumulative.value != null && (
        <div className="ph-cum">
          <div>
            <div className="ph-cum-label">{t('archive.cumulative')}</div>
            <div className="ph-cum-value">{fmt(cumulative.value)}</div>
          </div>
          <div className="ph-cum-side">
            <div>{gpaLabel}</div>
            {cumulative.usesOfficial && (
              <div>{t('archive.usesOfficial')} · {t('archive.calculated', { value: fmt(cumulative.calculated) })}</div>
            )}
          </div>
        </div>
      )}
      {history.map((y) => {
        const yKey = y.schoolYear || '__noyear__';
        const yearEditing = editing === `year::${y.schoolYear}`;
        return (
          <div className="ph-year" key={yKey}>
            <div className="ph-year-head">
              <div className="ph-year-label">{y.schoolYear ? <bdi>{y.schoolYear}</bdi> : t('history.noSchoolYear')}</div>
              {y.schoolYear && (
                <div className="ph-year-gpa">
                  <GpaReadout label={gpaLabel} calc={y.calc} official={y.official} t={t} />
                  <button
                    type="button"
                    className="ph-link"
                    aria-expanded={yearEditing}
                    onClick={() => setEditing(yearEditing ? null : `year::${y.schoolYear}`)}
                  >
                    {t(y.official ? 'archive.editOfficial' : 'archive.setOfficial')}
                  </button>
                </div>
              )}
            </div>
            {yearEditing && (
              <OfficialEditor
                scope="year" schoolYear={y.schoolYear} period="" calc={y.calc} mode={mode}
                entries={entries} onDone={() => setEditing(null)} t={t}
              />
            )}
            {y.terms.map((term) => {
              const key = `${yKey}::${term.period}`;
              const isOpen = open.has(key);
              const termEditing = editing === `term::${key}`;
              return (
                <div className="ph-period" key={key}>
                  <div
                    className="ph-period-head"
                    role="button"
                    tabIndex={0}
                    aria-expanded={isOpen}
                    onClick={() => toggle(key)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle(key))}
                  >
                    <div className="ph-period-name">
                      <span className="ph-caret">{isOpen ? '▾' : '▸'}</span>
                      {term.period
                        ? <bdi>{term.period}</bdi>
                        : t(y.schoolYear ? 'archive.wholeYear' : 'history.noPeriod')}
                    </div>
                    <div className="ph-period-meta">
                      {t('history.course', { count: term.courses.length })}
                      {(term.calc != null || term.official) && (
                        <> · <GpaReadout label={gpaLabel} calc={term.calc} official={term.official} t={t} /></>
                      )}
                    </div>
                  </div>
                  {isOpen && (
                    <div className="ph-courses">
                      {term.courses.map((c) => {
                        const own = (grades || []).filter((g) => g.subjectId === c.id && !g.deletedAt);
                        const eff = subjectEffectiveGrade(own, c.kindWeights);
                        const rep = report ? subjectReport(own, report, c.kindWeights) : null;
                        return (
                          <div className="ph-course" key={c.id}>
                            <div className="ph-course-name">
                              <span className="ph-dot" style={{ background: c.color || 'var(--muted2)' }} />
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                            </div>
                            <div className={`ph-course-grade${eff == null ? ' none' : ''}`}>
                              {eff == null ? t('history.noGrades') : rep ? reportText(rep) : fmtNum(Math.round(eff * 100) / 100, 2)}
                            </div>
                          </div>
                        );
                      })}
                      {termEditing ? (
                        <OfficialEditor
                          scope="term" schoolYear={y.schoolYear} period={term.period} calc={term.calc} mode={mode}
                          entries={entries} onDone={() => setEditing(null)} t={t}
                        />
                      ) : (
                        <div style={{ marginTop: 8 }}>
                          <button type="button" className="ph-link" onClick={() => setEditing(`term::${key}`)}>
                            {t(term.official ? 'archive.editOfficial' : 'archive.setOfficial')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </>
  );
}
