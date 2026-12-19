// StudyDesk#414 — import lessons from a school timetable's iCalendar export
// (a file, or the student's own subscription link, e.g. WebUntis' "publish the
// calendar"). The reading and grouping is lib/timetableImport.js; this sheet
// picks the source, shows what was found, and writes timetable entries into
// the selected term. Never study sessions. No password is involved, and the
// link is used once and not stored.
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Sheet } from '../../lib/kit/Overlay.jsx';
import { lessonsFromIcs, planImport } from '../../lib/timetableImport.js';
import { fetchText, normaliseFeedUrl } from '../../lib/calendarFeed.js';
import { weekdayLabels } from '../../lib/calendar.js';
import '../../i18n/ttImportStrings.js'; // tti.*

const MAX_FILE = 2 * 1024 * 1024;

// A fetch failure's code → the tti.err.* key that explains it.
const ERROR_KEYS = { cors: 'cors', forbidden: 'forbidden', 'not-found': 'forbidden' };
const errorKey = (code) => ERROR_KEYS[code] ?? 'failed';

// Why nothing was found, with the numbers (StudyDesk#428).
const dated = (s) => s.events - s.cancelled - s.allDay - s.unusable - s.unsupported;
const noneKey = (s) => (!s || s.events === 0 ? 'tti.noneEmpty' : s.outside > 0 && s.outside >= dated(s) ? 'tti.noneOutside' : 'tti.none');
const noneValues = (s) => ({ events: s?.events ?? 0, outside: s?.outside ?? 0, oneOff: s?.oneOff ?? 0, other: (s?.cancelled ?? 0) + (s?.allDay ?? 0) + (s?.unusable ?? 0) + (s?.unsupported ?? 0) });

export default function ImportSheet({ term, termStart, termEnd = null, courses, existingIds, userId, locale, onImport, onClose }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [found, setFound] = useState(null); // lessonsFromIcs result

  const days = useMemo(() => weekdayLabels(0, locale), [locale]); // index 0 = Sunday, like timetable_entries.weekday

  const read = (text) => {
    const r = lessonsFromIcs(text, { termStart, termEnd });
    setFound(r);
    setError(r.lessons.length ? null : 'none');
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_FILE) { setFound(null); setError('failed'); return; }
    try { read(await file.text()); } catch { setFound(null); setError('failed'); }
  };

  const onUrl = async () => {
    const clean = normaliseFeedUrl(url);
    if (!clean) { setFound(null); setError('invalid'); return; }
    setBusy(true);
    try {
      read(await fetchText(clean));
    } catch (e) {
      setFound(null);
      setError(errorKey(e?.code));
    } finally {
      setBusy(false);
      setUrl(''); // the link is a secret: never kept, not even in the field
    }
  };

  const importNow = async () => {
    const rows = await planImport({ lessons: found.lessons, termId: term.id, userId, courses, existingIds });
    onImport(rows);
  };

  const count = found?.lessons.length ?? 0;
  const s = found?.stats;
  return (
    <Sheet title={t('tti.title')} onClose={onClose}
      actions={count > 0
        ? <button type="button" className="kit-btn" onClick={importNow}>{t('tti.do', { count })}</button>
        : <button type="button" className="kit-btn kit-btn--text" onClick={onClose}>{t('common.close')}</button>}>
      <div className="tti">
        <p className="tti-note">{t('tti.intro')}</p>
        <label className="kit-btn kit-btn--quiet tti-file">
          {t('tti.file')}
          <input type="file" accept=".ics,text/calendar" onChange={onFile} hidden />
        </label>
        <label className="tti-lbl">{t('tti.linkLabel')}
          <span className="tti-row">
            <input className="tti-in" type="url" inputMode="url" autoComplete="off" spellCheck={false} value={url}
              onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
            <button type="button" className="kit-btn kit-btn--quiet" disabled={busy || !url.trim()} onClick={onUrl}>{t('tti.read')}</button>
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
                  <span className="tti-time">{l.startsAt}–{l.endsAt}</span>
                  <span className="tti-title">{l.title}{l.room ? ` · ${l.room}` : ''}</span>
                  {l.weekParity ? <span className="tti-tag">{t(l.weekParity === 1 ? 'tti.odd' : 'tti.even')}</span> : null}
                </li>
              ))}
            </ul>
            <p className="tti-note">{t('tti.leftOut', { outside: s.outside, oneOff: s.oneOff, cancelled: s.cancelled, other: s.allDay + s.unusable + s.unsupported })}</p>
          </>
        )}
      </div>
    </Sheet>
  );
}
