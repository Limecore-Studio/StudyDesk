// StudyDesk#605 — said in place of an empty page when every course is archived.
import { useTranslation } from 'react-i18next';
import '../../i18n/archiveStrings.js'; // archive.* (loaded on demand)
import '../../lib/kit/kit.css';
import './archived.css';

/** `onShow` opens the archived courses; `children` are further actions. */
export default function ArchivedNotice({ onShow, children }) {
  const { t } = useTranslation();
  return (
    <div className="arc-card">
      <h2 className="arc-title">{t('archive.allTitle')}</h2>
      <p className="arc-body">{t('archive.allBody')}</p>
      <div className="arc-actions">
        <button type="button" className="kit-btn kit-btn--primary" onClick={onShow}>{t('archive.restoreCourses')}</button>
        {children}
      </div>
    </div>
  );
}
