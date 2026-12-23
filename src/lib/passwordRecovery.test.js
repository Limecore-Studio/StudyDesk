// StudyDesk#524 — the reset that survives Android closing the app, the other
// tab that stayed on the screen, and the dead link that said nothing.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ native: false }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => h.native } }));

const storage = () => {
  const m = new Map();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    keys: () => [...m.keys()],
  };
};

let local;
let listeners;
let replaced;

/** Starts the app: a fresh module, as after a reload or a killed process. */
async function start({ url = 'https://app.example/', keepTab = null } = {}) {
  vi.resetModules();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', keepTab ?? storage());
  listeners = {};
  vi.stubGlobal('window', {
    location: { href: url, pathname: new URL(url).pathname },
    history: { replaceState: (_s, _t, path) => { replaced = path; } },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    removeEventListener() {},
    dispatchEvent() {},
  });
  const recovery = await import('./passwordRecovery.js');
  let emit;
  recovery.watchForRecovery({ auth: { onAuthStateChange: (fn) => { emit = fn; } } });
  return { ...recovery, emit };
}
const SESSION = { user: { id: 'a' } };

beforeEach(() => {
  h.native = false;
  local = storage();
  replaced = undefined;
});

describe('a reset interrupted on Android', () => {
  beforeEach(() => { h.native = true; });

  it('asks for the new password again after the app was closed', async () => {
    const app = await start();
    app.beginRecovery();
    app.emit('SIGNED_IN', SESSION);
    expect((await start()).isRecoveryPending()).toBe(true);
  });

  it('keeps only the flag', async () => {
    const app = await start();
    app.beginRecovery();
    app.emit('SIGNED_IN', SESSION);
    expect(local.keys()).toEqual(['studydesk-password-recovery']);
    expect(local.getItem('studydesk-password-recovery')).toBe('1');
  });

  it('keeps nothing before the code is accepted', async () => {
    const app = await start();
    app.beginRecovery();
    app.emit('INITIAL_SESSION', null);
    expect((await start()).isRecoveryPending()).toBe(false);
  });

  it.each([['the password is set', (a) => a.finishRecovery()], ['the user signs out', (a) => a.emit('SIGNED_OUT', null)]])(
    'is over once %s', async (_n, end) => {
      const app = await start();
      app.beginRecovery();
      app.emit('SIGNED_IN', SESSION);
      end(app);
      expect((await start()).isRecoveryPending()).toBe(false);
    },
  );
});

describe('on the web', () => {
  it('a closed tab forgets the reset, as before', async () => {
    const app = await start();
    app.beginRecovery();
    app.emit('SIGNED_IN', SESSION);
    expect((await start()).isRecoveryPending()).toBe(false);
  });

  it('another tab leaves the screen when the password is set in this one', async () => {
    const other = await start();
    const heard = listeners.storage;
    other.emit('PASSWORD_RECOVERY', SESSION);
    expect(other.isRecoveryPending()).toBe(true);
    const here = await start();
    here.beginRecovery();
    here.finishRecovery();
    heard({ key: 'studydesk-password-recovery-done', newValue: local.getItem('studydesk-password-recovery-done') });
    expect(other.isRecoveryPending()).toBe(false);
  });

  it.each([
    'https://app.example/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid',
    'https://app.example/?error=access_denied&error_code=otp_expired',
  ])('a dead link is reported once: %s', async (url) => {
    const app = await start({ url });
    expect(app.linkError().get('error_code')).toBe('otp_expired');
    app.dismissLinkError();
    expect(app.linkError()).toBeNull();
    expect(replaced).toBe('/');
  });

  it('an ordinary address reports nothing', async () => {
    expect((await start()).linkError()).toBeNull();
  });
});
