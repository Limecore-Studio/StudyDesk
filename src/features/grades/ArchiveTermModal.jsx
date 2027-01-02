// StudyDesk#351 — archive a term at whatever level the schedule has.
//
// Two steps on one sheet. The term tree (School year > Semester > Period, as
// the Timetable's Terms list draws it) is a single-choice list; picking a term
// ticks the courses that belong to it (lib/termArchive.js says which, and why
// a year-long course is not ticked from one semester). The user can change
// the ticks: membership is a best guess from tags and lessons, the decision is
// theirs. A course with no Period / School year tag takes the term's, which is
// what files it under that term in Period history.

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { archiveOptions, termMembers, openWork, openWorkText } from '../../lib/termArchive.js';
import { iso } from '../../lib/bidi.js';

const css = `
.at-note{font-size:13px;color:var(--muted);line-height:1.55;margin:0 0 14px;}
.at-step{font-family:var(--font-mono);font-size:10px;letter-spacing:0.12em;text-transform:uppercase;color:var(--muted2);margin:16px 0 8px;}
.at-step:first-of-type{margin-top:0;}
.at-terms{display:flex;flex-direction:column;gap:2px;max-height:34vh;overflow-y:auto;padding:2px;}
.at-term{display:flex;align-items:center;gap:10px;width:100%;text-align:start;background:none;border:1px solid transparent;border-radius:6px;padding:9px 10px;cursor:pointer;color:var(--text);font:inherit;}
.at-term:hover{background:var(--surface2);}
.at-term[aria-checked="true"]{border-color:var(--text);background:var(--surface2);}
.at-term:focus-visible{outline:2px solid var(--text);outline-offset:1px;}
.at-rail{flex-shrink:0;align-self:stretch;border-inline-start:1px solid var(--border2);}
.at-term-name{font-family:var(--font-display);font-size:15px;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.at-level{margin-inline-start:auto;flex-shrink:0;font-family:var(--font-mono);font-size:9px;letter-spacing:0.1em;text-transform:uppercase;color:var(--muted2);border:1px solid var(--border);border-radius:3px;padding:2px 6px;}
.at-courses{display:flex;flex-direction:column;border:1px solid var(--border);border-radius:8px;overflow:hidden;max-height:30vh;overflow-y:auto;}
.at-course{display:flex;align-items:center;gap:10px;padding:10px 12px;font-size:13px;cursor:pointer;}
.at-course + .at-course{border-top:1px dashed var(--border);}
.at-course input{margin:0;flex-shrink:0;accent-color:var(--text);}
.at-pip{width:9px;height:9px;border-radius:50%;flex-shrink:0;}
.at-cname{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.at-ctag{font-family:var(--font-mono);font-size:11px;color:var(--muted);white-space:nowrap;}
.at-empty{font-size:13px;color:var(--muted);line-height:1.55;padding:6px 0;}
.at-work{margin:12px 0 0;color:var(--text);}
.at-work:empty{margin:0;}
`;

export default function ArchiveTermModal({ courses, terms, entries, assignments, exams, onArchive, onClose }) {
  const { t } = useTranslation();
  const options = useMemo(() => archiveOptions(terms, courses), [terms, courses]);
  const active = useMemo(
    () => Object.values(courses || {}).filter((c) => c && !c.deletedAt && !c.archivedAt)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [courses],
  );
  const [key, setKey] = useState(null);
  const [ticked, setTicked] = useState(() => new Set());
  const option = options.find((o) => o.key === key) || null;

  function pick(o) {
    setKey(o.key);
    setTicked(termMembers(o, { courses, terms, entries }));
  }
  function toggle(id) {
    setTicked((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }
  // Arrow keys move the choice, as in any radio group.
  function onKeyDown(e, i) {
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = options[(i + d + options.length) % options.length];
    pick(n);
    e.currentTarget.parentElement?.children[(i + d + options.length) % options.length]?.focus();
  }

  const chosen = active.filter((c) => ticked.has(c.id));
  const count = chosen.length;
  // StudyDesk#605: how much is still open, before these courses leave Plan.
  const work = option ? openWorkText(t, openWork(chosen.map((c) => c.id), assignments, exams)) : '';

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={t('archive.title')} onClick={onClose}>
      <style>{css}</style>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{t('archive.title')}</div>
        <p className="at-note">{t('archive.note')}</p>

        {options.length === 0 ? (
          <div className="at-empty">{t('archive.noTerms')}</div>
        ) : (
          <>
            <div className="at-step" id="at-terms-label">{t('archive.pick')}</div>
            <div className="at-terms" role="radiogroup" aria-labelledby="at-terms-label">
              {options.map((o, i) => (
                <button
                  key={o.key}
                  type="button"
                  role="radio"
                  aria-checked={o.key === key}
                  tabIndex={o.key === key || (!key && i === 0) ? 0 : -1}
                  className="at-term"
                  onClick={() => pick(o)}
                  onKeyDown={(e) => onKeyDown(e, i)}
                >
                  {Array.from({ length: o.depth }, (_, d) => <span key={d} className="at-rail" style={{ width: 10 }} />)}
                  <span className="at-term-name">{o.name ? <bdi>{o.name}</bdi> : '—'}</span>
                  <span className="at-level">{t(`tt.level.${o.level}`)}</span>
                </button>
              ))}
            </div>

            {option && (
              <>
                <div className="at-step" id="at-courses-label">{t('archive.courses')}</div>
                {active.length === 0 ? (
                  <div className="at-empty">{t('archive.noCourses')}</div>
                ) : (
                  <div className="at-courses" role="group" aria-labelledby="at-courses-label">
                    {active.map((c) => {
                      const tag = [c.semester, c.schoolYear].filter(Boolean).map(iso).join(' · ');
                      return (
                        <label key={c.id} className="at-course">
                          <input type="checkbox" checked={ticked.has(c.id)} onChange={() => toggle(c.id)} />
                          <span className="at-pip" style={{ background: c.color || 'var(--muted2)' }} />
                          <span className="at-cname">{c.name}</span>
                          {tag && <bdi className="at-ctag">{tag}</bdi>}
                        </label>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </>
        )}

        <p className="at-note at-work" role="status">{work}</p>

        <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
          <button
            className="btn"
            disabled={!option || count === 0}
            onClick={() => onArchive(option, chosen)}
          >
            {option ? t('archive.confirm', { count }) : t('archive.archiveTerm')}
          </button>
          <button className="btn-outline" onClick={onClose}>{t('common.cancel')}</button>
        </div>
      </div>
    </div>
  );
}
