import { useEffect, useMemo, useRef, useState } from 'react';
import { orderedCourses } from '../../lib/courseOrder.js';
import { useTranslation } from 'react-i18next';
import * as outbox from '../../lib/outbox.js';
import { holdDelete } from '../../lib/heldDelete.js';
import { fmtTime } from '../../lib/dates.js';
import { enterSubmit } from '../../lib/imeSubmit.js';
import { preferredDayStart, studyDayKey, todayStudyDayKey, dayKeyToDate } from '../../lib/studyDay.js';
import { fmtHours, fmtMins } from '../../lib/units.js';
import { ListRow } from '../../lib/kit/Menu.jsx';
import { SectionHeader } from '../../lib/kit/Layout.jsx';
import { Icon } from '../../lib/kit/icons.jsx';
import { PickerField } from '../../lib/kit/Pickers.jsx';
import NumberInput from '../../lib/NumberInput.jsx';
import '../../i18n/planFormStrings.js';
import { parseWhole } from '../../lib/numberText.js';
import { firstDays, PAGE_SIZE } from './pageDays.js';
import { isWork, studyOnly } from '../../lib/sessionActivity.js';
import WorkChoice, { WorkTag } from '../timer/WorkChoice.jsx';

const css = `
.sv-wrap{padding:16px 24px 80px;max-width:780px;margin:0 auto;}
.sv-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:24px;}
.sv-stat{background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:12px 14px;}
.sv-stat-label{font-size:11px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:4px;}
.sv-stat-value{font-size:22px;font-weight:600;font-family:var(--font-display);}
.sv-date-head{font-family:var(--font-mono);font-size:10px;letter-spacing:0.12em;color:var(--muted2);text-transform:uppercase;margin:18px 0 6px;}
.sv-date-head:first-child{margin-top:0;}
.sv-day{margin-bottom:8px;}
.sv-list{border:1px solid var(--border);border-radius:8px;background:var(--surface);}
.sv-list>div+div{border-top:1px solid var(--border);}
/* #381 (C5): one line — dot · course · start · focus · duration. */
.sv-row{display:flex;align-items:center;gap:10px;width:100%;min-width:0;font-size:14px;}
.sv-item-pip{width:8px;height:8px;border-radius:50%;flex-shrink:0;background:var(--border2);}
.sv-item-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;}
.sv-item-note{font-weight:400;color:var(--muted);}
.sv-item-ai{margin-inline-start:6px;font-family:var(--font-mono);font-size:9px;letter-spacing:0.08em;padding:1px 5px;border-radius:4px;border:1px solid var(--border2);color:var(--muted);vertical-align:middle;}
.sv-item-time,.sv-item-dur{font-family:var(--font-mono);font-size:12px;color:var(--muted);white-space:nowrap;flex-shrink:0;font-variant-numeric:tabular-nums lining-nums;}
.sv-item-dur{color:var(--text);min-width:3.5em;text-align:end;}
.sv-focus-num{display:none;font-family:var(--font-mono);font-size:12px;color:var(--muted);flex-shrink:0;}
@media (max-width:480px){.sv-wrap{padding-inline:16px;}.sv-stats{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:20px;}.sv-stat{padding:10px 12px;}.sv-stat-value{font-size:20px;}.sv-row{gap:8px;}.sv-row .sv-focus{display:none;}.sv-focus-num{display:inline;}}
.sv-focus{display:inline-flex;gap:3px;flex-shrink:0;}
.sv-focus-pip{width:5px;height:5px;border-radius:50%;background:var(--border2);}
.sv-focus-pip.on{background:var(--text);}
.sv-item-sum{font-size:12px;color:var(--muted);padding:0 12px 10px 30px;margin-top:-6px;}
/* Large text on a phone: the name gets the first line to itself rather than
   shrinking to a letter; time, focus and duration go under it. */
@media (max-width:360px){.sv-row{flex-wrap:wrap;row-gap:4px;column-gap:6px;}.sv-item-title{flex:1 1 calc(100% - 18px);}.sv-item-time{margin-inline-start:14px;}.sv-item-dur{margin-inline-start:auto;min-width:0;}}
.sv-empty-body{margin:0;font-size:13px;color:var(--muted);max-width:280px;}
.sv-focus-row{display:flex;gap:6px;}
.sv-focus-row button{flex:1;padding:9px 0;font-family:var(--font-display);font-size:15px;font-weight:600;cursor:pointer;border-radius:8px;border:1px solid var(--border2);background:transparent;color:var(--muted);transition:all 120ms var(--ease-page-turn,ease);}
.sv-focus-row button.on{border-color:var(--text);background:var(--text);color:var(--bg);}
`;

// #54 — `key` is a study-day key from lib/studyDay.js, and "today" here is the
// study day too. Before, the key was a UTC date and this compared it against a
// LOCAL today: west of Greenwich an evening session was keyed to tomorrow and
// then labelled with tomorrow's weekday, so the list showed a session dated in
// the future and skipped a day that had one.
function fmtDateHeader(key, dayStart, t, lang) {
  const d = dayKeyToDate(key);
  const today = dayKeyToDate(todayStudyDayKey(dayStart));
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(d, today)) return t('sv.todayHead');
  if (sameDay(d, yesterday)) return t('sv.yesterdayHead');
  return d.toLocaleDateString(lang || 'en', { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined }).toUpperCase();
}

export default function SessionsView({ state, dispatch, showFlash, session, onLogPast }) {
  const { t, i18n } = useTranslation();
  const lang = (i18n.language || 'en').split('-')[0];
  const sessions = useMemo(
    () => (state.studySessions || [])
      .filter((s) => !s.deletedAt)
      .sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || '')),
    [state.studySessions],
  );

  const dayStart = useMemo(() => preferredDayStart(), []);

  // Group by study day. Was `startedAt.slice(0, 10)` — the UTC date — which is
  // the wrong day for most of the world most evenings. See lib/studyDay.js.
  const grouped = useMemo(() => {
    const map = new Map();
    for (const s of sessions) {
      const key = studyDayKey(s.startedAt, dayStart) || 'unknown';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(s);
    }
    return Array.from(map.entries());
  }, [sessions, dayStart]);

  // Totals. StudyDesk#415: study only; work is listed and has its own total.
  const sum = (list) => list.reduce((a, s) => a + (Number(s.durationMinutes) || 0), 0);
  const study = studyOnly(sessions);
  const total = sum(study);
  const workTotal = sum(sessions) - total;
  const todayKey = todayStudyDayKey(dayStart);
  const todayTotal = sum(study.filter((s) => studyDayKey(s.startedAt, dayStart) === todayKey));
  // Last 7 days
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 6); cutoff.setHours(0, 0, 0, 0);
  const weekTotal = sum(study.filter((s) => s.startedAt && new Date(s.startedAt) >= cutoff));

  const [editing, setEditing] = useState(null);

  // StudyDesk#524: years of sessions are drawn a page at a time; the next one
  // comes when the end of the list is near.
  const [limit, setLimit] = useState(() => (typeof IntersectionObserver === 'undefined' ? Infinity : PAGE_SIZE));
  const shown = firstDays(grouped, limit);
  const hasMore = shown.length < grouped.length;
  const more = useRef(null);
  useEffect(() => {
    if (!hasMore) return undefined;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setLimit((n) => n + PAGE_SIZE);
    }, { rootMargin: '600px' });
    io.observe(more.current);
    return () => io.disconnect();
  }, [hasMore, limit]);

  // StudyDesk#267: deleted here at once, pushed after the undo window.
  function delSession(id) {
    const row = (state.studySessions || []).find((s) => s.id === id);
    dispatch({ type: 'DELETE_SESSION', id });
    if (!row) return;
    holdDelete({ title: t('sv.sessionDeleted'), ops: [['delete_session', { id }]], restore: { type: 'RESTORE_DELETED', list: 'studySessions', row } });
  }

  return (
    <>
      <style>{css}</style>
      <div className="sv-wrap">
        <div className="sv-stats">
          <div className="sv-stat"><div className="sv-stat-label">{t('sv.today')}</div><div className="sv-stat-value">{fmtHours(todayTotal)}</div></div>
          <div className="sv-stat"><div className="sv-stat-label">{t('sv.last7')}</div><div className="sv-stat-value">{fmtHours(weekTotal)}</div></div>
          <div className="sv-stat"><div className="sv-stat-label">{t('sv.allSessions')}</div><div className="sv-stat-value">{sessions.length}</div></div>
          <div className="sv-stat"><div className="sv-stat-label">{t('sv.allHours')}</div><div className="sv-stat-value">{fmtHours(total)}</div></div>
          {workTotal > 0 && <div className="sv-stat"><div className="sv-stat-label">{t('wk.total')}</div><div className="sv-stat-value">{fmtHours(workTotal)}</div></div>}
        </div>

        {/* v1.15 Item 6 (#51): manual entry sits with the list, where a missing
            session is noticed. #381 (C5): as the section header's add (B7). */}
        {sessions.length > 0 && (
          <SectionHeader label={t('settings.sessionsLbl')} addLabel={onLogPast ? t('av.tm.logPast') : undefined} onAdd={onLogPast} />
        )}

        {sessions.length === 0 && (
          <div className="kit-empty">
            <Icon name="clock" size={28} />
            <p className="kit-empty-text">{t('sv.emptyTitle')}</p>
            <p className="sv-empty-body">{t('sv.emptyBody')}</p>
            {onLogPast && <button type="button" className="kit-btn" onClick={onLogPast}>{t('av.tm.logPast')}</button>}
          </div>
        )}

        {shown.map(([dateKey, list]) => {
          const dayTotal = sum(studyOnly(list));
          const dayWork = sum(list) - dayTotal;
          return (
            <div key={dateKey} className="sv-day">
              <div className="sv-date-head">
                {fmtDateHeader(dateKey, dayStart, t, lang)}
                {(dayTotal > 0 || dayWork === 0) && ` · ${fmtHours(dayTotal)}`}
                {dayWork > 0 && ` · ${t('wk.work')} ${fmtHours(dayWork)}`}
              </div>
              <div className="sv-list">
              {list.map((s) => {
                const course = s.subjectId ? state.courses[s.subjectId] : null;
                const name = course?.name || s.notes || t(isWork(s) ? 'wk.work' : 'sv.generalStudy');
                return (
                  <div key={s.id}>
                    <ListRow label={name} onEdit={() => setEditing(s)} onDelete={() => delSession(s.id)}>
                      <span className="sv-row">
                        <span className="sv-item-pip" style={{ background: course?.color || 'var(--border2)' }} />
                        <span className="sv-item-title">
                          {name}
                          {course && s.notes && <span className="sv-item-note"> · {s.notes}</span>}
                          {s.aiSessionSummary && <span className="sv-item-ai" title={t('sv.aiBadge')}>AI</span>}
                        </span>
                        {isWork(s) && (course || s.notes) && <WorkTag />}
                        <span className="sv-item-time">{fmtTime(s.startedAt)}</span>
                        {s.focusRating != null && (
                          <span className="sv-focus" title={t('sv.focusTitle', { n: s.focusRating })} role="img" aria-label={t('sv.focusAria', { n: s.focusRating })}>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <span key={n} className={'sv-focus-pip' + (n <= s.focusRating ? ' on' : '')} />
                            ))}
                          </span>
                        )}
                        {/* Phones: the dots cost the course name its width, so "4/5". */}
                        {s.focusRating != null && <span className="sv-focus-num" aria-hidden="true">{s.focusRating}/5</span>}
                        <span className="sv-item-dur">{fmtMins(s.durationMinutes)}</span>
                      </span>
                    </ListRow>
                    {s.aiSessionSummary && (
                      <div className="sv-item-sum">
                        {s.aiSessionSummary}
                        {s.aiComprehension != null ? ` · ${s.aiComprehension}/5` : ''}
                      </div>
                    )}
                  </div>
                );
              })}
              </div>
            </div>
          );
        })}

        {hasMore && <div ref={more} aria-hidden="true" style={{ height: 1 }} />}

        {editing && (
          <SessionEditModal
            session={editing}
            courses={orderedCourses(state.courses)}
            onClose={() => setEditing(null)}
            onSave={(patch) => {
              dispatch({ type: 'EDIT_SESSION', id: editing.id, ...patch });
              setEditing(null);
              showFlash(t('sv.sessionUpdated'));
              if (session) outbox.enqueue('update_session', { id: editing.id, ...patch });
            }}
          />
        )}
      </div>
    </>
  );
}

function SessionEditModal({ session, courses, onClose, onSave }) {
  const { t } = useTranslation();
  const [subjectId, setSubjectId] = useState(session.subjectId || '');
  const [duration, setDuration] = useState(String(session.durationMinutes));
  const [notes, setNotes] = useState(session.notes || '');
  const [focus, setFocus] = useState(session.focusRating ?? null);
  const [activity, setActivity] = useState(session.activity ?? null);
  const [error, setError] = useState(null);

  function submit() {
    const d = parseWhole(duration);
    // StudyDesk#517: said, instead of nothing happening.
    if (!Number.isFinite(d) || d < 1) { setError('pf.wholeMinutes'); return; }
    if (d > 1440) { setError('pf.maxMinutes'); return; }
    onSave({
      subjectId: subjectId || null,
      durationMinutes: d,
      notes: notes.trim() || null,
      focusRating: focus,
      activity,
    });
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{t('sv.mEdit')}</div>
        <div className="input-group">
          <PickerField label={t('sv.fCourse')} value={subjectId}
            options={[{value:'',label:t(isWork({ activity }) ? 'av.tm.courseNone' : 'sv.generalStudy')},...courses.map((c)=>({value:c.id,label:c.name,mark:c.color}))]}
            onChange={setSubjectId} />
        </div>
        <div className="input-group"><WorkChoice value={activity} onChange={setActivity} /></div>
        <div className="input-group">
          <div className="input-label">{t('sv.fDuration')}</div>
          <NumberInput inputMode="numeric" min="1" max="1440" value={duration} aria-label={t('sv.fDuration')}
            aria-invalid={error ? true : undefined} onChange={(e) => { setDuration(e.target.value); setError(null); }} />
        </div>
        <div className="input-group">
          <div className="input-label">{t('sv.fNotes')}</div>
          <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} {...enterSubmit(submit)} />
        </div>
        <div className="input-group">
          <div className="input-label">{t('sv.fFocus')}</div>
          <div className="sv-focus-row">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                className={focus === n ? 'on' : ''}
                aria-pressed={focus === n}
                onClick={() => setFocus(focus === n ? null : n)}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        {error && <div className="modal-error" role="alert">{t(error)}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          <button className="btn" onClick={submit}>{t('common.save')}</button>
          <button className="btn-outline" onClick={onClose}>{t('common.cancel')}</button>
        </div>
      </div>
    </div>
  );
}
