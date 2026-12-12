// StudyDesk#381 (v1.24 polish) — the add/edit assignment and exam forms on the
// shared kit: full screen on a phone and a centred dialog on tablet and
// desktop, with the kit's validation (errors on blur and on submit, focus on
// the first), "Discard changes?" when closing with changes, and the Cancel /
// Add bar pinned to the bottom. Both live in this one module so App loads them
// as one chunk: a module shared by two lazy chunks becomes a chunk of its own,
// and every chunk costs a line in the startup preload map.
//
// The data is unchanged: an assignment is title, course, type, due date and
// time, notes; an exam is title, course, date, one of four difficulty levels
// (which sets how early studying starts), notes. Repeat materialises one
// ordinary item per date (planRepeat.js), as it did in the modals this
// replaces (v1.19 #158 exams, v1.21 #203 assignments).

import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormSheet } from '../../lib/kit/Overlay.jsx';
import { TextField, ChipGroup, Segmented, Stepper } from '../../lib/kit/Fields.jsx';
import { PickerField, DateField, TimeField } from '../../lib/kit/Pickers.jsx';
import { useKitForm } from '../../lib/kit/hooks.js';
import { useShellTier } from '../../lib/useShell.js';
import { ASSIGN_TYPES, OTHER_ASSIGN_TYPE } from '../../lib/assignTypes.js';
import { LEVEL_DAYS, LEVEL_NAME, examLevel } from '../../lib/examDifficulty.js';
import { studyStartDate } from '../../lib/deadlines.js';
import { fmtDateFull } from '../../lib/dates.js';
import { fmtDays } from '../../lib/units.js';
import { REPEAT_WEEK_CHOICES, MAX_OCCURRENCES, repeatHorizon, occurrenceDates } from '../../lib/planRepeat.js';
import '../../i18n/planFormStrings.js';

const N_MIN = 2;
const N_MAX = REPEAT_WEEK_CHOICES[REPEAT_WEEK_CHOICES.length - 1];

const courseOptions = (courses) => courses.map((c) => ({ value: c.id, label: c.name, mark: c.color }));
const variantFor = (tier) => (tier === 'phone' ? 'full' : 'dialog');

/** Repeat: None / Every week / Every N weeks, with "Every" and "Until" when it repeats. */
function RepeatFields({ v, set, firstDate, terms, summaryKey }) {
  const { t } = useTranslation();
  const kind = v.repeat === 0 ? 'none' : v.repeat === 1 ? 'week' : 'n';
  const until = v.until && v.until >= firstDate ? v.until : (firstDate ? repeatHorizon(firstDate, terms) : '');
  const dates = firstDate && v.repeat ? occurrenceDates(firstDate, v.repeat, until) : [];
  return (
    <>
      <Segmented label={t('cal.planRepeat')} value={kind}
        options={[
          { value: 'none', label: t('cal.planRepeatNone') },
          { value: 'week', label: t('cm.everyWeek') },
          { value: 'n', label: t('pf.everyN') },
        ]}
        onChange={(k) => set('repeat', k === 'none' ? 0 : k === 'week' ? 1 : Math.max(N_MIN, v.repeat))} />
      {kind === 'n' && (
        <Stepper label={t('pf.weeksApart')} value={v.repeat} min={N_MIN} max={N_MAX}
          onChange={(n) => set('repeat', n)} />
      )}
      {kind !== 'none' && firstDate && (
        <DateField label={t('av.md.repeatUntil')} value={until} min={firstDate} quick={false}
          onChange={(x) => set('until', x)}
          helper={`${t(summaryKey, { count: dates.length, until: fmtDateFull(dates[dates.length - 1]) })}${dates.length >= MAX_OCCURRENCES ? ` ${t('cal.planRepeatCapped', { max: MAX_OCCURRENCES })}` : ''}`} />
      )}
    </>
  );
}

function repeatDates(v, firstDate, terms) {
  if (!firstDate || !v.repeat) return [firstDate];
  const until = v.until && v.until >= firstDate ? v.until : repeatHorizon(firstDate, terms);
  return occurrenceDates(firstDate, v.repeat, until);
}

/**
 * Add (onAdd gets { title, courseId, type, dueDate, dueTime, notes, dates }) or,
 * with `initial`, edit (onSave gets { title, dueDate, dueTime, notes }: what
 * EDIT_ASSIGNMENT has always changed; course and type stay as they are).
 */
export function AssignmentForm({ courses, activeCourse, terms, initial, onAdd, onSave, onClose }) {
  const { t } = useTranslation();
  const tier = useShellTier();
  const isEdit = !!initial;
  const validate = useCallback((v) => {
    const e = {};
    if (!v.title.trim()) e.title = t('pf.titleNeeded');
    if (!isEdit && !v.courseId) e.courseId = t('pf.courseNeeded');
    if (!isEdit && v.type === OTHER_ASSIGN_TYPE && !v.customType.trim()) e.customType = t('pf.typeNeeded');
    return e;
  }, [t, isEdit]);
  const form = useKitForm({
    title: initial?.title || '',
    courseId: activeCourse || courses[0]?.id || '',
    type: ASSIGN_TYPES[0],
    customType: '',
    dueDate: initial?.dueDate || '',
    dueTime: initial?.dueTime || '',
    notes: initial?.notes || '',
    repeat: 0,
    until: '',
  }, validate);
  const { values: v, set, blur, errors } = form;

  function submit() {
    if (!form.submit(['title', 'courseId', 'customType'])) return false;
    // A time with no day is not a deadline, so clearing the date clears it.
    const dueTime = v.dueDate ? v.dueTime : '';
    if (isEdit) { onSave({ title: v.title.trim(), dueDate: v.dueDate, dueTime, notes: v.notes }); return true; }
    const type = v.type === OTHER_ASSIGN_TYPE ? v.customType.trim() : v.type;
    onAdd({ title: v.title.trim(), courseId: v.courseId, type, dueDate: v.dueDate, dueTime, notes: v.notes, dates: repeatDates(v, v.dueDate, terms) });
    return true;
  }

  return (
    <FormSheet variant={variantFor(tier)} title={isEdit ? t('pf.editAssignment') : t('av.md.addAssignment')}
      onClose={onClose} onSubmit={submit} dirty={form.dirty}
      submitLabel={isEdit ? t('common.save') : t('av.md.addAssignment')}>
      <TextField label={t('av.md.title')} placeholder={t('av.md.titlePh')} value={v.title}
        onChange={(x) => set('title', x)} onBlur={() => blur('title')} error={errors.title} />
      {!isEdit && (
        <>
          <PickerField label={t('av.md.course')} value={v.courseId} options={courseOptions(courses)}
            onChange={(x) => set('courseId', x)} onBlur={() => blur('courseId')} error={errors.courseId} />
          <ChipGroup label={t('av.md.type')} value={v.type} onChange={(x) => set('type', x)}
            options={ASSIGN_TYPES.map((ty) => ({ value: ty, label: t(`av.assignType.${ty}`, { defaultValue: ty }) }))} />
          {v.type === OTHER_ASSIGN_TYPE && (
            <TextField label={t('av.md.type')} placeholder={t('av.md.typeCustomPh')} value={v.customType}
              onChange={(x) => set('customType', x)} onBlur={() => blur('customType')} error={errors.customType} />
          )}
        </>
      )}
      <DateField label={t('av.md.dueDateOpt')} value={v.dueDate} onChange={(x) => set('dueDate', x)} />
      {v.dueDate && (
        <>
          <TimeField label={t('av.md.dueTimeOpt')} value={v.dueTime} onChange={(x) => set('dueTime', x)} />
          <button type="button" className="kit-btn kit-btn--text" style={{ alignSelf: 'flex-start' }} onClick={() => { set('dueDate', ''); set('dueTime', ''); set('repeat', 0); }}>
            {t('pf.clearDate')}
          </button>
        </>
      )}
      {!isEdit && v.dueDate && <RepeatFields v={v} set={set} firstDate={v.dueDate} terms={terms} summaryKey="av.md.asgnRepeatSummary" />}
      <TextField multiline label={t('av.md.notesOpt')} placeholder={t('av.md.asgnNotesPh')} value={v.notes}
        onChange={(x) => set('notes', x)} />
    </FormSheet>
  );
}

/**
 * Add (onAdd gets { title, courseId, dueDate, difficulty, notes, dates }) or,
 * with `initial`, edit (onSave gets { title, courseId, dueDate, difficulty, notes }).
 */
export default function ExamForm({ courses, activeCourse, terms, initial, onAdd, onSave, onClose }) {
  const { t } = useTranslation();
  const tier = useShellTier();
  const isEdit = !!initial;
  const validate = useCallback((v) => {
    const e = {};
    if (!v.title.trim()) e.title = t('pf.titleNeeded');
    if (!v.courseId) e.courseId = t('pf.courseNeeded');
    if (!v.dueDate) e.dueDate = t('pf.dateNeeded');
    else if (v.studyStart > v.dueDate) e.studyStart = t('pf.startAfterExam');
    return e;
  }, [t]);
  const [initialCourse] = useState(() => initial?.courseId || activeCourse || courses[0]?.id || '');
  const form = useKitForm({
    title: initial?.title || '',
    courseId: initialCourse,
    dueDate: initial?.dueDate || '',
    // #389: the 1–5 level, the exam's time, and its own study start ('' =
    // from the level). Saved with the matching name for older builds.
    level: initial ? examLevel(initial) : 3,
    examTime: initial?.examTime || '',
    studyStart: initial?.studyStart || '',
    notes: initial?.notes || '',
    repeat: 0,
    until: '',
  }, validate);
  const { values: v, set, blur, errors } = form;

  function submit() {
    if (!form.submit(['title', 'courseId', 'dueDate', 'studyStart'])) return false;
    // A repeat has no one start date: each exam then starts by its level.
    const own = repeats ? '' : v.studyStart;
    const data = { title: v.title.trim(), courseId: v.courseId, dueDate: v.dueDate, examTime: v.examTime,
      level: v.level, difficulty: LEVEL_NAME[v.level], studyStart: own === derived ? '' : own, notes: v.notes };
    if (isEdit) onSave(data);
    else onAdd({ ...data, dates: repeatDates(v, v.dueDate, terms) });
    return true;
  }

  const derived = v.dueDate ? studyStartDate({ dueDate: v.dueDate, level: v.level }) : '';
  const repeats = !isEdit && v.repeat !== 0;
  return (
    <FormSheet variant={variantFor(tier)} title={isEdit ? t('pf.editExam') : t('av.md.addExam')}
      onClose={onClose} onSubmit={submit} dirty={form.dirty}
      submitLabel={isEdit ? t('common.save') : t('av.md.addExam')}>
      <TextField label={t('av.md.examSubject')} placeholder={t('av.md.examTitlePh')} value={v.title}
        onChange={(x) => set('title', x)} onBlur={() => blur('title')} error={errors.title} />
      <PickerField label={t('av.md.course')} value={v.courseId} options={courseOptions(courses)}
        onChange={(x) => set('courseId', x)} onBlur={() => blur('courseId')} error={errors.courseId} />
      <DateField label={t('av.md.examDate')} value={v.dueDate} quick={false}
        onChange={(x) => set('dueDate', x)} onBlur={() => blur('dueDate')} error={errors.dueDate} />
      {v.dueDate && <TimeField label={t('av.md.dueTimeOpt')} value={v.examTime} onChange={(x) => set('examTime', x)} />}
      {/* 1–5 sets how early studying starts (examDifficulty.js LEVEL_DAYS). */}
      <Stepper label={t('pf.difficulty15')} value={v.level} min={1} max={5} onChange={(n) => set('level', n)}
        helper={t('pf.leadTime', { days: fmtDays(LEVEL_DAYS[v.level]) })} />
      {v.dueDate && !repeats && (
        <DateField label={t('pf.startStudying')} value={v.studyStart || derived} max={v.dueDate} quick={false}
          onChange={(x) => set('studyStart', x === derived ? '' : x)} onBlur={() => blur('studyStart')} error={errors.studyStart}
          helper={v.studyStart ? undefined : t('pf.startFromLevel')} />
      )}
      {v.dueDate && !repeats && v.studyStart && (
        <button type="button" className="kit-btn kit-btn--text" style={{ alignSelf: 'flex-start' }} onClick={() => set('studyStart', '')}>{t('pf.useLevelDate')}</button>
      )}
      {!isEdit && v.dueDate && <RepeatFields v={v} set={set} firstDate={v.dueDate} terms={terms} summaryKey="av.md.examRepeatSummary" />}
      <TextField multiline label={t('av.md.notesOpt')} placeholder={t('av.md.examNotesPh')} value={v.notes}
        onChange={(x) => set('notes', x)} />
    </FormSheet>
  );
}
