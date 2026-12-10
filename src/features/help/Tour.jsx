import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TOUR_STEPS, tourReduce } from '../../lib/tour.js';
import '../../i18n/helpStrings.js'; // help.* (loaded on demand)

// StudyDesk#330 (v1.24) — the optional tour. Six stops over the main tabs; at
// each one the app itself goes to that tab, and a card at the bottom says what
// the tab is for and one thing to try there. The rules (offered once, never
// pushed on existing users, replayable from Settings → Help) are in
// lib/tour.js.
//
// A card over the real screen rather than a spotlight cut-out: nothing to
// measure or re-anchor when a theme, a language direction, a font size or the
// phone/desktop layout moves an element, and the screen it talks about is
// fully visible above it. Non-modal on purpose: the user can tap into the tab
// the card is describing. Esc closes it from anywhere; focus lands on Next.
//
// Loaded on demand from App, so none of it is in the startup bundle.

const css = `
.tour{position:fixed;inset-inline:0;bottom:calc(24px + var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)));z-index:120;display:flex;justify-content:center;padding-inline:max(12px, env(safe-area-inset-left, 0px)) max(12px, env(safe-area-inset-right, 0px));pointer-events:none;}
@media(max-width:768px){.tour{bottom:calc(66px + var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)));}}
.tour-card{pointer-events:auto;width:min(440px,100%);background:var(--surface);color:var(--text);border:1px solid var(--border2, var(--border));border-radius:10px;box-shadow:0 18px 48px rgba(0,0,0,0.22),0 2px 6px rgba(0,0,0,0.08);overflow:hidden;animation:tourIn 260ms var(--ease-settle, ease-out);}
@keyframes tourIn{from{opacity:0;transform:translateY(10px);}to{opacity:1;transform:none;}}
@media(prefers-reduced-motion:reduce){.tour-card{animation:none;}}
.tour-rail{display:flex;gap:3px;padding:12px 16px 0;}
.tour-tick{flex:1;height:3px;border-radius:2px;background:var(--border);transition:background 200ms;}
.tour-tick.on{background:var(--text);}
.tour-head{display:flex;align-items:flex-start;gap:14px;padding:14px 16px 0;}
.tour-num{font-family:var(--font-display);font-size:40px;line-height:0.9;font-weight:600;color:var(--muted2);font-variant-numeric:tabular-nums;letter-spacing:-0.02em;min-width:1.2em;}
.tour-titles{flex:1;min-width:0;}
.tour-kicker{font-family:var(--font-mono);font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:var(--muted2);}
.tour-title{font-family:var(--font-display);font-size:20px;font-weight:600;line-height:1.2;margin-top:4px;}
.tour-x{background:none;border:none;color:var(--muted);font-size:18px;line-height:1;padding:4px 6px;margin-block-start:-4px;margin-inline-end:-6px;cursor:pointer;border-radius:4px;}
.tour-x:hover{color:var(--text);}
.tour-body{padding:10px 16px 0;font-size:14px;line-height:1.55;color:var(--text);}
.tour-try{margin:12px 16px 0;padding-block:2px;padding-inline:12px 0;border-inline-start:2px solid var(--text);font-size:13px;line-height:1.5;color:var(--muted);}
.tour-try b{display:block;font-family:var(--font-mono);font-size:9px;letter-spacing:0.16em;text-transform:uppercase;color:var(--text);font-weight:600;margin-bottom:2px;}
.tour-note{padding:10px 16px 0;font-size:12px;color:var(--muted);}
.tour-foot{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:14px 16px 16px;}
.tour-foot .btn,.tour-foot .btn-outline{padding:9px 16px;}
.tour-card :focus-visible{outline:2px solid var(--text);outline-offset:2px;}
`;

export default function Tour({ go, onClose }) {
  const { t } = useTranslation();
  const [state, setState] = useState({ open: true, step: 0 });
  const primary = useRef(null);
  const total = TOUR_STEPS.length;
  const id = TOUR_STEPS[state.step];
  const last = state.step === total - 1;

  const act = (action) => {
    const next = tourReduce(state, action);
    if (!next.open) onClose();
    else setState(next);
  };
  // The app goes to the tab the card is about.
  useEffect(() => { go(id); primary.current?.focus({ preventScroll: true }); }, [id, go]);

  // Esc closes it from anywhere (the card is non-modal, so focus may be in the app).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); tourReduce(state, 'close'); onClose(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, onClose]);

  const title = t(`help.${id}Title`);
  return (
    <div className="tour">
      <style>{css}</style>
      <section className="tour-card" role="dialog" aria-modal="false" aria-label={t('help.tourLabel')} key={id}>
        <div className="tour-rail" aria-hidden="true">
          {TOUR_STEPS.map((s, i) => <span key={s} className={'tour-tick' + (i <= state.step ? ' on' : '')} />)}
        </div>
        <div className="tour-head">
          <div className="tour-num" aria-hidden="true">{String(state.step + 1).padStart(2, '0')}</div>
          <div className="tour-titles">
            <div className="tour-kicker">{t('help.stepOf', { n: state.step + 1, total })}</div>
            <h2 className="tour-title" aria-live="polite">{title}</h2>
          </div>
          <button type="button" className="tour-x" aria-label={t('help.close')} onClick={() => act('close')}>✕</button>
        </div>
        <p className="tour-body" style={{ margin: 0 }}>{t(`help.${id}Body`)}</p>
        <div className="tour-try"><b>{t('help.try')}</b>{t(`help.${id}Try`)}</div>
        {last && <div className="tour-note">{t('help.replayNote')}</div>}
        <div className="tour-foot">
          {state.step > 0 && (
            <button type="button" className="btn-outline" onClick={() => act('back')}>{t('help.back')}</button>
          )}
          <button type="button" className="btn" ref={primary} onClick={() => act('next')}>
            {last ? t('help.done') : <>{t('help.next')} <span className="rtl-mirror" aria-hidden="true">→</span></>}
          </button>
        </div>
      </section>
    </div>
  );
}
