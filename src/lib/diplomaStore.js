// StudyDesk#413 — what a student has typed into the final-result calculator
// (half-year points, exam results, A-level grades, US course levels), per
// school system. Device-local on purpose: it is a calculator's scratch input,
// not synced data, so it needs no table. Listed in accountWipe's
// ACCOUNT_LOCAL_KEYS so another account does not inherit it.
export const DIPLOMA_KEY = 'sd-diploma';

function readAll() {
  try {
    const v = JSON.parse(localStorage.getItem(DIPLOMA_KEY) || 'null');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** The saved input for a system, or `fallback` when there is none. */
export function loadDiplomaInput(systemId, fallback) {
  const v = readAll()[systemId];
  return v && typeof v === 'object' ? { ...fallback, ...v } : fallback;
}

export function saveDiplomaInput(systemId, input) {
  try {
    localStorage.setItem(DIPLOMA_KEY, JSON.stringify({ ...readAll(), [systemId]: input }));
  } catch { /* private mode or full: the sheet still works for this visit */ }
}
