// StudyDesk#605 — the archived courses, with Restore. Plan leaves them out
// (#568), and with nowhere saying so they looked deleted.
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Sheet } from '../../lib/kit/Overlay.jsx';
import { archivedGroups, archivedGroupLabel } from '../../lib/termArchive.js';
import { restoreCourses } from '../../lib/restoreCourses.js';
import '../../i18n/archiveStrings.js'; // archive.* (loaded on demand)
import './archived.css';

export default function ArchivedSheet({ courses, dispatch, session, showFlash, onClose }) {
  const { t } = useTranslation();
  const groups = archivedGroups(courses);
  const all = groups.flatMap((g) => g.courses);
  // The last one restored leaves nothing to show.
  useEffect(() => { if (!all.length) onClose(); }, [all.length, onClose]);
  if (!all.length) return null;

  const restore = (list, said) => {
    restoreCourses(list, { dispatch, session });
    showFlash(said);
  };

  return (
    <Sheet title={t('archive.sheetTitle')} onClose={onClose}
      actions={(
        <>
          <button type="button" className="kit-btn kit-btn--text" onClick={onClose}>{t('common.close')}</button>
          {all.length > 1 && (
            <button type="button" className="kit-btn kit-btn--primary" onClick={() => restore(all, t('archive.restoredAll'))}>
              {t('archive.restoreAll')}
            </button>
          )}
        </>
      )}>
      <p className="arc-note">{t('archive.sheetNote')}</p>
      {groups.map((g) => (
        <section key={g.key}>
          <h3 className="arc-group"><bdi>{archivedGroupLabel(g, t)}</bdi></h3>
          <ul className="arc-list">
            {g.courses.map((c) => (
              <li key={c.id}>
                <span className="course-pip" style={{ background: c.color }} aria-hidden="true" />
                <span className="arc-name" dir="auto">{c.name}</span>
                <button type="button" className="kit-btn" aria-label={t('archive.restoreCourse', { name: c.name })}
                  onClick={() => restore([c], t('gv.restored', { name: c.name }))}>
                  {t('gv.restore')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Sheet>
  );
}
