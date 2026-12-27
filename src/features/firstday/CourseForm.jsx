// The first course: a name, and a colour that is already picked. Used by setup
// and by Next Up when there is no course at all (StudyDesk#569).
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import CoursePicker from '../../lib/CoursePicker.jsx';
import { COURSE_COLORS } from '../../lib/courseColors.js';
import { enterSubmit } from '../../lib/imeSubmit.js';
import { Field } from '../../lib/kit/Fields.jsx';
import { Icon } from '../../lib/kit/icons.jsx';
import '../../i18n/firstDayStrings.js'; // fd.*
import './firstday.css';

/** value: { name, color }; onSubmit gets it with the name trimmed. */
export default function CourseForm({ value, onChange, onSubmit, submitLabel, errorText, autoFocus }) {
  const { t } = useTranslation();
  const input = useRef(null);
  const colour = useRef(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  const submit = () => {
    const name = value.name.trim();
    if (name) { onSubmit({ ...value, name }); return; }
    setFailed(true);
    input.current?.focus();
  };
  const pick = (color) => {
    onChange({ ...value, color });
    // The system picker behind the wheel reports every change: it stays open.
    if (COURSE_COLORS.includes(color)) { setOpen(false); colour.current?.focus(); }
  };

  return (
    <div className="fd-form">
      <Field label={t('sdob.courseNameLabel')} error={failed ? errorText : null}>
        {(a) => (
          <div className="fd-namerow">
            <input {...a} ref={input} className="kit-input" type="text" autoComplete="off" autoFocus={autoFocus}
              placeholder={t('sdob.coursePlaceholder')} value={value.name}
              onChange={(e) => { setFailed(false); onChange({ ...value, name: e.target.value }); }} {...enterSubmit(submit)} />
            <button ref={colour} type="button" className="fd-color" aria-label={t('fd.color')} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              <span className="fd-color-dot" style={{ background: value.color }} aria-hidden="true" />
              <Icon name="chevDown" size={16} />
            </button>
          </div>
        )}
      </Field>
      {open && <CoursePicker value={value.color} onChange={pick} />}
      <button type="button" className="btn fd-main" onClick={submit}>{submitLabel}</button>
    </div>
  );
}
