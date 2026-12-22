import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../lib/supabase.js';
import { translateAuthError } from '../../lib/authErrors.js';
import { endRecovery } from '../../lib/passwordRecovery.js';
import { meetsPasswordRule } from '../../lib/passwordPolicy.js';
import PasswordChecklist from './PasswordChecklist.jsx';
import { focusProblem } from './signInForm.js';
import { Field, Head, LinkBtn, Msg, SignInPage, Submit } from './SignInUI.jsx';

// ── Set a new password (#52) ───────────────────────────────────────────────
//
// Reached with a session already in hand — proving the mailbox is what creates
// it — so this screen's job is to stop that session from becoming an ordinary
// signed-in one until the password is actually changed. App.jsx renders it in
// place of the whole app while `isRecoveryPending()`; see lib/passwordRecovery.js
// for why the flag cannot live in a component.
//
// Two rules it follows from the rest of this app:
//
//   * Every rejection SAYS something. The 1.12.1 H1 defect was two bare
//     `return`s in a sheet's submit handler; the OTP field's comment spells out
//     the rule that replaced them — let the press land and name the problem.
//     So: no disabled submit button, and a password that misses a rule turns
//     that rule red in the list under the field, not a no-op.
//   * There is always a way out. A flag that can block the app must have an
//     escape hatch, or a recovery someone abandons halfway becomes a launch
//     that never opens. Signing out ends the flow (the module clears the flag
//     on SIGNED_OUT) and returns the gate.

export default function SetPasswordScreen() {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [pwFlag, setPwFlag] = useState(false);
  const [loading, setLoading] = useState(false);
  const form = useRef(null);

  async function onSubmit(e) {
    e.preventDefault();
    setErr('');
    // v1.20 (limecore#73) — the server's rule (lib/passwordPolicy.js), not
    // the old 6, which let a password through here that the server refused.
    if (!meetsPasswordRule(password)) { setPwFlag(true); focusProblem(form.current); return; }
    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      // Only now is the session an ordinary one. Clearing the flag is what
      // hands the app back — App.jsx is subscribed to this module.
      endRecovery();
    } catch (e2) {
      setErr(translateAuthError(e2, t, 'si.errSetPw'));
    } finally {
      setLoading(false);
    }
  }

  async function onSignOut() {
    setLoading(true);
    try {
      // StudyDesk#246: this device only. A global sign-out here revoked every
      // session in all three apps on every device, for someone who just chose
      // not to change their password.
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      /* the flag below is the real exit; a failed network sign-out must not
         be able to strand someone on this screen */
    } finally {
      // Deliberately NOT setGuestMode(true), which is what the Settings
      // sign-out does. That flag exists to stop the next cold start silently
      // re-inheriting a session from NCC and undoing a sign-out the user
      // asked for — but this button is someone abandoning a password reset,
      // and what they want is the sign-in screen back, not to be dropped into
      // guest mode with sync off. Setting it here sent them into the app as a
      // guest instead, which is how the verification run caught it.
      endRecovery();
      setLoading(false);
    }
  }

  return (
    <SignInPage screen="newpassword">
      <Head title={t('si.newPwTitle')}>{t('si.newPwLine')}</Head>
      <form className="si-form" ref={form} onSubmit={onSubmit} noValidate>
        <div className="si-group">
          <Field label={t('si.newPw')} type="password" name="password" autoComplete="new-password" autoFocus disabled={loading} value={password}
            onChange={(v) => { setPassword(v); setErr(''); }} rules="setpw-rules" aria-invalid={pwFlag && !meetsPasswordRule(password) ? true : undefined} />
          <PasswordChecklist id="setpw-rules" password={password} flagMissing={pwFlag} />
        </div>
        <div className="si-group">
          {err && <Msg kind="error">{err}</Msg>}
          {/* Not disabled on an incomplete form — see the header comment. */}
          <Submit label={t('si.savePw')} busy={loading} />
          <LinkBtn onClick={onSignOut} disabled={loading}>{t('si.signOutInstead')}</LinkBtn>
        </div>
      </form>
    </SignInPage>
  );
}
