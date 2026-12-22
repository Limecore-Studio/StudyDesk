// limecore#136 (v1.23) — delete-account's request logic, with every outside
// call injected so the unit test runs it under Node (test/deleteAccountHandler
// .test.mjs). index.ts is only the Deno wiring.
//
// CTO decision 2026-12-04 (limecore#136): **no request erases at once.** A
// fresh sign-in can't prove the account holder (NCC's suite-session mints
// magic-link sign-ins from a bearer token, and a token can set a password and
// sign in with it), so there is no fast path for a stolen token to reach.
//
//   User path    POST { confirm: true } with the user's own token. Records
//                pending_deletions(erase_after = now + 7 days), emails a
//                plain notice with no link, and returns
//                { scheduled: true, erase_after }. Every app version sends
//                this same body; old ones treat the 2xx as before (wipe
//                locally, sign out). A second request while one is pending
//                keeps the first date and sends no second email.
//   Worker path  POST with `x-erasure-secret`, from the daily pg_cron job
//                (migration 20261204_pending_deletions.sql). The secret is
//                checked against Vault by a service-role-only RPC. Re-reads
//                each due row at run time and runs the full erase
//                (userFiles.js eraseAccount). Idempotent: a cancelled row is
//                skipped, an erased user's row goes with the cascade, and a
//                failed erase leaves its row for the next run.
//
// Cancelling is done in the apps: RLS lets a user delete their own row.

export const GRACE_DAYS = 7;
// Per worker run. Each erase walks Storage and deletes the auth user; 25
// stays well inside an Edge Function's wall-clock limit. Any rest is erased on
// the next run (the response says how many are left).
export const WORKER_BATCH = 25;
// limecore#150: asking and cancelling in a loop made a new row, and so a new
// email, every round, and used up the sending quota that sign-up mail shares.
export const NOTICES_PER_DAY = 3;

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

/**
 * @param {Request} req
 * @param {{
 *   configured: boolean,
 *   now: () => Date,
 *   getUser: (token: string) => Promise<{ id: string, email: string|null } | null>,
 *   schedule: (userId: string, eraseAfter: string) =>
 *     Promise<{ erase_after: string, created: boolean } | null>,
 *   noticeAllowed: (userId: string, limit: number) => Promise<boolean>,
 *   sendNotice: (to: string, requestedAt: Date, eraseAfter: Date) => Promise<boolean>,
 *   workerSecretOk: (secret: string) => Promise<boolean>,
 *   dueUserIds: (nowIso: string, limit: number) => Promise<string[] | null>,
 *   stillDue: (userId: string, nowIso: string) => Promise<boolean | null>,
 *   erase: (userId: string) => Promise<{ ok: boolean }>,
 *   log?: { log: Function, error: Function },
 * }} deps
 */
export async function handle(req, deps) {
  const log = deps.log ?? console;
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!deps.configured) return json({ error: 'Server misconfigured' }, 500);

  const secret = req.headers.get('x-erasure-secret');
  if (secret !== null) return runWorker(secret, deps, log);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Missing authorization' }, 401);

  // The user is taken from their own token, resolved by Auth (a forged or
  // expired token resolves to nobody). Nothing in the body names a user.
  const user = await deps.getUser(token);
  if (!user) return json({ error: 'Invalid or expired session' }, 401);

  // A stray POST must not schedule anything: the UI double-confirms, this is
  // the backstop. Any other field (an old `v`, say) is ignored.
  let body = null;
  try { body = await req.json(); } catch { body = null; }
  if (body?.confirm !== true) return json({ error: 'Missing confirmation' }, 400);

  const requestedAt = deps.now();
  const eraseAfter = new Date(requestedAt.getTime() + GRACE_DAYS * 86_400_000);
  const row = await deps.schedule(user.id, eraseAfter.toISOString());
  if (!row) return json({ error: 'Could not schedule deletion' }, 500);

  // Only a new request is announced; a repeat keeps the first date and the
  // first email. A failed send does not undo the request: it is logged (no
  // address in the log) and the deletion stays cancellable in every app.
  // Past the daily limit the request still stands, only the email is skipped:
  // the address has had NOTICES_PER_DAY of them today.
  if (row.created && user.email) {
    if (await deps.noticeAllowed(user.id, NOTICES_PER_DAY)) {
      const sent = await deps.sendNotice(user.email, requestedAt, new Date(row.erase_after));
      if (!sent) log.error('delete-account: notice email failed', { userId: user.id });
    } else {
      log.error('delete-account: notice skipped, daily limit reached', { userId: user.id });
    }
  }
  log.log('account deletion scheduled', { userId: user.id, eraseAfter: row.erase_after, repeat: !row.created });
  return json({ scheduled: true, erase_after: row.erase_after });
}

async function runWorker(secret, deps, log) {
  if (!secret || !(await deps.workerSecretOk(secret))) return json({ error: 'Forbidden' }, 403);
  const nowIso = deps.now().toISOString();
  const due = await deps.dueUserIds(nowIso, WORKER_BATCH + 1);
  if (!due) return json({ error: 'Could not read pending deletions' }, 500);

  let erased = 0, failed = 0, skipped = 0;
  for (const userId of due.slice(0, WORKER_BATCH)) {
    // Re-read at run time: a row cancelled since the list was read is not
    // erased. An unreadable row is left for the next run, never guessed at.
    const still = await deps.stillDue(userId, nowIso);
    if (still !== true) { skipped++; continue; }
    const res = await deps.erase(userId);
    if (res.ok) {
      erased++;
      // Proves an erasure happened without the address (see index.ts).
      log.log('account deleted', { userId, at: deps.now().toISOString(), via: 'scheduled' });
    } else {
      failed++;
    }
  }
  return json({ erased, failed, skipped, more: due.length > WORKER_BATCH });
}
