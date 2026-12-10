import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { liveBreaks, breakProblem, breakLength } from '../../lib/breaks.js';
import { getBreaks, subscribeBreaks, saveBreak, deleteBreak, refreshBreaks } from '../../lib/breakStore.js';
import { flattenTerms } from '../../lib/timetable.js';
import { formatLocale, parseLocalDate } from '../../lib/dates.js';
import { enterSubmit } from '../../lib/imeSubmit.js';
import DateInput from '../../lib/DateInput.jsx';
import '../../i18n/breakStrings.js'; // breaks.* (loaded on demand)

// StudyDesk#365 (v1.24) — holidays and breaks, under the term outline they
// belong to. A break is a named date range, optionally filed under a school
// year, semester or period; what it changes elsewhere (Calendar band,
// attendance, streak) is in lib/breaks.js. Same ruled-outline vocabulary as
// the terms above it, so the two read as one list of "when school is on and
// when it is off".

function formatRange(from, to, locale) {
  const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const a = parseLocalDate(from);
  const b = parseLocalDate(to);
  try { return fmt.formatRange(a, b); } catch { return `${fmt.format(a)} – ${fmt.format(b)}`; }
}

const ERR = { name: 'breaks.errName', dates: 'breaks.errDates', order: 'breaks.errOrder', long: 'breaks.errLong' };

function BreakForm({ draft, terms, onClose, t }) {
  const [name, setName] = useState(draft.name || '');
  const [startDate, setStartDate] = useState(draft.startDate || '');
  const [endDate, setEndDate] = useState(draft.endDate || '');
  const [termId, setTermId] = useState(draft.termId || '');
  const [err, setErr] = useState('');
  const options = useMemo(() => flattenTerms(terms.filter((x) => !x.deletedAt)), [terms]);

  const submit = () => {
    const problem = breakProblem({ name, startDate, endDate });
    if (problem) { setErr(t(ERR[problem])); return; }
    void saveBreak({ id: draft.id, name, startDate, endDate, termId: termId || null });
    onClose();
  };
  const clear = () => setErr('');

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={t('breaks.title')} onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{draft.id ? draft.name : t('breaks.add')}</div>
        <div className="input-group">
          <div className="input-label">{t('breaks.name')}</div>
          <input
            type="text" value={name} autoFocus maxLength={80}
            onChange={(e) => { setName(e.target.value); clear(); }}
            placeholder={t('breaks.namePlaceholder')}
            {...enterSubmit(submit)}
          />
        </div>
        <div className="tt-form-row">
          <div className="input-group">
            <div className="input-label">{t('breaks.from')}</div>
            <DateInput type="date" value={startDate} onChange={(e) => {
              const v = e.target.value;
              setStartDate(v);
              // A new break usually ends after it starts: offer the same day
              // rather than an empty field the user has to scroll back from.
              if (!endDate || endDate < v) setEndDate(v);
              clear();
            }} />
          </div>
          <div className="input-group">
            <div className="input-label">{t('breaks.to')}</div>
            <DateInput type="date" value={endDate} onChange={(e) => { setEndDate(e.target.value); clear(); }} />
          </div>
        </div>
        {options.length > 0 && (
          <div className="input-group">
            <div className="input-label">{t('breaks.term')}</div>
            <select value={termId} onChange={(e) => setTermId(e.target.value)}>
              <option value="">{t('breaks.termNone')}</option>
              {options.map(({ term, depth }) => (
                <option key={term.id} value={term.id}>{' '.repeat(depth)}{term.name}</option>
              ))}
            </select>
          </div>
        )}
        {err && <div className="tt-error" role="alert">{err}</div>}
        <div className="plan-actions">
          <button className="btn" onClick={submit}>{t('common.save')}</button>
          <button className="btn-outline" onClick={onClose}>{t('common.cancel')}</button>
        </div>
      </div>
    </div>
  );
}

export default function BreaksPanel({ terms }) {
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
                  <span className="tt-term-dates" title={`${b.startDate} → ${b.endDate}`}>
                    {formatRange(b.startDate, b.endDate, locale)}
                    {termName(b.termId) && <> · <bdi>{termName(b.termId)}</bdi></>}
                  </span>
                </button>
                <span className="tt-term-actions">
                  <button type="button" onClick={() => setDraft(b)} title={t('common.edit')}>
                    <Pencil size={12} strokeWidth={1.75} />
                  </button>
                  <button type="button" className="danger" onClick={() => void deleteBreak(b.id)} title={t('common.delete')}>
                    <Trash2 size={12} strokeWidth={1.75} />
                  </button>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {draft && <BreakForm draft={draft} terms={terms} onClose={() => setDraft(null)} t={t} />}
    </div>
  );
}
