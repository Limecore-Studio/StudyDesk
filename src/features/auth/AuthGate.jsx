import { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { App as CapApp } from '@capacitor/app';
import { supabase, OAUTH_REDIRECT_URL } from '../../lib/supabase.js';
import { desktop, DESKTOP_REDIRECT_URL } from '../../lib/desktop.js';
import { inheritFromNexus, openNexus, nexusErrorKey } from '../../lib/suiteSso.js';
import '../../i18n/passwordStrings.js'; // auth.nexusStale / nexusOpen (loaded on demand)
import { setGuestMode } from '../../lib/guestMode.js';
import { translateAuthError, callbackErrorMessage } from '../../lib/authErrors.js';
import { withCaptcha } from '../../lib/captcha.js';
import { meetsPasswordRule } from '../../lib/passwordPolicy.js';
import PasswordChecklist from './PasswordChecklist.jsx';
import { beginRecovery, dismissLinkError, endRecovery, linkError, looksLikeRecovery } from '../../lib/passwordRecovery.js';
import { focusProblem, isUnconfirmed, looksLikeEmail } from './signInForm.js';
import { AgeNote, Field, GuestRow, Head, LinkBtn, Msg, SignInPage, Submit, Swap, Way, WithEmail } from './SignInUI.jsx';

// v1.8 / ACT-3 — has this device ever completed first run? `studydesk-onboarded`
// is written at the end of onboarding, which lives *behind* this gate, so an
// unset flag is a sound "never been here before" test at gate time. Same flag
// App.jsx gates the onboarding wizard on — no new flag needed.
function hasOnboarded() {
  try {
    return localStorage.getItem('studydesk-onboarded') === '1';
  } catch {
    return false;
  }
}

// Confirmation-code bounds. Supabase's Mailer OTP Length is a project setting
// with a documented range of 6-10; this project emits 8. The screen accepts the
// whole range on purpose — the first version assumed 6, which made the input
// physically unable to hold a valid code, and pinning it to 8 would only defer
// the same failure to the next settings change.
const OTP_MAX = 10;
const OTP_MIN = 6;

export default function AuthGate() {
  const { t } = useTranslation();
  // ACT-3 — read once on mount. Decides the welcome screen ("Welcome back" for
  // someone who has been here) and where "Continue with email" goes: Create
  // account on a first run, Sign in afterwards.
  const [returning] = useState(hasOnboarded);
  // limecore#147 — one screen at a time: welcome | signin | create | code |
  // reset | resetcode. The new password itself is SetPasswordScreen, which App
  // shows once the recovery session exists.
  const [screen, setScreen] = useState('welcome');
  const [codeFrom, setCodeFrom] = useState('create'); // where Back leaves the code screen for
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pwFlag, setPwFlag] = useState(false); // limecore#73: a submit failed on the rule
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [bad, setBad] = useState({}); // field name → what is wrong with it
  // What is running: '' | 'nexus' | 'google' | 'form' | 'resend'. Its own
  // button shows it; the others wait.
  const [busy, setBusy] = useState('');
  const form = useRef(null);
  const [nexusAvailable, setNexusAvailable] = useState(false);
  // limecore#101: NCC's published token has expired; it must run once first.
  const [nexusStale, setNexusStale] = useState(false);
  // v1.7 — code confirmation step. "Confirm email" is ON in the Supabase
  // project, so signUp() returns no session and the account sits unconfirmed
  // until the user acts on the email. 7 of 37 email signups were stuck in that
  // state on 2026-07-30; Google signups, which skip confirmation entirely, had
  // none. Typing a code is immune to the mail-client link pre-fetch that spends
  // a single-use token before the user ever taps it.
  const [otpCode, setOtpCode] = useState('');
  const [resendIn, setResendIn] = useState(0);
  // #52 — forgotten password. The code screen accepts either half of what the
  // recovery email can contain: a typed code, or a tapped link that comes back
  // through the deep-link listener / the URL snapshot in lib/passwordRecovery.js.
  // Both end on SetPasswordScreen, so neither is a dead end if the project's
  // email template carries only one of the two.

  // StudyDesk#524 (web): an expired or used email link landed here without a
  // word. Translated at render, so a language that loads late still applies.
  const [deadLink, setDeadLink] = useState(linkError);
  useEffect(() => dismissLinkError(), []);

  function clear() { setErr(''); setInfo(''); setBad({}); setDeadLink(null); }
  function go(next) {
    clear();
    setPwFlag(false);
    setOtpCode('');
    setScreen(next);
  }

  // v1.4 — probe NCC's session provider. If a session is available, show the
  // "Continue with Nexus" affordance as the primary option. The probe is silent
  // on failure: the other ways in need no explanation. It runs the plugin query
  // directly, because inheritFromNexus would set the session; only the button
  // does that.
  const probeNexus = useCallback(async () => {
    try {
      const SuiteSso = registerPlugin('SuiteSso');
      setNexusAvailable(!!(await SuiteSso.getNexusSession()).available);
    } catch {
      // Plugin missing or errored — fall back to Google/email silently.
    }
  }, []);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    void probeNexus();
    // Back from Nexus (limecore#101), or from installing it: ask again, and
    // offer "Continue with Nexus" in place of "Open Nexus".
    const sub = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      setNexusStale(false);
      void probeNexus();
    });
    // The Google tab closed without a sign-in: the buttons come back.
    const closed = Browser.addListener('browserFinished', () => setBusy((b) => (b === 'google' ? '' : b)));
    return () => { for (const s of [sub, closed]) s.then((l) => l.remove()).catch(() => {}); };
  }, [probeNexus]);

  async function onNexus() {
    clear(); setBusy('nexus');
    try {
      const result = await inheritFromNexus();
      if (result.reason === 'nexus-stale') setNexusStale(true);
      else if (!result.ok) {
        // limecore#113: a code, shown in the app's language.
        setErr(t(nexusErrorKey(result.reason)));
      }
      // On success, supabase.auth.onAuthStateChange fires and App.jsx
      // takes over — no further action needed here.
    } catch (e) {
      setErr(translateAuthError(e, t, 'auth.errNexusFailed'));
    } finally {
      setBusy('');
    }
  }

  // Deep-link listener (native only) — exchange the OAuth code that
  // Supabase appends to the redirect URL after Google sign-in.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let subPromise = CapApp.addListener('appUrlOpen', async (event) => {
      try {
        const url = event.url || '';
        // Match case-insensitively — Android delivers whatever case the
        // browser sent, but our intent filter only matches lowercase so
        // in practice this will always be lowercase. Defensive lowercase
        // costs nothing.
        if (!url.toLowerCase().startsWith('com.studydesk.app://login-callback')) return;
        const qs = url.split('?')[1] || '';
        const params = new URLSearchParams(qs);
        const code = params.get('code');
        // limecore#37: any app can open this link, so its error text is never
        // shown. Only its code picks a message.
        if (params.get('error') || params.get('error_code') || params.get('error_description')) {
          setErr(callbackErrorMessage(params, t));
        } else if (code) {
          // #52 — the same deep link carries both Google sign-ins and password
          // recoveries, and the exchange below produces an indistinguishable
          // session. Claim the recovery BEFORE exchanging: afterwards App.jsx
          // has already swapped this gate out.
          const recovery = looksLikeRecovery(url);
          if (recovery) beginRecovery();
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) {
            if (recovery) endRecovery();
            setErr(translateAuthError(error, t));
          }
        }
      } catch (e) {
        setErr(translateAuthError(e, t, 'auth.errCallback'));
      } finally {
        try { await Browser.close(); } catch { /* not always open */ }
      }
    });
    return () => { subPromise.then((s) => s.remove()).catch(() => {}); };
    // `t` is a dependency because the callback translates OAuth failures. In
    // practice it never changes while the gate is mounted (the language picker
    // is onboarding step 0, which renders behind this gate), and re-running is
    // a clean remove/add of the listener anyway.
  }, [t]);

  // v1.12.1 — the desktop equivalent of the deep-link listener above. The
  // Electron shell's loopback server receives Supabase's redirect and hands the
  // code over IPC; the exchange has to happen HERE because the PKCE code
  // verifier lives in this renderer's storage and nowhere else.
  useEffect(() => {
    if (!desktop?.onCallback) return;
    return desktop.onCallback(async ({ code, error }) => {
      setInfo('');
      if (error || !code) {
        setErr(error || t('auth.errGoogleFailed'));
        setBusy('');
        return;
      }
      setBusy('google');
      try {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) setErr(translateAuthError(exchangeError, t));
        // On success onAuthStateChange fires and App.jsx swaps the gate out.
      } catch (e) {
        setErr(translateAuthError(e, t, 'auth.errCallback'));
      } finally {
        setBusy('');
      }
    });
  }, [t]);

  // Every press lands and says what is missing; the button is never disabled
  // for an incomplete form.
  function refuse(problems) {
    if (!Object.keys(problems).length) return false;
    setBad(problems);
    focusProblem(form.current);
    return true;
  }

  async function onSubmit(e) {
    e.preventDefault();
    clear();
    const creating = screen === 'create';
    const problems = {};
    if (!looksLikeEmail(email)) problems.email = t('si.errEmail');
    // v1.20 (limecore#73) — name the rule here rather than send a password the
    // server will refuse. The checklist marks what is still missing.
    if (creating && !meetsPasswordRule(password)) { setPwFlag(true); problems.password = true; }
    if (!creating && !password) problems.password = t('si.errPassword');
    if (refuse(problems)) return;
    setBusy('form');
    try {
      if (creating) {
        // withCaptcha only involves hCaptcha if the server asks for it — see
        // lib/captcha.js for why this is not a widget on the screen.
        const { error } = await withCaptcha((captchaToken) =>
          supabase.auth.signUp({ email, password, options: { captchaToken } }));
        if (error) throw error;
        // v1.7 — "Confirm email" is ON in the project, so this returns no
        // session and the account is unusable until confirmed. (An older
        // comment here claimed confirmation was disabled; that stopped being
        // true and the only symptom was a passive "check your email" note.)
        // Move to the code step so the user can finish without leaving the app.
        const { data } = await supabase.auth.getSession();
        if (!data.session) {
          setCodeFrom('create');
          go('code');
          setResendIn(30);
        }
      } else {
        const { error } = await withCaptcha((captchaToken) =>
          supabase.auth.signInWithPassword({ email, password, options: { captchaToken } }));
        if (error) throw error;
      }
    } catch (e) {
      // Never confirmed (the code screen was lost): back to it, with "Send a
      // new code" ready.
      if (!creating && isUnconfirmed(e)) {
        setCodeFrom('signin');
        go('code');
        setResendIn(0);
      } else setErr(translateAuthError(e, t));
    } finally {
      setBusy('');
    }
  }

  // Resend cooldown. Supabase enforces its own per-user interval (60s at time
  // of writing) and returns an opaque rate-limit error if you beat it, so the
  // visible countdown is what stops a user hammering the button into an error.
  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  async function onVerify(e) {
    e.preventDefault();
    clear();
    const token = otpCode.replace(/\D/g, '');
    // Deliberately NOT an exact-length check. Code length is a Supabase project
    // setting (Auth > Mailer OTP Length, 6-10) and this project emits 8, not
    // the 6 this screen was written against — which left the field physically
    // unable to hold a valid code. Hardcoding 8 would just move the same bug to
    // the next time that setting changes, so accept any plausible length and
    // let the server be the authority on what is actually correct.
    if (token.length < OTP_MIN) { refuse({ code: t('auth.errOtpLength') }); return; }
    setBusy('form');
    try {
      const { error } = await supabase.auth.verifyOtp({
        email,
        token,
        type: 'signup',
      });
      if (error) throw error;
      // On success onAuthStateChange fires and App.jsx swaps the gate out.
    } catch (e) {
      refuse({ code: translateAuthError(e, t, 'auth.errOtp') });
    } finally {
      setBusy('');
    }
  }

  async function onResend() {
    if (resendIn > 0 || busy) return;
    clear(); setBusy('resend');
    try {
      const { error } = await withCaptcha((captchaToken) =>
        supabase.auth.resend({ type: 'signup', email, options: { captchaToken } }));
      if (error) throw error;
      setInfo(t('si.codeResent'));
      setResendIn(60);
    } catch (e) {
      setErr(translateAuthError(e, t, 'auth.errOtpResend'));
      // Still start the cooldown — the usual cause of a failure here is having
      // hit the server-side interval, and re-enabling the button immediately
      // just invites the same error again.
      setResendIn(60);
    } finally {
      setBusy('');
    }
  }

  // ── #52: forgotten password ───────────────────────────────────────────────
  //
  // Reported by a user who had an email login, changed device, and found no way
  // back in. `redirectTo` reuses OAUTH_REDIRECT_URL on purpose: it is the one
  // value already in Supabase's allow-list for every platform this app ships
  // on, so the link half of this flow needs no new project configuration. The
  // code half needs none either, beyond the recovery email template carrying
  // `{{ .Token }}`.
  async function onResetRequest(e) {
    e?.preventDefault();
    if (busy || (screen === 'resetcode' && resendIn > 0)) return;
    clear();
    if (!looksLikeEmail(email)) { refuse({ email: t('si.errEmail') }); return; }
    const again = screen === 'resetcode';
    setBusy(again ? 'resend' : 'form');
    try {
      // Desktop deliberately sends NO redirectTo. Its loopback listener
      // answers 409 to any callback for a sign-in this app did not itself
      // start — which is the property that makes a fixed local port safe, and
      // is not worth weakening for a convenience. So a desktop recovery link
      // would dead-end on "No sign-in is in progress"; omitting redirectTo
      // lets Supabase fall back to the Site URL (a real page) and the user
      // finishes here with the code, which needs no redirect at all.
      const redirectTo = desktop ? undefined : OAUTH_REDIRECT_URL;
      const { error } = await withCaptcha((captchaToken) =>
        supabase.auth.resetPasswordForEmail(email, { redirectTo, captchaToken }));
      if (error) throw error;
      go('resetcode');
      if (again) setInfo(t('si.codeResent'));
      setResendIn(60);
    } catch (e) {
      setErr(translateAuthError(e, t, 'si.errReset'));
    } finally {
      setBusy('');
    }
  }

  async function onResetVerify(e) {
    e.preventDefault();
    clear();
    const token = otpCode.replace(/\D/g, '');
    if (token.length < OTP_MIN) { refuse({ code: t('auth.errOtpLength') }); return; }
    setBusy('form');
    // Before the call, not after. A successful verifyOtp IS a sign-in: the
    // session lands, App.jsx swaps this gate out, and anything we meant to do
    // afterwards runs in an unmounted component. Setting the flag first is what
    // makes the app open SetPasswordScreen instead of the study desk.
    beginRecovery();
    try {
      const { error } = await supabase.auth.verifyOtp({ email, token, type: 'recovery' });
      if (error) throw error;
      // On success this component is already gone — see above.
    } catch (e2) {
      endRecovery();
      refuse({ code: translateAuthError(e2, t, 'auth.errOtp') });
      setBusy('');
    }
  }

  async function onGoogle() {
    clear();
    // Desktop with no loopback listener: every candidate port was taken at
    // launch, so DESKTOP_REDIRECT_URL is null and OAUTH_REDIRECT_URL has fallen
    // back to `${window.location.origin}/` — on desktop that is
    // `studydesk://app/`, the exact value this release exists to stop sending
    // to Supabase. Left alone the round trip still LOOKS like it works: the
    // browser opens, Google authenticates, Supabase rejects a redirect target
    // it cannot hold in its allow-list and falls back to the Site URL, and the
    // user lands on limecore.dev/confirmed with no session and no error — while
    // this screen sits on the "finish in your browser" notice waiting for a
    // callback that can never arrive. `hardenNavigation` means the window is no
    // longer hijacked, so it is a dead end rather than a brick, but a dead end
    // with nothing attached to explain it.
    //
    // Refuse up front and name the remedy. Five ports must be simultaneously
    // occupied for this to fire, so it is narrow by construction — and email
    // sign-in needs no redirect, so the user still has a way in.
    //
    // Ported from NCC, where this gap was caught first.
    if (desktop && !DESKTOP_REDIRECT_URL) {
      setErr(t('auth.errDesktopNoListener'));
      return;
    }
    setBusy('google');
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: OAUTH_REDIRECT_URL,
          skipBrowserRedirect: true,
        },
      });
      if (error || !data?.url) throw error ?? new Error(t('auth.errGoogleStart'));
      if (Capacitor.isNativePlatform()) {
        await Browser.open({ url: data.url, presentationStyle: 'fullscreen' });
      } else if (desktop?.beginOAuth) {
        // NEVER `window.location.href` on desktop. There is no back button, no
        // address bar and no menu, so sending the app's own window to a provider
        // is a one-way trip — it ended on limecore.dev/confirmed and the app was
        // gone. The system browser owns this leg; the code comes back to the
        // loopback listener and is redeemed by the effect above.
        const opened = await desktop.beginOAuth(data.url);
        if (!opened) throw new Error(t('auth.errGoogleStart'));
        setInfo(t('auth.desktopBrowser'));
        setBusy('');
      } else {
        window.location.href = data.url;
      }
    } catch (e) {
      setErr(translateAuthError(e, t, 'auth.errGoogleFailed'));
      setBusy('');
    }
  }

  function onGuest() {
    // v1.1 — run StudyDesk fully locally. Cloud sync is already gated on
    // `session`, so a guest gets the whole app with sync off.
    setGuestMode(true);
    window.dispatchEvent(new CustomEvent('studydesk:guest-mode-changed'));
  }

  const waiting = !!busy;
  const shownErr = err || (deadLink ? callbackErrorMessage(deadLink, t) : '');
  const messages = <>{shownErr && <Msg kind="error">{shownErr}</Msg>}{info && <Msg kind="info">{info}</Msg>}</>;
  const field = (name, set) => ({
    disabled: busy === 'form',
    error: typeof bad[name] === 'string' ? bad[name] : '',
    onChange: (v) => { set(v); setErr(''); setBad((b) => ({ ...b, [name]: '' })); },
  });
  const emailField = <Field label={t('auth.emailLabel')} type="email" name="email" autoComplete="email" value={email} {...field('email', (v) => setEmail(v.trim()))} />;
  // Not an exact-length field: see OTP_MAX. Non-digits are stripped on the way
  // in, because pasting from a mail client often brings spaces along.
  const codeField = (helper) => (
    <Field code label={t('si.codeLabel')} helper={helper} inputMode="numeric" autoComplete="one-time-code" value={otpCode}
      {...field('code', (v) => setOtpCode(v.replace(/\D/g, '').slice(0, OTP_MAX)))} />
  );
  const resend = (onClick) => (
    <LinkBtn onClick={onClick} disabled={waiting || resendIn > 0}>
      {resendIn > 0 ? t('si.resendIn', { secs: resendIn }) : t('si.resend')}
    </LinkBtn>
  );

  if (screen === 'signin') {
    return (
      <SignInPage screen={screen} onBack={() => go('welcome')}>
        <Head title={t('si.signinTitle')} />
        <form className="si-form" ref={form} onSubmit={onSubmit} noValidate>
          <div className="si-fields">
            {emailField}
            <div className="si-group si-group--tight">
              <Field label={t('auth.passwordLabel')} type="password" name="password" autoComplete="current-password" value={password} {...field('password', setPassword)} />
              <LinkBtn onClick={() => go('reset')} disabled={waiting}>{t('si.forgot')}</LinkBtn>
            </div>
          </div>
          <div className="si-group">
            {messages}
            <Submit label={t('si.signIn')} busyLabel={t('si.signingIn')} busy={busy === 'form'} disabled={waiting} />
            <Swap question={t('si.newHere')} label={t('si.create')} onClick={() => go('create')} disabled={waiting} />
          </div>
        </form>
      </SignInPage>
    );
  }

  if (screen === 'create') {
    return (
      <SignInPage screen={screen} onBack={() => go('welcome')}>
        <Head title={t('si.create')} />
        <form className="si-form" ref={form} onSubmit={onSubmit} noValidate>
          <div className="si-fields">
            {emailField}
            <div className="si-group">
              <Field label={t('auth.passwordLabel')} type="password" name="password" autoComplete="new-password" value={password}
                rules="auth-pw-rules" {...field('password', setPassword)} aria-invalid={bad.password ? true : undefined} />
              <PasswordChecklist id="auth-pw-rules" password={password} flagMissing={pwFlag} />
            </div>
          </div>
          <div className="si-group">
            <AgeNote />
            {messages}
            <Submit label={t('si.create')} busyLabel={t('si.creating')} busy={busy === 'form'} disabled={waiting} />
            <Swap question={t('si.have')} label={t('si.signIn')} onClick={() => go('signin')} disabled={waiting} />
          </div>
        </form>
      </SignInPage>
    );
  }

  if (screen === 'code') {
    return (
      <SignInPage screen={screen} onBack={() => go(codeFrom)}>
        <Head title={t('si.codeTitle')}><WithEmail k="si.codeSent" email={email} /></Head>
        <form className="si-form" ref={form} onSubmit={onVerify} noValidate>
          {codeField(t('si.codeValid'))}
          <div className="si-group">
            {messages}
            <Submit label={t('si.confirm')} busyLabel={t('si.confirming')} busy={busy === 'form'} disabled={waiting} />
            {resend(onResend)}
          </div>
        </form>
      </SignInPage>
    );
  }

  if (screen === 'reset') {
    return (
      <SignInPage screen={screen} onBack={() => go('signin')}>
        <Head title={t('si.resetTitle')}>{t('si.resetLine')}</Head>
        <form className="si-form" ref={form} onSubmit={onResetRequest} noValidate>
          {emailField}
          <div className="si-group">
            {messages}
            <Submit label={t('si.sendCode')} busyLabel={t('si.sending')} busy={busy === 'form'} disabled={waiting} />
          </div>
        </form>
      </SignInPage>
    );
  }

  if (screen === 'resetcode') {
    // The link half only works where the app can receive it: not on desktop,
    // where the request above sends no redirect.
    const hint = desktop ? t('si.codeValid') : `${t('si.codeValid')} ${t('si.resetLink')}`;
    return (
      <SignInPage screen={screen} onBack={() => go('reset')}>
        <Head title={t('si.codeTitle')}><WithEmail k="si.resetSent" email={email} /></Head>
        <form className="si-form" ref={form} onSubmit={onResetVerify} noValidate>
          {codeField(hint)}
          <div className="si-group">
            {messages}
            <Submit label={t('si.continue')} busyLabel={t('si.confirming')} busy={busy === 'form'} disabled={waiting} />
            {resend(() => onResetRequest())}
          </div>
        </form>
      </SignInPage>
    );
  }

  return (
    <SignInPage screen={screen} welcome returning={returning}>
      <div className="si-ways">
        {messages}
        {nexusAvailable && (nexusStale ? (
          <>
            <Msg kind="info">{t('auth.nexusStale')}</Msg>
            <Way kind="nexus" label={t('auth.nexusOpen')} onClick={() => void openNexus()} disabled={waiting} />
          </>
        ) : (
          <Way kind="nexus" label={t(busy === 'nexus' ? 'si.nexusOpening' : 'auth.nexus')} onClick={onNexus} busy={busy === 'nexus'} disabled={waiting} />
        ))}
        <Way kind="google" quiet={nexusAvailable} label={t(busy === 'google' ? 'si.googleOpening' : 'auth.google')} onClick={onGoogle} busy={busy === 'google'} disabled={waiting} />
        <Way kind="email" label={t('si.email')} onClick={() => go(returning ? 'signin' : 'create')} disabled={waiting} />
      </div>
      <GuestRow label={t('auth.guest')} line={t('si.guestLine')} onClick={onGuest} disabled={waiting} />
      <AgeNote />
    </SignInPage>
  );
}
