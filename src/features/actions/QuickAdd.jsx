// #381: "Add manually" on Next Up, on the kit pickers. Its own lazy chunk so
// the pickers stay out of the startup bundle (check:bundle-size).
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { enterSubmit } from '../../lib/imeSubmit.js';
import { PickerField } from '../../lib/kit/Pickers.jsx';

const BUCKETS = ['today', 'this_week', 'later'];

export default function QuickAdd({ courses, onAdd }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [bucket, setBucket] = useState('today');
  const [course, setCourse] = useState('');
  const add = () => {
    if (!text.trim()) return;
    onAdd({ text: text.trim(), bucket, courseId: course || null });
    setText('');
  };
  return (
    <div className="quick-add-box">
      <div className="input-row">
        <input type="text" placeholder={t('av.act.whatToDo')} aria-label={t('av.act.whatToDo')} value={text}
          onChange={(e) => setText(e.target.value)} {...enterSubmit(add)} style={{ flex: 2 }} />
        <button className="btn" onClick={add}>{t('av.act.add')}</button>
      </div>
      <div className="quick-add-pickers">
        <PickerField label={t('ss.fWhen')} hideLabel value={bucket} onChange={setBucket}
          options={BUCKETS.map((b) => ({ value: b, label: t(`av.bucket.${b}`) }))} />
        {courses.length > 0 && (
          <PickerField label={t('ctr.course')} hideLabel value={course} onChange={setCourse}
            options={[{ value: '', label: t('av.act.noCourse') }, ...courses.map((c) => ({ value: c.id, label: c.name, mark: c.color }))]} />
        )}
      </div>
    </div>
  );
}
