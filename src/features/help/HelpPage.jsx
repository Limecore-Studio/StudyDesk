import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { readTourStatus } from '../../lib/tour.js';
import '../../i18n/helpStrings.js'; // help.* (loaded on demand)

// StudyDesk#330 (v1.24) — "What can StudyDesk do?", opened from Settings →
// Help. One short entry per feature, each with an Open that goes straight to
// it, and the tour replay on top. Laid out like a book's contents page: the
// numbers are the order the tour visits, so the two read as one guide.
//
// `place` is a place App can go to (App.goFirstStep); `anchor` is a section
// further down Settings, for the features that live there. Entries say what
// a feature is for, not how to use every control: the screen does that.

const ENTRIES = [
  { id: 'list', place: 'list' },
  { id: 'calendar', place: 'calendar' },
  { id: 'timer', place: 'timer' },
  { id: 'notes', place: 'notes' },
  { id: 'grades', place: 'grades' },
  { id: 'timetable', place: 'timetable' },
  { id: 'counters', place: 'actions' },
  { id: 'feeds', anchor: 'sv2-feeds' },
  { id: 'computer', anchor: 'sv2-computer' },
];

const css = `
.hp{width:560px;}
.hp-intro{font-size:13px;color:var(--muted);line-height:1.55;margin:-6px 0 14px;}
.hp-tour{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 14px;border:1px solid var(--border);border-radius:8px;background:var(--surface2, var(--surface));margin-bottom:10px;}
.hp-tour-text{font-family:var(--font-display);font-size:15px;font-weight:600;}
.hp-list{list-style:none;margin:0;padding:0;}
.hp-item{display:grid;grid-template-columns:2.2em 1fr auto;align-items:baseline;gap:4px 12px;padding:12px 0;border-bottom:1px dashed var(--border);}
.hp-item:last-child{border-bottom:none;}
.hp-num{font-family:var(--font-mono);font-size:11px;color:var(--muted2);font-variant-numeric:tabular-nums;}
.hp-title{font-family:var(--font-display);font-size:16px;font-weight:600;color:var(--text);}
.hp-body{grid-column:2 / 3;font-size:13px;line-height:1.5;color:var(--muted);}
.hp-open{grid-row:1 / 3;grid-column:3;align-self:center;background:none;border:1px solid var(--border2, var(--border));color:var(--text);font-family:var(--font-mono);font-size:10px;letter-spacing:0.1em;text-transform:uppercase;padding:6px 10px;border-radius:4px;cursor:pointer;white-space:nowrap;}
.hp-open:hover{border-color:var(--text);}
.hp-open:focus-visible,.hp :focus-visible{outline:2px solid var(--text);outline-offset:2px;}
`;

export default function HelpPage({ go, onTour, onAnchor, onClose }) {
  const { t } = useTranslation();
  const closeRef = useRef(null);
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const open = (e) => {
    onClose();
    if (e.place) { go(e.place); return; }
    // A section further down Settings: Settings opens its page (#378).
    if (onAnchor) { onAnchor(e.anchor); return; }
    requestAnimationFrame(() => document.getElementById(e.anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const seen = readTourStatus() === 'done';

  // On <body>: Settings' page-turn wrapper is a stacking context, and an
  // overlay inside it sits under the sections that follow (as the date sheets
  // found, DateInputSheet.jsx).
  return createPortal(
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={t('help.whatCan')} onClick={onClose}>
      <style>{css}</style>
      <div className="modal hp" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">{t('help.whatCan')}</div>
        <p className="hp-intro">{t('help.pageIntro')}</p>
        <div className="hp-tour">
          <span className="hp-tour-text">{t('help.tourLabel')}</span>
          <button type="button" className="btn" onClick={() => { onClose(); onTour(); }}>
            {t(seen ? 'help.tourAgain' : 'help.tour')}
          </button>
        </div>
        <ol className="hp-list">
          {ENTRIES.map((e, i) => (
            <li key={e.id} className="hp-item">
              <span className="hp-num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
              <span className="hp-title">{t(`help.${e.id}Title`)}</span>
              <button
                type="button"
                className="hp-open"
                aria-label={`${t('help.open')}: ${t(`help.${e.id}Title`)}`}
                onClick={() => open(e)}
              >
                {t('help.open')} <span className="rtl-mirror" aria-hidden="true">→</span>
              </button>
              <span className="hp-body">{t(`help.${e.id}Body`)}</span>
            </li>
          ))}
        </ol>
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button type="button" className="btn-outline" ref={closeRef} onClick={onClose}>{t('common.close')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
