// StudyDesk#381 (v1.24 polish, Plan list): a row's due date, read the way
// people say it. Within the coming week it is relative ("Today", "Tomorrow",
// "Fri"); further out it is a localised short date ("23 Jan"); past it is the
// shared overdue wording. Kept out of deadlines.js, which is startup code.
import { daysUntil } from './deadlines.js';
import { fmtDate, parseLocalDate, formatLocale } from './dates.js';

export function dueText(iso, t) {
  if (!iso) return '';
  const d = daysUntil(iso);
  if (d === null) return '';
  if (d < 0) return t('av.urgency.overdue', { n: -d });
  if (d === 0) return t('cal.today');
  if (d === 1) return t('cal.tomorrow');
  if (d < 7) return parseLocalDate(iso).toLocaleDateString(formatLocale(), { weekday: 'short' });
  return fmtDate(iso, t);
}
