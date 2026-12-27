// The three course/assignment/exam modals — SD-6.
//
// Extracted verbatim from App.jsx, which held 12 components and ~380 lines of
// CSS in one 2,216-line file. The audit's complaint was concrete rather than
// aesthetic: the v1.8 assignment-type change and the RTL sweep both had to be
// made as careful edits to that single file because unrelated features were
// interleaved, and any merge touching two of them conflicted.
//
// These three are leaves — they take props and call back, hold no shared state,
// and reach nothing in App's closure — which is why they move without any
// rewiring. Their markup is unchanged. v1.19 (#158): the exam modal moved to
// AddExamModal.jsx so App can load it on demand. v1.24 polish (#381): the
// assignment and exam forms moved to PlanForms.jsx, on the shared kit.

import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import CoursePicker from '../../lib/CoursePicker.jsx';
import { haptic } from '../../lib/haptic.js';
import { FormSheet } from '../../lib/kit/Overlay.jsx';
import { Field, TextField } from '../../lib/kit/Fields.jsx';
import { useKitForm } from '../../lib/kit/hooks.js';
import NumberInput from '../../lib/NumberInput.jsx';
import { parseDecimal } from '../../lib/numberText.js';
import { useShellTier } from '../../lib/useShell.js';
import '../../i18n/planFormStrings.js';
import '../../i18n/askStrings.js'; // ask.*

export function EditCourseModal({ course, courses, onSave, onDelete, onClose }) {
  const { t } = useTranslation();
  const tier = useShellTier();
  // v1.5 — autocomplete options from previously-used period / school-year
  // values so free-text input stays consistent before the history view (5C).
  const allCourses = Object.values(courses||{});
  const periodOptions = [...new Set(allCourses.map(c=>c.semester).filter(Boolean))].sort();
  const yearOptions = [...new Set(allCourses.map(c=>c.schoolYear).filter(Boolean))].sort();
  const validate = useCallback((v) => (v.name.trim() ? {} : { name: t('pf.nameNeeded') }), [t]);
  const form = useKitForm({
    name: course.name || '',
    color: course.color,
    credits: course.credits != null ? String(course.credits) : '1',
    semester: course.semester || '',
    schoolYear: course.schoolYear || '',
  }, validate);
  const { values: v, set, blur, errors } = form;
  const submit = () => {
    if (!form.submit(['name'])) return false;
    const cr = parseDecimal(v.credits);
    onSave(v.name.trim(), v.color, isNaN(cr)||cr<0?1:cr, v.semester.trim()||null, v.schoolYear.trim()||null);
    return true;
  };
  // dir="auto": a value with no letters ("2026–27") falls back to LTR
  // instead of showing as "27–2026" in Arabic.
  // #381: on the kit FormSheet. Save and Cancel in the bottom bar, Delete
  // below the fields, asked once in a confirm dialog (it used to replace the
  // footer with an inline question).
  return (
    <FormSheet variant={tier === 'phone' ? 'full' : 'dialog'} title={t('course.edit')}
      onClose={onClose} onSubmit={submit} dirty={form.dirty} submitLabel={t('common.save')}
      deleteLabel={t('course.delete')}
      onDelete={() => { haptic.warning(); onDelete(); }}
      deleteConfirm={{ title: t('ask.deleteNamed', { name: course.name }), message: t('pf.deleteCourse'), confirmLabel: t('course.yesDelete') }}>
      <TextField label={t('course.name')} placeholder={t('course.namePlaceholder')} value={v.name} dir="auto"
        onChange={(x) => set('name', x)} onBlur={() => blur('name')} error={errors.name} />
      <TextField label={t('course.credits')} as={NumberInput} step="0.5" min="0"
        value={v.credits} onChange={(x) => set('credits', x)} />
      <TextField label={t('course.period')} placeholder={t('course.periodPlaceholder')} list="period-options" dir="auto"
        value={v.semester} onChange={(x) => set('semester', x)} />
      <datalist id="period-options">{periodOptions.map(p=><option key={p} value={p}/>)}</datalist>
      <TextField label={t('course.schoolYear')} placeholder={t('course.yearPlaceholder')} list="schoolyear-options" dir="auto"
        value={v.schoolYear} onChange={(x) => set('schoolYear', x)} />
      <datalist id="schoolyear-options">{yearOptions.map(y=><option key={y} value={y}/>)}</datalist>
      <Field label={t('course.color')} labelAs="div">
        <CoursePicker value={v.color} onChange={(x) => set('color', x)} />
      </Field>
    </FormSheet>
  );
}

// ── PlanView — unified planning surface (assignments + exams + courses) ────────

// #381: Add course on the kit, out of App.jsx (startup) into this lazy chunk.
// App still owns the colour so that adding several in a row steps through them.
export function AddCourseModal({ initialColor, onAdd, onClose }) {
  const { t } = useTranslation();
  const tier = useShellTier();
  const validate = useCallback((v) => (v.name.trim() ? {} : { name: t('pf.nameNeeded') }), [t]);
  const form = useKitForm({ name: '', color: initialColor }, validate);
  const { values: v, set, blur, errors } = form;
  const submit = () => {
    if (!form.submit(['name'])) return false;
    onAdd({ name: v.name.trim(), color: v.color });
    return true;
  };
  return (
    <FormSheet variant={tier === 'phone' ? 'full' : 'dialog'} title={t('av.md.addCourse')}
      onClose={onClose} onSubmit={submit} dirty={form.dirty} submitLabel={t('av.chrome.addCourse')}>
      <TextField label={t('course.name')} placeholder={t('course.namePlaceholder')} value={v.name} dir="auto" autoFocus
        onChange={(x) => set('name', x)} onBlur={() => blur('name')} error={errors.name} />
      <Field label={t('course.color')} labelAs="div">
        <CoursePicker value={v.color} onChange={(x) => set('color', x)} />
      </Field>
    </FormSheet>
  );
}
