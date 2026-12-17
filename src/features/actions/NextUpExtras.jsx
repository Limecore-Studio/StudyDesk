// What sits under Next Up's lists, in one lazy chunk: the progress counters
// and, when nothing is due, the rest of today (E2b, v1.24: lessons and free
// windows, with the Calendar day panel's rows). One lazy import in
// ActionsView for both, because ActionsView is startup code and each extra
// lazy import there costs startup bytes.
import { lazy, Suspense } from 'react';
import CountersPanel from '../counters/CountersPanel.jsx';

const TodayDay = lazy(() => import('../calendar/DayRows.jsx'));

export default function NextUpExtras({ state, today }) {
  return (
    <>
      {today && <Suspense fallback={null}><TodayDay state={state} /></Suspense>}
      <CountersPanel state={state} />
    </>
  );
}
