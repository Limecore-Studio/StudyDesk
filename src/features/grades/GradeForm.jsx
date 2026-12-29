// StudyDesk#377 (v1.24 polish) — the add/edit grade form on the shared kit:
// a bottom sheet on a phone and a centred dialog on tablet and desktop, with
// the kit's validation (errors on blur and on submit, focus on the first),
// "Discard changes?" when closing dirty, and Delete at the end, asking first.
// The weight modes, the live weight rail and the named steps are unchanged
// from v1.14/v1.19; only the controls they sit in moved to the kit.

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormSheet } from '../../lib/kit/Overlay.jsx';
import { TextField, ChipGroup, Segmented } from '../../lib/kit/Fields.jsx';
import { PickerField, DateField } from '../../lib/kit/Pickers.jsx';
import { useKitForm } from '../../lib/kit/hooks.js';
import WeightBlocks from '../../lib/WeightBlocks.jsx';
import NumberInput from '../../lib/NumberInput.jsx';
import { parseDecimal } from '../../lib/numberText.js';
import {
  WEIGHT_MODES, DEFAULT_POINTS_TOTAL, preferredWeightMode, setPreferredWeightMode,
  toFactor, fromFactor, draftShare, keepUnknown,
} from '../../lib/gradeWeight.js';
import { toLocalISO } from '../../lib/dates.js';
import { scaleOf } from '../../lib/courseScale.js';
import '../../i18n/gradesStrings.js';
import '../../i18n/systemsStrings.js'; // sys.* (kinds, StudyDesk#412)

const ORDER = ['subjectId', 'grade', 'weight', 'pointsTotal', 'date'];
// StudyDesk#412: shown when the school system (or the default list) has kinds.
const NO_KIND = '';

export default function GradeForm({ mode, scale: accountScale, kindIds = [], subjects, archivedSubjects = [], allGrades = [], initial, isEdit, onSave, onDelete, onClose }) {
  const { t } = useTranslation();
  const everyCourse = [...subjects, ...archivedSubjects];
  const [wMode, setWMode] = useState(preferredWeightMode);

  const validate = (v) => {
    const e = {};
    // StudyDesk#225: the chosen course's own scale, else the account's.
    const { min, max } = scaleOf(everyCourse.find((c) => c.id === v.subjectId), accountScale);
    if (!v.subjectId) e.subjectId = t('gv2.pickCourse');
    const g = parseDecimal(v.grade);
    if (v.grade === '' || Number.isNaN(g)) e.grade = t('gv2.gradeNeeded');
    else if (g < min || g > max) e.grade = t('gv2.gradeRange', { min, max });
    if (toFactor(wMode, v.weight, v.pointsTotal) === null) e.weight = t('gv2.weightNeeded');
    return e;
  };

  const form = useKitForm({
    subjectId: initial.subjectId || everyCourse[0]?.id || '',
    grade: initial.grade != null ? String(initial.grade) : '',
    weight: (() => {
      const shown = fromFactor(preferredWeightMode(), initial.weight != null ? initial.weight : 1, DEFAULT_POINTS_TOTAL);
      return shown === null ? '1' : String(shown);
    })(),
    pointsTotal: String(DEFAULT_POINTS_TOTAL),
    kind: initial.kind || NO_KIND,
    date: initial.date || toLocalISO(new Date()),
  }, validate);
  const { values: v, set, blur, errors } = form;
  const course = everyCourse.find((c) => c.id === v.subjectId);
  const scale = scaleOf(course, accountScale);
  const custom = mode === 'custom' || !!course?.gradeScale;

  function switchMode(next) {
    const factor = toFactor(wMode, v.weight, v.pointsTotal);
    setWMode(next);
    setPreferredWeightMode(next);
    if (factor === null) return;
    const shown = fromFactor(next, factor, v.pointsTotal);
    if (shown !== null) set('weight', String(shown));
  }

  const factor = toFactor(wMode, v.weight, v.pointsTotal);
  const siblings = allGrades.filter((g) => g.subjectId === v.subjectId && g.id !== initial.id);
  const share = draftShare(factor, siblings, v.kind || null, course?.kindWeights, course?.termWeights, v.date);

  const courseOptions = [
    ...subjects.map((s) => ({ value: s.id, label: s.name })),
    ...archivedSubjects.map((s) => ({
      value: s.id,
      label: s.semester ? `${s.name} · ${s.semester}` : s.name,
      mark: t('gv.archivedGroup'),
    })),
  ];

  const gradeLabel = custom ? t('gv.fGradeCustom', { min: scale.min, max: scale.max })
    : mode === 'us' ? t('gv.fGradeUs') : t('gv.fGradeIb');
  const placeholder = custom ? `${scale.min}–${scale.max}` : mode === 'us' ? t('gv.phUs') : t('gv.phIb');

  function submit() {
    if (!form.submit(ORDER)) return false;
    onSave({
      subjectId: v.subjectId,
      grade: parseDecimal(v.grade),
      weight: factor === null ? 1 : factor,
      kind: keepUnknown(v.kind, initial.kind),
      date: v.date || null,
    });
    return true;
  }

  return (
    <FormSheet
      title={isEdit ? t('gv.mEdit') : t('gv.mAdd')}
      onClose={onClose}
      onSubmit={submit}
      submitLabel={isEdit ? t('gv2.saveGrade') : t('gv.bAdd')}
      dirty={form.dirty}
      deleteLabel={t('gv2.deleteGrade')}
      onDelete={isEdit ? onDelete : undefined}
      deleteConfirm={false}
    >
      <PickerField label={t('gv.fCourse')} value={v.subjectId} options={courseOptions}
        onChange={(x) => set('subjectId', x)} onBlur={() => blur('subjectId')} error={errors.subjectId} />
      {/* v1.19 (#178): a scale with named steps is entered by its names. The
          number field stays, for a value the steps do not name. */}
      {scale.steps && (
        <ChipGroup label={gradeLabel} value={v.grade === '' ? null : parseDecimal(v.grade)}
          options={scale.steps.map((s) => ({ value: s.value, label: s.label }))}
          onChange={(x) => set('grade', String(x))} />
      )}
      <TextField label={scale.steps ? t('gv2.orPoints') : gradeLabel}
        as={NumberInput} step="0.01" min={scale.min} max={scale.max} placeholder={placeholder}
        value={v.grade} onChange={(x) => set('grade', x)} onBlur={() => blur('grade')} error={errors.grade} />
      {kindIds.length > 0 && (
        <ChipGroup label={t('sys.fKind')} value={v.kind}
          options={[{ value: NO_KIND, label: t('sys.kindNone') },
            ...(v.kind && !kindIds.includes(v.kind) ? [v.kind, ...kindIds] : kindIds)
              .map((k) => ({ value: k, label: t(`sys.kind.${k}`, { defaultValue: k }) }))]}
          onChange={(x) => set('kind', x)} />
      )}
      <Segmented label={t('gv.fWeight')} value={wMode} onChange={switchMode}
        options={WEIGHT_MODES.map((m) => ({ value: m, label: t(`gv.wMode_${m}`) }))} />
      <TextField label={t(`gv.wMode_${wMode}`)} as={NumberInput} step="0.05" min="0"
        placeholder={t(`gv.phWeight_${wMode}`)} value={v.weight}
        onChange={(x) => set('weight', x)} onBlur={() => blur('weight')} error={errors.weight}
        helper={factor === 0 ? t('gv2.weightZero') : share === null ? t('gv.wShareUnknown') : t('gv.wShare', { pct: Math.round(share * 100) })} />
      {wMode === 'points' && (
        <TextField label={t('gv.wPointsTotal')} as={NumberInput} inputMode="numeric" step="1" min="1"
          value={v.pointsTotal} onChange={(x) => set('pointsTotal', x)} />
      )}
      {/* The same rail as the grade rows, live: the weight being typed is the
          one segment that moves against the course's other grades. */}
      {factor !== null && (
        <div className="gv2-form-rail" aria-hidden="true">
          <WeightBlocks items={[...siblings, { id: '__editing__', weight: factor }]} activeId="__editing__" />
        </div>
      )}
      <DateField label={t('gv.fDate')} value={v.date} onChange={(x) => set('date', x)} />
    </FormSheet>
  );
}
