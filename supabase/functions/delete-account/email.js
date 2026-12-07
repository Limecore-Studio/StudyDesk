// limecore#136 (v1.23) — the deletion notice. Plain text, NO links of any
// kind (CTO decision 2026-12-04): nothing in it can be clicked, so nothing a
// mail scanner prefetches can change the request, and a phished copy has no
// target to point at. Cancelling is done in the apps. English only, like every
// auth mail. The only values from outside are the two dates, formatted here.

const fmt = (d) =>
  d.toLocaleString('en-GB', {
    timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }) + ' UTC';

/** @returns {{ subject: string, text: string }} */
export function deletionNotice(requestedAt, eraseAfter) {
  const subject = 'Your Limecore account is scheduled for deletion';
  const text = [
    'Someone asked to delete your Limecore account on ' + fmt(requestedAt) + '.',
    '',
    'The account and everything in it (StudyDesk, Nexus Command Center and LimeLog)',
    'will be erased on ' + fmt(eraseAfter) + '.',
    '',
    'If that was you, there is nothing else to do.',
    '',
    "If it wasn't you, or you changed your mind: before that date, sign in to any",
    'Limecore app and tap "Cancel deletion" on the banner. Your account then stays',
    'as it is. Consider changing your password as well.',
    '',
    'This email contains no links. Limecore will never ask you to click one to',
    'keep or delete your account.',
    '',
    'Limecore',
  ].join('\n');
  return { subject, text };
}
