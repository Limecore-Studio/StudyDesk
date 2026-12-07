// StudyDesk#341 — numbers and units in the app's language.
//
// Views used to print `${(mins / 60).toFixed(1)}h`, `${n}m`, `${s}s`: an
// English unit and an English decimal point in every language ("1.5h" for a
// Finn, who writes "1,5 t"). Intl already knows each language's narrow unit
// and separator, so these helpers need no catalogue strings, which also keeps
// them out of the startup bundle budget (check:bundle-size).
//
// All of them use formatLocale() (dates.js), the same locale the dates use, so
// a number and the date beside it never disagree.
import { formatLocale } from './dates.js';

const cache = new Map();
function nf(key, opts) {
  const loc = formatLocale();
  const k = `${loc}|${key}`;
  let f = cache.get(k);
  if (!f) {
    try { f = new Intl.NumberFormat(loc, opts); } catch { f = new Intl.NumberFormat(undefined, opts); }
    cache.set(k, f);
  }
  return f;
}

/** A plain number with exactly `digits` decimals: 3.70 → "3,70" in Finnish. */
export function fmtNum(n, digits = 0) {
  return nf(`n${digits}`, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
}

/** A number with up to `digits` decimals, trailing zeros dropped: 2.5, 3. */
export function fmtNumTrim(n, digits = 2) {
  return nf(`t${digits}`, { maximumFractionDigits: digits }).format(n);
}

const unit = (u, n, digits = 0) =>
  nf(`${u}${digits}`, { style: 'unit', unit: u, unitDisplay: 'narrow', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);

/** Minutes as decimal hours: 90 → "1.5h" / "1,5t" / "1.5小时". */
export const fmtHours = (mins, digits = 1) => unit('hour', mins / 60, digits);

/** "25m" / "25min" / "25 Min.". */
export const fmtMins = (mins) => unit('minute', Math.round(mins));

/** "42s" / "42 Sek.". */
export const fmtSecs = (secs) => unit('second', Math.round(secs));

/** Minutes as whole hours and minutes: 95 → "1h 35m", 40 → "40m". */
export function fmtDuration(mins) {
  const m = Math.round(mins);
  const h = Math.floor(m / 60);
  if (h === 0) return fmtMins(m);
  return m % 60 ? `${unit('hour', h)} ${fmtMins(m % 60)}` : unit('hour', h);
}

/** A file or storage size: "340 kB", "1.2 MB" (unit names localised). */
export function fmtBytes(bytes) {
  if (bytes >= 1024 * 1024) {
    return nf('MB', { style: 'unit', unit: 'megabyte', unitDisplay: 'short', maximumFractionDigits: 1 }).format(bytes / (1024 * 1024));
  }
  return nf('kB', { style: 'unit', unit: 'kilobyte', unitDisplay: 'short', maximumFractionDigits: 0 }).format(Math.max(1, Math.round(bytes / 1024)));
}

/** "5d" / "5 pv." / "5 T.". */
export const fmtDays = (days) => unit('day', Math.round(days));
