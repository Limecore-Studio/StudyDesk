import { describe, expect, it, vi } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { keepSessionOnOutage } from './authRefresh.js';

// StudyDesk#410: with the real auth-js, because what is pinned here is when
// that library drops the stored session.

const KEY = 'k';
const json = (status, body) => new Response(JSON.stringify(body), { status });

/** Refreshes an expired session against one answer; what is left of it? */
async function refresh(answer) {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const store = new Map([[KEY, JSON.stringify({
      access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) - 10, user: { id: 'u-1' },
    })]]);
    const events = [];
    const client = createClient('https://x.supabase.co', 'anon', {
      global: { fetch: async (input) => keepSessionOnOutage(input, answer()) },
      auth: {
        storageKey: KEY, autoRefreshToken: false, detectSessionInUrl: false,
        storage: {
          getItem: (k) => store.get(k) ?? null,
          setItem: (k, v) => { store.set(k, v); },
          removeItem: (k) => { store.delete(k); },
        },
      },
    });
    client.auth.onAuthStateChange((event) => { events.push(event); });
    const asked = client.auth.getSession();
    await vi.runAllTimersAsync();
    await asked;
    return { kept: store.has(KEY), signedOut: events.includes('SIGNED_OUT') };
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
}

describe('a token refresh that fails', () => {
  it.each([
    ['a server error', () => json(500, { code: 500, error_code: 'unexpected_failure', msg: 'x' })],
    ['too many requests', () => json(429, { code: 429, error_code: 'over_request_rate_limit', msg: 'x' })],
    ['a blocked page', () => new Response('<html>Blocked</html>', { status: 403 })],
    ['a proxy that wants a login', () => new Response('', { status: 407 })],
    ['a login page', () => new Response('<html>Log in</html>', { status: 200 })],
  ])('keeps the session on %s', async (_name, answer) => {
    expect(await refresh(answer)).toEqual({ kept: true, signedOut: false });
  });

  it.each([
    ['refresh_token_not_found', () => json(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'x' })],
    ['session_not_found', () => json(403, { code: 'session_not_found', message: 'x' })],
    ['invalid_grant', () => json(400, { error: 'invalid_grant', error_description: 'x' })],
  ])('signs out when the server refuses it: %s', async (_name, answer) => {
    expect(await refresh(answer)).toEqual({ kept: false, signedOut: true });
  });

  it('leaves every other request alone', async () => {
    const res = json(500, {});
    for (const path of ['auth/v1/token?grant_type=password', 'rest/v1/grades?select=*', 'auth/v1/user']) {
      expect(await keepSessionOnOutage(`https://x.supabase.co/${path}`, res)).toBe(res);
    }
  });
});
