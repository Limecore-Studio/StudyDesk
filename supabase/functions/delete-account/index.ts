// GDPR Article 17 — account erasure, scheduled (limecore#136, v1.23).
//
// The logic is handler.js (read that first); this file is only the Deno wiring.
// No request erases at once: a user request records a pending deletion 7 days
// out and emails a plain notice, and the daily pg_cron job (migration
// 20261204_pending_deletions.sql) calls the worker path to erase what is due.
//
// This exists as an Edge Function because deleting an auth user needs the
// service-role key, which must never reach a client bundle.
//
// Safety properties, in order of how badly they would go wrong if missing:
//
//   1. The user is taken from the caller's own token, resolved by Auth
//      (admin.auth.getUser), never from the body. There is no parameter that
//      names a user, so this cannot be aimed at somebody else's account.
//   2. Nothing a token can send erases at once; the 7 days are cancellable in
//      every app, and the notice email tells the holder of the address.
//   3. The worker path only runs with the shared secret that the migration
//      generated inside Vault (checked by erasure_worker_secret_ok, callable by
//      the service role only). Its value never leaves the database.
//   4. Everything downstream goes by `ON DELETE CASCADE` from auth.users;
//      Storage files and rate-limit rows are removed by eraseAccount
//      (userFiles.js), which is unchanged.
//
// Deploy:  supabase functions deploy delete-account --no-verify-jwt
//   `--no-verify-jwt` is REQUIRED for the worker: pg_cron calls it with the
//   Vault secret and no user JWT. It is not a weakening of the user path,
//   which resolves the token itself (property 1) and rejects anything else,
//   as suite-session and kofi-webhook do.
// Secrets: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by the
//   platform. RESEND_API_KEY (already set for kofi-alt-email) sends the notice;
//   without it requests are still scheduled and the failed send is logged.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { eraseAccount } from './userFiles.js';
import { handle } from './handler.js';
import { deletionNotice } from './email.js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? '';

// The sender the auth mails and kofi-alt-email use, so SPF/DKIM are verified.
const FROM = 'Limecore <auth@limecore.dev>';

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function sendNotice(to: string, requestedAt: Date, eraseAfter: Date): Promise<boolean> {
  if (!RESEND_API_KEY) {
    console.error('[delete-account] RESEND_API_KEY not set, notice not sent');
    return false;
  }
  const { subject, text } = deletionNotice(requestedAt, eraseAfter);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json' },
      // Text only: an HTML part is where a link could creep in.
      body: JSON.stringify({ from: FROM, to: [to], subject, text }),
    });
    if (!res.ok) console.error('[delete-account] Resend ' + res.status + ': ' + (await res.text()).slice(0, 300));
    return res.ok;
  } catch (e) {
    console.error('[delete-account] Resend unreachable: ' + (e instanceof Error ? e.message : String(e)));
    return false;
  }
}

Deno.serve((req: Request) =>
  handle(req, {
    configured: Boolean(SUPABASE_URL && SERVICE_ROLE_KEY),
    now: () => new Date(),
    getUser: async (token) => {
      const { data, error } = await admin.auth.getUser(token);
      return error || !data?.user ? null : { id: data.user.id, email: data.user.email ?? null };
    },
    // First request wins: a repeat keeps the first date (created: false).
    schedule: async (userId, eraseAfter) => {
      const ins = await admin
        .from('pending_deletions')
        .upsert({ user_id: userId, erase_after: eraseAfter }, { onConflict: 'user_id', ignoreDuplicates: true })
        .select('erase_after');
      if (ins.error) {
        console.error('[delete-account] schedule failed', { userId, message: ins.error.message });
        return null;
      }
      if (ins.data?.length) return { erase_after: ins.data[0].erase_after, created: true };
      const cur = await admin.from('pending_deletions').select('erase_after').eq('user_id', userId).maybeSingle();
      if (cur.error || !cur.data) return null;
      return { erase_after: cur.data.erase_after, created: false };
    },
    // The same counter the AI limits use. If it can't be read the notice is
    // sent: the holder of the address should rather hear twice than not at all.
    noticeAllowed: async (userId, limit) => {
      const { data, error } = await admin.rpc('check_ai_rate_limit', {
        p_bucket: `delete-notice:user:${userId}`, p_limit: limit, p_window: '1 day',
      });
      if (error) console.error('[delete-account] notice limit check failed', { message: error.message });
      return error ? true : data !== false;
    },
    sendNotice,
    workerSecretOk: async (secret) => {
      const { data, error } = await admin.rpc('erasure_worker_secret_ok', { p_secret: secret });
      if (error) console.error('[delete-account] secret check failed', { message: error.message });
      return !error && data === true;
    },
    dueUserIds: async (nowIso, limit) => {
      const { data, error } = await admin
        .from('pending_deletions')
        .select('user_id')
        .lte('erase_after', nowIso)
        .order('erase_after')
        .limit(limit);
      if (error) {
        console.error('[delete-account] due read failed', { message: error.message });
        return null;
      }
      return (data ?? []).map((r: { user_id: string }) => r.user_id);
    },
    stillDue: async (userId, nowIso) => {
      const { data, error } = await admin
        .from('pending_deletions')
        .select('user_id')
        .eq('user_id', userId)
        .lte('erase_after', nowIso)
        .maybeSingle();
      return error ? null : !!data;
    },
    erase: (userId) => eraseAccount(admin, userId),
  }),
);
