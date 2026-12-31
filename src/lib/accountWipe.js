// v1.18.1 (limecore#59 §1) — everything on this device that belongs to the
// signed-in account, apart from the reducer state (the caller dispatches
// RESET_AFTER_SIGNOUT; this module has no dispatch). One list, used by
// sign-out, account deletion and a different account signing in, so the three
// cannot drift apart again: calendar feeds were missed by all of them, and a
// feed's ICS address is a private capability URL whose poll then imported the
// previous account's deadlines into the next one.
import * as outbox from './outbox.js';
import { clearAvatarCache } from './profile.js';
import { markLocalDataReplaced } from './deviceOwner.js';
import { clearAiSettings } from './aiKey.js';

export const ACCOUNT_LOCAL_KEYS = [
  'studydesk-calendar-feeds',
  'studydesk-calendar-feed-items',
  // StudyDesk#506: the rows removing a feed deleted (lib/feedRevive.js).
  'studydesk-calendar-removed',
  'sd-timer',
  // v1.20 (StudyDesk#156): progress counters (lib/counterStore.js).
  'sd-counters',
  // v1.24 (StudyDesk#352): official GPA figures (lib/gpaOfficialStore.js).
  'sd-gpa-official',
  // v2 (StudyDesk#413): the final-result calculator's typed input.
  'sd-diploma',
  // v2 (StudyDesk#432): which timetable lessons came from an import.
  'sd-tt-imported',
  // v1.22 (limecore#113): the once-a-day app_opens guard is this account's;
  // left behind, the next account's first open that day was never recorded.
  'studydesk.lastAppOpen',
  // v1.22 (limecore#99): error-report consent is a person's, not a device's.
  'sd-error-reports',
  // v1.24 (StudyDesk#365): holidays and breaks (lib/breakStore.js).
  'sd-breaks',
  // StudyDesk#154: the exam planner's study hours (ExamPlannerSheet.jsx).
  'studydesk-exam-planner',
  // StudyDesk#598: which past deadlines Next Up no longer mentions.
  'studydesk-past-hidden',
  // v2 (StudyDesk#418): the supporter perks are gone and nothing writes the
  // cached entitlement any more, but a device that updates from an older
  // version still holds one. It is cleared on the next sign-out like the rest.
  'studydesk.entitlement',
];

export function wipeAccountLocalData() {
  outbox.clear();
  clearAvatarCache();
  // v1.22 (limecore#122): the AI key is this person's, and so is the consent
  // it carries (RESET_AFTER_SIGNOUT turns the switch off).
  void clearAiSettings();
  for (const k of ACCOUNT_LOCAL_KEYS) {
    try { localStorage.removeItem(k); } catch { /* private mode */ }
  }
  // v1.18.1 (StudyDesk#169): the stored copy of the reducer state goes now,
  // not when the caller's RESET_AFTER_SIGNOUT is persisted on the next
  // render. Another tab that reloads in between would read the previous
  // account's data back from it. Then other tabs are told their copy is gone;
  // last, so a tab that sees that also sees the data removed.
  try { localStorage.removeItem('studydesk-v1'); } catch { /* private mode */ }
  markLocalDataReplaced();
}
