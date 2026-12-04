// limecore#136 (v1.23) — "Your account will be deleted on Y. Cancel deletion."
//
// delete-account schedules every request 7 days out (CTO decision
// 2026-12-04), so a person whose session was used by someone else, or who
// changed their mind, needs a way back that a mail scanner cannot click. That
// is this banner, shown on sign-in and on each return to the app while a
// pending_deletions row exists for the user. Signing in alone does not cancel;
// the button does. It has no "later": it stays until cancelled or erased.
//
// Same margin note as the F-Droid and computer-apps notes (cards.css
// .upd-note), with the danger rule. Loaded on demand, with its strings.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import '../../i18n/deletionStrings.js';
import { cancelPendingDeletion, fetchPendingDeletion } from '../../lib/pendingDeletion.js';

// A return to the app re-checks at most this often.
const RECHECK_MS = 60_000;

export default function PendingDeletionBanner({ userId, showFlash }) {
  const { t, i18n } = useTranslation();
  const [eraseAfter, setEraseAfter] = useState(null);
  const [busy, setBusy] = useState(false);
  const lastCheck = useRef(0);

  const check = useCallback(async () => {
    lastCheck.current = Date.now();
    setEraseAfter(await fetchPendingDeletion(userId));
  }, [userId]);

  // On sign-in (a new user id) and on every return to the foreground.
  useEffect(() => {
    let alive = true;
    lastCheck.current = Date.now();
    fetchPendingDeletion(userId).then((at) => { if (alive) setEraseAfter(at); });
    const onVis = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheck.current > RECHECK_MS) void check();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; document.removeEventListener('visibilitychange', onVis); };
  }, [userId, check]);

  if (!eraseAfter) return null;

  const date = new Date(eraseAfter).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' });
  const onCancel = async () => {
    setBusy(true);
    const ok = await cancelPendingDeletion(userId);
    setBusy(false);
    if (ok) setEraseAfter(null);
    showFlash(t(ok ? 'deletion.cancelled' : 'deletion.cancelFailed'));
  };

  return (
    <aside className="upd-note upd-note--danger" role="alert" aria-label={t('deletion.bannerEyebrow')}>
      <div className="upd-note-eyebrow">{t('deletion.bannerEyebrow')}</div>
      <div className="upd-note-title">{t('deletion.bannerTitle', { date })}</div>
      <p className="upd-note-body">{t('deletion.bannerBody')}</p>
      <div className="upd-note-actions">
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>
          {busy ? t('deletion.cancelling') : t('deletion.cancel')}
        </button>
      </div>
    </aside>
  );
}
