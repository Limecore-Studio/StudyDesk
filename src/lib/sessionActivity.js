// StudyDesk#415 — what a logged session was. `activity` is null for study
// (every older row) or 'work': recorded and shown, but left out of study
// hours, stats, the heatmap and the streak. A value this version does not know
// is kept as it is and counts as study, as it would in an older version.
export const WORK = 'work';
export const isWork = (session) => session?.activity === WORK;
/** The sessions that count as study. */
export const studyOnly = (sessions) => (sessions || []).filter((s) => !isWork(s));
