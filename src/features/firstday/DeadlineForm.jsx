// One deadline: assignment or exam, a date, and a title if they like. Used by
// setup and by Next Up when nothing is due (StudyDesk#569).
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLocale, toLocalISO } from '../../lib/dates.js';
import { enterSubmit } from '../../lib/imeSubmit.js';
import { ChipGroup, Segmented, TextField } from '../../lib/kit/Fields.jsx';
import { Icon } from '../../lib/kit/icons.jsx';
import { DatePopup } from '../../lib/kit/Pickers.jsx';
import { fieldDate, quickDates } from '../../lib/kit/logic.js';
import { deadlineAction } from './draft.js';
import '../../i18n/firstDayStrings.js'; // fd.*
import './firstday.css';

/** value: { kind, date, title }; onSubmit gets the reducer action, without a course. */
export default function DeadlineForm({ value, onChange, onSubmit }) {
  const { t } = useTranslation();
  const box = useRef(null);
  const other = useRef(null);
  const [failed, setFailed] = useState(0); // presses without a date
  const [picking, setPicking] = useState(false);
  const today = toLocalISO(new Date());
  const quick = quickDates(today);
  const { kind, date, title } = value;
  const isQuick = quick.some((q) => q.value === date);
  const written = date ? fieldDate(date, formatLocale()) : '';
  const when = t(kind === 'exam' ? 'fd.whenExam' : 'fd.whenAssignment');
  const set = (patch) => onChange({ ...value, ...patch });
  const setDate = (iso) => { setFailed(0); set({ date: iso }); };

  const submit = () => {
    if (date) { onSubmit(deadlineAction(value, t)); return; }
    setFailed((n) => n + 1);
  };
  useEffect(() => {
    if (failed) box.current?.querySelector('.fd-when [role="radio"]')?.focus();
  }, [failed]);

  return (
    <div className="fd-form" ref={box}>
      <Segmented hideLabel label={t('av.md.type')} value={kind} onChange={(k) => set({ kind: k })}
        options={['assignment', 'exam'].map((k) => ({ value: k, label: t(`fd.${k}`) }))} />
      <div className="fd-when">
        {/* The day is always written out under the chips. The line keeps its
            height when it is empty, so nothing below it jumps. */}
        <ChipGroup label={when} plain value={isQuick ? date : null} onChange={setDate}
          options={quick.map((q) => ({ value: q.value, label: t('kit.' + q.id) }))}
          error={failed ? t('fd.dateErr') : null} helper={failed ? null : (isQuick && written) || '\u00a0'}
          after={(
            <button ref={other} type="button" className={'kit-chip' + (date && !isQuick ? ' fd-chip-on' : '')}
              aria-haspopup="dialog" aria-expanded={picking} onClick={() => setPicking(true)}>
              <Icon name="calendar" size={16} />{date && !isQuick ? written : t('kit.chooseDate')}
            </button>
          )} />
        {picking && <DatePopup label={when} value={date} onChange={setDate} onClose={() => setPicking(false)} anchorRef={other} quick={false} min={today} required />}
      </div>
      <TextField label={t('fd.what')} placeholder={t(kind === 'exam' ? 'av.md.examTitlePh' : 'av.md.titlePh')} autoComplete="off"
        value={title} onChange={(x) => set({ title: x })} {...enterSubmit(submit)} />
      <button type="button" className="btn fd-main" onClick={submit}>{t('fd.add')}</button>
    </div>
  );
}

/** The course a deadline is for: its dot and name. */
export function CourseLine({ course }) {
  return <div className="fd-course"><span className="fd-course-dot" style={{ background: course.color }} aria-hidden="true" /><bdi>{course.name}</bdi></div>;
}
