import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { abandonRecovery, beginRecovery, isRecoveryPending } from './passwordRecovery.js';
import { isUnconfirmed } from '../features/auth/signInForm.js';

const read = (f) => readFileSync(f, 'utf8');

describe('"Sign out instead" on the new-password screen', () => {
  let events;
  beforeEach(() => {
    events = [];
    vi.stubGlobal('window', { dispatchEvent: (e) => events.push(e.type) });
    beginRecovery();
    events.length = 0;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('offline: removes the session and tells App before ending the recovery', async () => {
    const clear = vi.fn();
    await abandonRecovery({ signOut: async () => ({ error: new Error('offline') }) }, clear);
    expect(clear).toHaveBeenCalled();
    expect(events).toEqual(['studydesk:signed-out-local', 'studydesk:sign-out-settled', 'studydesk:password-recovery-changed']);
    expect(isRecoveryPending()).toBe(false);
  });

  it('online: leaves the session to auth-js', async () => {
    const clear = vi.fn();
    await abandonRecovery({ signOut: async () => ({ error: null }) }, clear);
    expect(clear).not.toHaveBeenCalled();
    expect(events).toEqual(['studydesk:password-recovery-changed']);
  });
});

// App and the sign-in screens cannot be rendered here (no jsdom).
describe('behind the sign-in screens', () => {
  it('nothing syncs before the new password is set', () => {
    const app = read('src/App.jsx');
    expect(app).toContain('if (!session || recoveryPending) {');
    expect(app).toContain('[session?.user?.id, recoveryPending]');
    expect(app).toContain('recoveryPending ? undefined : session?.user?.id, showFlash');
  });

  it('Android Back is a back layer, not a second listener', () => {
    const ui = read('src/features/auth/SignInUI.jsx');
    expect(ui).toContain('return pushBackLayer(() => back.current?.());');
    expect(ui).not.toContain("addListener('backButton'");
  });

  it('a never-confirmed account is sent to the code screen', () => {
    expect(isUnconfirmed({ code: 'email_not_confirmed' })).toBe(true);
    expect(isUnconfirmed({ message: 'Email not confirmed' })).toBe(true);
    expect(isUnconfirmed({ code: 'invalid_credentials' })).toBe(false);
    expect(read('src/features/auth/AuthGate.jsx')).toContain('!creating && isUnconfirmed(e)');
  });
});

describe('onboarding', () => {
  it('Skip is a button', () => {
    const view = read('src/features/onboarding/OnboardingView.jsx');
    expect(view).not.toContain('<div className="ob-skip"');
    expect(view.match(/<button type="button" className="ob-skip"/g)).toHaveLength(2);
  });
});
