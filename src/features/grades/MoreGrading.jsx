// StudyDesk#610 — the course settings hardly anyone uses, behind one row. The
// row is closed until asked for, and names the ones this course does use, so
// that nobody wonders why its average looks different. It only moves controls.
import { useTranslation } from 'react-i18next';
import { cleanKindWeights, cleanTermWeights } from '../../lib/courseAverage.js';
import { cleanCourseScale } from '../../lib/gradeScale.js';
import { iso } from '../../lib/bidi.js';
import { Icon } from '../../lib/kit/icons.jsx';
import '../../i18n/systemsStrings.js'; // sys.*
import '../../i18n/courseGradingStrings.js'; // cg.*

export default function MoreGrading({ course, children }) {
  const { t } = useTranslation();
  const used = [
    cleanKindWeights(course.kindWeights) && t('sys.wkTitle'),
    cleanTermWeights(course.termWeights) && t('cg.termsTitle'),
    cleanCourseScale(course.gradeScale) && t('settings.gradeScale'),
  ].filter(Boolean);
  return (
    <details className="gv2-more">
      <summary>
        <span className="gv2-more-text">
          <span className="gv2-ghead-label">{t('cg.more')}</span>
          {used.length > 0 && <span className="gv2-more-used">{t('cg.moreUsed', { list: used.map(iso).join(' · ') })}</span>}
        </span>
        <Icon name="chevDown" />
      </summary>
      {children}
    </details>
  );
}
