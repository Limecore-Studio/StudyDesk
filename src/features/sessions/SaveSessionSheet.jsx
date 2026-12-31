import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { analyseStudySession } from '../../lib/aiStudyDebrief.js';
import { AI_ERRORS } from '../../lib/aiProvider.js';
import { fmtTime } from '../../lib/dates.js';
import { enterSubmit } from '../../lib/imeSubmit.js';
import DateInput from '../../lib/DateInput.jsx';
import { TextField } from '../../lib/kit/Fields.jsx';
import { DateField, PickerField } from '../../lib/kit/Pickers.jsx';
import NumberInput from '../../lib/NumberInput.jsx';
import { parseWhole } from '../../lib/numberText.js';
import { WORK } from '../../lib/sessionActivity.js';
import WorkChoice from '../timer/WorkChoice.jsx';

// `datetime-local` reads and writes LOCAL wall-clock time with no zone, so it
// must never be fed or read through toISOString(). NCC 1.10.1 shipped exactly
// that bug: a 15:00 task reopened as 12:00 in UTC+3, and because the field also
// drove the next save, every edit walked the deadline further back. Build the
// local string by hand, and let `new Date('YYYY-MM-DDTHH:mm')` — which the spec
// defines as local when there is no Z — do the conversion on the way out.
function toLocalInput(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function SaveSessionSheet({ pending, courses, onSave, onClose, canDebrief = false }) {
  const { t } = useTranslation();
  // Focus labels are looked up per-rating via t('ss.focus{n}') (1–5); index 0 is unused.
  const focusLabel = (n) => (n >= 1 && n <= 5 ? t(`ss.focus${n}`) : '');
  // v1.13 Item 1b — pre-filled from the course chosen on the timer before the
  // block started. Previously always blank, so a user who had already said
  // "Physics" was asked again at the one moment they least want a form: the
  // sheet whose two silent `return`s were the 1.12.1 H1 defect. Still fully
  // editable — the pre-fill is a default, not a decision.
  const [subjectId, setSubjectId] = useState(pending?.subjectId || '');
  const [duration, setDuration] = useState(String(pending.durationMinutes));
  const [notes, setNotes] = useState(pending.task || '');
  // StudyDesk#415 — null (study) or 'work', from the timer's own choice.
  const [activity, setActivity] = useState(pending.activity || null);
  // 2d - a manually logged session needs its own when; a timer-driven one
  // already knows and shows it read-only, exactly as before.
  const editableWhen = pending.allowDateEdit === true;
  const [startedLocal, setStartedLocal] = useState(() => toLocalInput(pending.startedAt));
  // v1.12.1 — which field, if any, is blocking the save. An i18n key, not a
  // sentence: this component never holds user-facing prose.
  const [invalid, setInvalid] = useState(null);
  // v1.3 (BUG-22) — optional focus quality. null = skipped (the default).
  const [focus, setFocus] = useState(null);
  // StudyDesk#594: the second tap of a double tap on "Finish and save" lands on
  // this sheet, often beside it, where a tap closes it and drops the session.
  const [openedAt] = useState(() => Date.now());
  const swallowEarly = (e) => { if (Date.now() - openedAt < 500) { e.preventDefault(); e.stopPropagation(); } };
  // v1.4 — optional AI debrief. The user types what they covered; Gemini, on
  // the user's own key (v1.22, limecore#122), extracts structured fields. All
  // null when skipped. `debriefError` is why it failed, so it can be fixed.
  const [debriefText, setDebriefText] = useState('');
  const [analysing, setAnalysing] = useState(false);
  const [debrief, setDebrief] = useState(null);
  const [debriefError, setDebriefError] = useState(null);

  async function runAnalyse() {
    const t = debriefText.trim();
    if (!t || analysing) return;
    setAnalysing(true);
    setDebriefError(null);
    const result = await analyseStudySession(t);
    setAnalysing(false);
    if (result.ok) setDebrief(result.debrief);
    else setDebriefError(result.error);
  }

  // Every rejection here has to SAY something. Both guards below used to be a
  // bare `return`, which is what "Log a Past Session opens the dialog but does
  // not log" turned out to be: the sheet stayed open, the button did nothing,
  // and nothing anywhere said why.
  //
  // The empty `when` is not a hypothetical. `input[type=datetime-local]` reports
  // an INCOMPLETE value as the empty string — not a partial one — so the moment
  // a user clears a segment to retype the month, or backs out of Android's
  // second (time) picker after choosing a date, `startedLocal` is '' and
  // `new Date('')` is Invalid Date. The old code returned there, silently, on
  // the one screen whose entire purpose is entering a date by hand.
  //
  // Same shape as the OTP field in AuthGate: let the press land and name the
  // problem rather than swallowing the tap.
  // `startNext` (StudyDesk#273): save, then open the next block's start sheet.
  function submit(startNext = false) {
    const d = parseWhole(duration);
    if (!Number.isFinite(d) || d < 1 || d > 1440) { setInvalid('duration'); return; }
    let startedAt = pending.startedAt;
    if (editableWhen) {
      const parsed = startedLocal ? new Date(startedLocal) : new Date(NaN);   // no Z - parsed as local time
      if (isNaN(parsed.getTime())) { setInvalid('when'); return; }
      // A "past session" in the future is a typo, not a record.
      if (startedLocal > toLocalInput(new Date().toISOString())) { setInvalid('future'); return; }
      startedAt = parsed.toISOString();
    }
    setInvalid(null);
    onSave({
      subjectId: subjectId || null,
      durationMinutes: d,
      notes: notes.trim() || null,
      startedAt,
      focusRating: focus,
      activity,
      // Only attach AI fields when an analysis was actually produced.
      ...(debrief
        ? {
            aiDebriefRaw: debriefText.trim().slice(0, 1000),
            aiSubjectCovered: debrief.subjectCovered || null,
            aiComprehension: debrief.comprehension,
            aiConfusionFlags: debrief.confusionFlags.length ? debrief.confusionFlags : null,
            aiSessionSummary: debrief.sessionSummary || null,
          }
        : {}),
    }, startNext);
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" onClickCapture={swallowEarly} onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        {/* v1.15 Item 6 — a hand-logged session opened this sheet saying "Focus
            session finished", which is untrue and reads like the timer path is
            the only one. `editableWhen` is exactly the manual-entry case. */}
        <div className="modal-title">{editableWhen ? t('av.tm.logPast') : t('ss.title')}</div>
        <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 18 }}>
          {activity === WORK ? t('wk.hint') : editableWhen ? t('ss.introPast') : t('ss.intro')}
        </div>

        <div className="input-group">
          <PickerField label={t('ss.fCourse')} value={subjectId}
            options={[{value:'',label:t(activity === WORK ? 'av.tm.courseNone' : 'ss.generalStudy')},...courses.map((c)=>({value:c.id,label:c.name,mark:c.color}))]}
            onChange={setSubjectId} />
        </div>
        {/* The line under the title already says what Work means. */}
        <div className="input-group"><WorkChoice value={activity} onChange={setActivity} hint={false} /></div>

        {editableWhen && (
          <div className="modal-grid input-group" aria-live="polite">
            <DateField label={t('dtp.date')} value={startedLocal.slice(0, 10)} quick={false} max={toLocalInput(new Date().toISOString()).slice(0, 10)}
              onChange={(d) => { setStartedLocal(d + startedLocal.slice(10)); setInvalid(null); }} />
            <TextField as={DateInput} type="time" label={t('dtp.time')} value={startedLocal.slice(11)}
              error={invalid === 'when' ? t('ss.errWhen') : invalid === 'future' ? t('ss.errFuture') : undefined}
              onChange={(v) => { setStartedLocal(startedLocal.slice(0, 11) + v); setInvalid(null); }} />
          </div>
        )}
        <div className="modal-grid">
          <div className="input-group">
            <div className="input-label">{t('ss.fDuration')}</div>
            <NumberInput
              inputMode="numeric"
              min="1"
              max="1440"
              value={duration}
              aria-invalid={invalid === 'duration' || undefined}
              onChange={(e) => { setDuration(e.target.value); setInvalid(null); }}
            />
          </div>
          {!editableWhen && (
            <div className="input-group">
              <div className="input-label">{t('ss.fStarted')}</div>
              <input
                type="text"
                readOnly
                value={fmtTime(pending.startedAt)}
                style={{ background: 'var(--surface2)' }}
              />
            </div>
          )}
        </div>

        <div className="input-group">
          <div className="input-label">{t('ss.fNotes')}</div>
          <input type="text" placeholder={t('ss.phNotes')} value={notes} onChange={(e) => setNotes(e.target.value)} {...enterSubmit(() => submit())} autoFocus />
        </div>

        <div className="input-group">
          <div className="input-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <span>{t('ss.fFocus')}</span>
            {focus != null && (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--muted)', letterSpacing: '0.04em' }}>
                {focusLabel(focus)}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {[1, 2, 3, 4, 5].map((n) => {
              const active = focus === n;
              return (
                <button
                  key={n}
                  type="button"
                  aria-label={`${focusLabel(n)} (${n}/5)`}
                  aria-pressed={active}
                  onClick={() => setFocus(active ? null : n)}
                  style={{
                    flex: 1,
                    padding: '9px 0',
                    fontFamily: 'var(--font-display)',
                    fontSize: 15,
                    fontWeight: 600,
                    cursor: 'pointer',
                    borderRadius: 8,
                    border: active ? '1px solid var(--text)' : '1px solid var(--border2)',
                    background: active ? 'var(--text)' : 'transparent',
                    color: active ? 'var(--bg)' : 'var(--muted)',
                    transition: 'all 120ms var(--ease-page-turn, ease)',
                  }}
                >
                  {n}
                </button>
              );
            })}
          </div>
        </div>

        {canDebrief && (
          <div className="input-group">
            <div className="input-label">{t('ss.fCover')}</div>
            {debrief ? (
              <div
                style={{
                  border: '1px solid var(--border2)',
                  borderRadius: 8,
                  padding: '10px 12px',
                  fontSize: 13,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                {debrief.subjectCovered && (
                  <div><strong>{t('ss.subject')}</strong> {debrief.subjectCovered}</div>
                )}
                {debrief.comprehension != null && (
                  <div>
                    <strong>{t('ss.comprehension')}</strong>{' '}
                    {'●'.repeat(debrief.comprehension) + '○'.repeat(5 - debrief.comprehension)} ({debrief.comprehension}/5)
                  </div>
                )}
                {debrief.confusionFlags.length > 0 && (
                  <div><strong>{t('ss.confusion')}</strong> {debrief.confusionFlags.join(', ')}</div>
                )}
                {debrief.sessionSummary && (
                  <div style={{ color: 'var(--muted)' }}>{debrief.sessionSummary}</div>
                )}
                <button
                  type="button"
                  className="btn-outline"
                  style={{ alignSelf: 'flex-start', marginTop: 2, fontSize: 12, padding: '4px 10px' }}
                  onClick={() => { setDebrief(null); setDebriefError(null); }}
                >
                  {t('ss.redo')}
                </button>
              </div>
            ) : (
              <>
                <textarea
                  rows={2}
                  placeholder={t('ss.phCover')}
                  value={debriefText}
                  onChange={(e) => setDebriefText(e.target.value)}
                  style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit', fontSize: 13 }}
                />
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
                  <button
                    type="button"
                    className="btn-outline"
                    style={{ fontSize: 12, padding: '6px 12px' }}
                    onClick={runAnalyse}
                    disabled={analysing || !debriefText.trim()}
                  >
                    {analysing ? t('ss.analysing') : t('ss.analyse')}
                  </button>
                  {debriefError && (
                    <span role="status" style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {AI_ERRORS.includes(debriefError) ? t(`ai.err.${debriefError}`) : t('ss.analyseFail')}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {invalid === 'duration' && (
          <div className="modal-error" role="alert">
            {t('ss.errDuration')}
          </div>
        )}

        {pending.next && (
          <div className="ss-next">
            <span>{t('timer.nextBlock', { title: pending.next.title, time: pending.next.time })}</span>
            <button type="button" className="btn-outline btn-sm" onClick={() => submit(true)}>{t('timer.startNow')}</button>
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          <button className="btn" onClick={() => submit()}>{t('ss.saveBtn')}</button>
          <button className="btn-outline" onClick={onClose}>{t('ss.discard')}</button>
        </div>
      </div>
    </div>
  );
}
