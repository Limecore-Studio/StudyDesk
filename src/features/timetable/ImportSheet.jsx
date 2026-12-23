// StudyDesk#414 — import lessons from a school timetable's iCalendar export
// (a file, or the student's own subscription link, e.g. WebUntis' "publish the
// calendar"). The reading and grouping is lib/timetableImport.js; this sheet
// picks the source, shows what was found, and writes timetable entries into
// the selected term. Never study sessions. No password is involved, and the
// link is used once and not stored.
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Sheet } from '../../lib/kit/Overlay.jsx';
import { lessonsFromIcs, planImport, importedIds, calendarProblem } from '../../lib/timetableImport.js';
import { fetchText, normaliseFeedUrl } from '../../lib/calendarFeed.js';
import { decodeIcs } from '../../lib/icsParse.js';
import { weekdayLabels } from '../../lib/calendar.js';
import { iso } from '../../lib/bidi.js';
import '../../i18n/ttImportStrings.js'; // tti.*

const MAX_FILE = 2 * 1024 * 1024;

// A fetch failure's code → the tti.err.* key that explains it.
const ERROR_KEYS = { cors: 'cors', forbidden: 'forbidden', 'not-found': 'forbidden' };
const errorKey = (code) => ERROR_KEYS[code] ?? 'failed';

// Why nothing was found, with the numbers (StudyDesk#428).
const dated = (s) => s.events - s.cancelled - s.allDay - s.unusable - s.unsupported;
const noneKey = (s) => (!s || s.events === 0 ? 'tti.noneEmpty' : s.outside > 0 && s.outside >= dated(s) ? 'tti.noneOutside' : 'tti.none');
const noneValues = (s) => ({ events: s?.events ?? 0, outside: s?.outside ?? 0, oneOff: s?.oneOff ?? 0, other: (s?.cancelled ?? 0) + (s?.allDay ?? 0) + (s?.unusable ?? 0) + (s?.unsupported ?? 0) });

export default function ImportSheet({ term, termStart, termEnd = null, weekStart = 1, courses, entries, userId, locale, onImport, onClose }) {
  const { t } = useTranslation();
  const fileRef = useRef(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [found, setFound] = useState(null); // lessonsFromIcs result + the plan
  const [remove, setRemove] = useState(() => new Set()); // lessons gone from the file, ticked by the user

  const days = useMemo(() => weekdayLabels(0, locale), [locale]); // index 0 = Sunday, like timetable_entries.weekday

  const read = async (text) => {
    const problem = calendarProblem(text, MAX_FILE);
    if (problem) { setFound(null); setError(problem); return; }
    const r = lessonsFromIcs(text, { termStart, termEnd, weekStart });
    // Nothing is planned (or offered for removal) from a file with no lessons.
    const plan = r.lessons.length
      ? await planImport({ lessons: r.lessons, termId: term.id, userId, courses, existing: entries, imported: importedIds(), partial: r.stats.tooMany })
      : null;
    setRemove(new Set());
    setFound({ ...r, plan });
    setError(r.lessons.length ? null : 'none');
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_FILE) { setFound(null); setError('failed'); return; }
    try { await read(decodeIcs(await file.arrayBuffer())); } catch { setFound(null); setError('failed'); }
  };

  const onUrl = async () => {
    const clean = normaliseFeedUrl(url);
    if (!clean) { setFound(null); setError('invalid'); return; }
    setBusy(true);
    try {
      await read(await fetchText(clean));
    } catch (e) {
      setFound(null);
      setError(errorKey(e?.code));
    } finally {
      setBusy(false);
      setUrl(''); // the link is a secret: never kept, not even in the field
    }
  };

  const toggle = (id) => setRemove((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const count = found?.lessons.length ?? 0;
  const s = found?.stats;
  const plan = found?.plan;
  const changes = plan ? plan.add.length + plan.update.length : 0;
  const acts = changes + remove.size;
  return (
    <Sheet title={t('tti.title')} onClose={onClose}
      actions={acts > 0
        ? <button type="button" className="kit-btn kit-btn--primary" onClick={() => onImport(plan, [...remove])}>{changes ? t('tti.do', { count: changes }) : t('tti.doRemove', { count: remove.size })}</button>
        : <button type="button" className="kit-btn kit-btn--text" onClick={onClose}>{t('common.close')}</button>}>
      <div className="tti">
        <p className="tti-note">{t('tti.intro')}</p>
        {/* StudyDesk#446: a button, so the keyboard reaches it. */}
        <button type="button" className="kit-btn tti-file" onClick={() => fileRef.current?.click()}>{t('tti.file')}</button>
        <input ref={fileRef} type="file" accept=".ics,text/calendar" onChange={onFile} hidden />
        <label className="tti-lbl">{t('tti.linkLabel')}
          <span className="tti-row">
            <input className="tti-in" type="url" dir="ltr" inputMode="url" autoComplete="off" spellCheck={false} value={url}
              onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
            <button type="button" className="kit-btn" disabled={busy || !url.trim()} onClick={onUrl} aria-busy={busy || undefined}>
              <span className="tti-swap"><span aria-hidden={busy}>{t('tti.read')}</span><span aria-hidden={!busy}>{t('tti.reading')}</span></span>
            </button>
          </span>
        </label>
        <p className="tti-note">{t('tti.privacy')}</p>
        {error && <p className="tti-err" role="alert">{error === 'none' ? t(noneKey(s), noneValues(s)) : t(`tti.err.${error}`)}</p>}
        {count > 0 && (
          <>
            <p className="tti-found">{t('tti.found', { count })} · {t('tti.into', { term: term.name })}</p>
            <ul className="tti-list">
              {found.lessons.map((l) => (
                <li key={l.key}>
                  <span className="tti-day">{days[l.weekday]}</span>
                  <span className="tti-time">{iso(`${l.startsAt}–${l.endsAt}`)}</span>
                  <span className="tti-title">{l.title}{l.room ? ` · ${l.room}` : ''}</span>
                  {l.weekParity ? <span className="tti-tag">{t(l.weekParity === 1 ? 'tti.odd' : 'tti.even')}</span> : null}
                  {plan?.byKey.get(l.key) === 'new' && <span className="tti-tag">{t('tti.tagNew')}</span>}
                  {plan?.byKey.get(l.key) === 'updated' && <span className="tti-tag">{t('tti.tagUpdated')}</span>}
                  {plan?.byKey.get(l.key) === 'same' && <span className="tti-tag">{t('tti.tagSame')}</span>}
                </li>
              ))}
            </ul>
            {s.tooMany && <p className="tti-note">{t('tti.tooMany', { count })}</p>}
            {changes === 0 && <p className="tti-note">{t('tti.upToDate')}</p>}
            {!termStart && found.lessons.some((l) => l.weekParity) && <p className="tti-note">{t('tti.parityNote')}</p>}
            {plan?.gone.length > 0 && (
              <fieldset className="tti-gone">
                <legend>{t('tti.goneTitle')}</legend>
                <p className="tti-note">{t('tti.goneNote')}</p>
                {plan.gone.map((e) => (
                  <label key={e.id} className="tti-gone-row">
                    <input type="checkbox" checked={remove.has(e.id)} onChange={() => toggle(e.id)} />
                    <span className="tti-day">{days[e.weekday]}</span>
                    <span className="tti-time">{iso(`${String(e.startsAt).slice(0, 5)}–${String(e.endsAt).slice(0, 5)}`)}</span>
                    <span className="tti-title">{e.title || courses.find((c) => c.id === e.subjectId)?.name}{e.room ? ` · ${e.room}` : ''}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <p className="tti-note">{t('tti.leftOut', { outside: s.outside, oneOff: s.oneOff, cancelled: s.cancelled, other: s.allDay + s.unusable + s.unsupported })}</p>
          </>
        )}
      </div>
    </Sheet>
  );
}
