// StudyDesk#598: how long someone was away, measured on this device only.
// Nothing is sent and no missed days are counted: the only answer is whether
// today is the day they came back after two weeks or more.
import { addDays, toLocalISO } from './dates.js';

const KEY = 'studydesk-last-visit';
// Installs from before this one know their last day only if app opens are on
// (appOpens.js). It must be read before today's open is written there.
const OPENS_KEY = 'studydesk.lastAppOpen';
export const AWAY_DAYS = 14;

const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');

/** Note today's visit, once a day. True on the day they came back. */
export function noteVisit(today = toLocalISO(new Date())) {
  try {
    let m = null;
    try { m = JSON.parse(localStorage.getItem(KEY)); } catch { /* unreadable: as if never here */ }
    if (m?.on === today) return m.back === true;
    const last = isDay(m?.on) ? m.on : localStorage.getItem(OPENS_KEY);
    const back = isDay(last) && today >= addDays(last, AWAY_DAYS);
    localStorage.setItem(KEY, JSON.stringify({ on: today, back }));
    return back;
  } catch { return false; } // private mode: nobody is welcomed back
}

/** The welcome has been answered; it does not come again today. */
export function endWelcome(today = toLocalISO(new Date())) {
  try { localStorage.setItem(KEY, JSON.stringify({ on: today, back: false })); } catch { /* private mode */ }
}
