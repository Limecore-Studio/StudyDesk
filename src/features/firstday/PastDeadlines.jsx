// StudyDesk#598: "3 past deadlines are still open", with one tap to tick them
// all or to look through them in Plan. On the day someone returns after two
// weeks or more it says "Welcome back" and stands first on the page.
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { haptic } from '../../lib/haptic.js';
import { Icon } from '../../lib/kit/icons.jsx';
import { endWelcome } from '../../lib/lastVisit.js';
import { askAnswered } from '../../lib/nextUpAsk.js';
import { hidePast, pastDeadlines } from '../../lib/pastDeadlines.js';

export default function PastDeadlines({ state, back, onGo, onExamBlocks }) {
  const { t } = useTranslation();
  const items = pastDeadlines(state);
  const count = items.length;
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const markAll = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    haptic.light();
    try { await onExamBlocks('markAllDone', { items }); } catch { /* nothing was ticked */ }
    working.current = false;
    setBusy(false);
  };
  const close = () => { hidePast(items); endWelcome(); askAnswered(); };
  const open = t('fd.past', { count });
  return (
    <div className={'fs-strip' + (back ? ' fd-top' : '')}>
      <div className="fs-card fd-past">
        <div className="fs-card-body">
          <div className="fs-card-title">{back ? t('fd.back') : open}</div>
          {back && <div className="fs-card-sub">{open}</div>}
        </div>
        <button type="button" className="kit-ic-btn" aria-label={t('common.close')} onClick={close}><Icon name="close" size={16} /></button>
        <div className="fs-card-actions">
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void markAll()}>{t('fd.pastDone', { count })}</button>
          <button type="button" className="fd-link" onClick={() => onGo?.('list')}>{t('fd.pastLook', { count })}</button>
        </div>
      </div>
    </div>
  );
}
