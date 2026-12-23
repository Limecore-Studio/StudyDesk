import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { liveBreaks, breakLength } from '../../lib/breaks.js';
import { breakProblems, messages } from '../../lib/formChecks.js';
import { getBreaks, subscribeBreaks, saveBreak, removeBreak, refreshBreaks } from '../../lib/breakStore.js';
import { flattenTerms } from '../../lib/timetable.js';
import { formatLocale, fmtDateRange } from '../../lib/dates.js';
import '../../i18n/breakStrings.js'; // breaks.* (loaded on demand)
import { iso } from '../../lib/bidi.js';
import { PickerField, DateField } from '../../lib/kit/Pickers.jsx';
import { TextField } from '../../lib/kit/Fields.jsx';
import { FormSheet } from '../../lib/kit/Overlay.jsx';
import { RowActions } from '../../lib/kit/Menu.jsx';
import { holdDelete } from '../../lib/heldDelete.js';
import { useKitForm } from '../../lib/kit/hooks.js';
import { useShellTier } from '../../lib/useShell.js';
import '../../i18n/planFormStrings.js';

// StudyDesk#365 (v1.24) — holidays and breaks, under the term outline they
// belong to. A break is a named date range, optionally filed under a school
// year, semester or period; what it changes elsewhere (Calendar band,
// attendance, streak) is in lib/breaks.js. Same ruled-outline vocabulary as
// the terms above it, so the two read as one list of "when school is on and
// when it is off".

const formatRange = fmtDateRange; // StudyDesk#376: moved to lib/dates.js

// StudyDesk#528: gone at once, sent when the undo window closes.
function deleteWithUndo(b, t) {
  const cut = removeBreak(b.id);
  if (cut) holdDelete({ title: t('done.deleted', { title: b.name }), name: b.name, ops: [['upsert_break', cut.entry]], onUndo: cut.undo });
}

function BreakForm({ draft, terms, onClose, onAdded, t }) {
  const tier = useShellTier();
  const options = useMemo(() => flattenTerms(terms.filter((x) => !x.deletedAt)), [terms]);
  const validate = useCallback((v) => messages(breakProblems(v), t), [t]);
  const form = useKitForm({
    name: draft.name || '', startDate: draft.startDate || '', endDate: draft.endDate || '', termId: draft.termId || '',
  }, validate);
  const { values: v, set, blur, errors } = form;

  const submit = () => {
    if (!form.submit(['name', 'startDate', 'endDate'])) return false;
    void saveBreak({ id: draft.id, name: v.name.trim(), startDate: v.startDate, endDate: v.endDate, termId: v.termId || null });
    if (!draft.id) onAdded();
    onClose();
    return true;
  };

  return (
    <FormSheet variant={tier === 'phone' ? 'full' : 'dialog'} title={t(draft.id ? 'pf.editBreak' : 'pf.newBreak')}
      onClose={onClose} onSubmit={submit} dirty={form.dirty} submitLabel={t('common.save')}
      onDelete={draft.id ? () => { onClose(); deleteWithUndo(draft, t); } : undefined} deleteConfirm={false}
      deleteLabel={t('common.delete')}>
      <TextField label={t('breaks.name')} placeholder={t('breaks.namePlaceholder')} maxLength={80} value={v.name}
        onChange={(x) => set('name', x)} onBlur={() => blur('name')} error={errors.name} />
      <DateField label={t('breaks.from')} value={v.startDate} quick={false} error={errors.startDate}
        onChange={(x) => {
          set('startDate', x);
          // A new break usually ends after it starts: offer the same day
          // rather than an empty field the user has to scroll back from.
          if (!v.endDate || v.endDate < x) set('endDate', x);
        }} />
      <DateField label={t('breaks.to')} value={v.endDate} quick={false} min={v.startDate || undefined} error={errors.endDate}
        onChange={(x) => set('endDate', x)} />
      {options.length > 0 && (
        <PickerField label={t('kit.optional', { label: t('breaks.term') })} value={v.termId}
          options={[{ value: '', label: t('breaks.termNone') }, ...options.map(({ term, depth }) => ({ value: term.id, label: '\u00a0\u00a0'.repeat(depth) + iso(term.name) }))]}
          onChange={(x) => set('termId', x)} />
      )}
    </FormSheet>
  );
}

export default function BreaksPanel({ terms, showFlash }) {
  const { t } = useTranslation();
  const locale = formatLocale();
  const all = useSyncExternalStore(subscribeBreaks, getBreaks);
  const list = useMemo(() => liveBreaks(all), [all]);
  const [draft, setDraft] = useState(null);
  // Another device's breaks, when signed in (a no-op as a guest or before
  // the table exists).
  useEffect(() => { refreshBreaks().catch(() => {}); }, []);
  const termName = (id) => terms.find((x) => x.id === id && !x.deletedAt)?.name;

  return (
    <div className="tt-breaks">
      <div className="section-label">
        {t('breaks.title')}
        <button className="btn btn-sm" style={{ marginInlineStart: 'auto' }} onClick={() => setDraft({})}>
          <Plus size={12} strokeWidth={2} aria-hidden="true" /> {t('breaks.add')}
        </button>
      </div>
      <div className="tt-hint">{t('breaks.note')}</div>
      {list.length === 0 ? (
        <div className="tt-hint tt-breaks-empty">{t('breaks.empty')}</div>
      ) : (
        <ul className="tt-roots">
          {list.map((b) => (
            <li key={b.id} className="tt-node">
              <div className="tt-term tt-break">
                <button type="button" className="tt-term-main" onClick={() => setDraft(b)}>
                  <span className="tt-term-level">{t('breaks.days', { count: breakLength(b) })}</span>
                  <span className="tt-term-name"><bdi>{b.name}</bdi></span>
                  <span className="tt-term-dates">
                    {formatRange(b.startDate, b.endDate, locale)}
                    {termName(b.termId) && <> · <bdi>{termName(b.termId)}</bdi></>}
                  </span>
                </button>
                <RowActions label={b.name} onEdit={() => setDraft(b)} onDelete={() => deleteWithUndo(b, t)} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {draft && <BreakForm draft={draft} terms={terms} onClose={() => setDraft(null)} onAdded={() => showFlash?.(t('pf.breakAdded'))} t={t} />}
    </div>
  );
}
