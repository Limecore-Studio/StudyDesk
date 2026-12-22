// The Calendar day panel's lesson and free-window rows, shared with Next Up's
// "nothing due" day (E2b, v1.24): one look and one rule for both.
//
// The default export is that Next Up day. It lives in this file, not its own,
// so the Calendar and Next Up share ONE lazy chunk: every extra chunk name is
// startup bytes in the preload map.
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { fmtDuration } from '../../lib/units.js';
import { nextUpDay } from '../../lib/nextUpDay.js';
import { resolveWeekStart } from '../../lib/calendar.js';
import { liveBreaks } from '../../lib/breaks.js';
import { toLocalISO, formatLocale } from '../../lib/dates.js';
import { getBreaks, subscribeBreaks } from '../../lib/breakStore.js';
import { minutesClock } from '../../lib/minutesClock.js';
import '../../styles/calendar.css';


export function LessonRows({ lessons, t }) {
  if (!lessons.length) return null;
  return (
    <div className="cal-agenda-group">
      <div className="cal-agenda-rel">{t('tt.lessonsToday', { count: lessons.length })}</div>
      {lessons.map((l) => (
        <div key={l.id} className="cal-row is-lesson" style={{ '--row-color': l.color || 'var(--border2)' }}>
          <div className="cal-row-mark" aria-hidden="true" />
          <div className="cal-row-body">
            <div className="cal-row-title">{l.title || t('tt.lesson')}</div>
            <div className="cal-row-meta">
              <span>{minutesClock(l.startMin)}–{minutesClock(l.endMin)}</span>
              {l.room && <span>· {l.room}</span>}
              <span>· {l.termName}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Free windows; each is a button that plans a block when `onPlan` is given. */
export function FreeWindowRows({ gaps, onPlan, t }) {
  if (!gaps.length) return null;
  return (
    <div className="cal-agenda-group">
      <div className="cal-agenda-rel">{t('cal.freeWindows')}</div>
      {gaps.map((g) => {
        const inner = (
          <>
            <span className="cal-gap-time">{minutesClock(g.from)}</span>
            <span className="cal-gap-len">{t('cal.freeFor', { len: fmtDuration(g.to - g.from) })}</span>
            {onPlan && <span className="cal-gap-add" aria-hidden="true">+</span>}
          </>
        );
        return onPlan ? (
          <button key={`${g.from}-${g.to}`} type="button" className="cal-gap" title={t('cal.planNewTitle')} onClick={() => onPlan(g)}>
            {inner}
          </button>
        ) : (
          <div key={`${g.from}-${g.to}`} className="cal-gap">{inner}</div>
        );
      })}
    </div>
  );
}

export default function TodayDay({ state }) {
  const { t } = useTranslation();
  const breakList = useSyncExternalStore(subscribeBreaks, getBreaks);
  const now = new Date();
  const { lessons, gaps } = nextUpDay(state, toLocalISO(now), now.getHours() * 60 + now.getMinutes(),
    { breaks: liveBreaks(breakList), weekStart: resolveWeekStart(formatLocale()) });
  if (!lessons.length && !gaps.length) return null;
  return (
    <section className="nextup-today" aria-label={t('cal.today')}>
      <LessonRows lessons={lessons} t={t} />
      <FreeWindowRows gaps={gaps} t={t} />
    </section>
  );
}
