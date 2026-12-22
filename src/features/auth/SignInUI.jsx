import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import '../../i18n/signinStrings.js'; // the si.* strings (loaded on demand)
import logo from './studydesk-tile.svg';
import nexusTile from './nexus-tile.svg';
import './signin.css';

const APP_NAME = 'StudyDesk';

// The sign-in screens' shared pieces (limecore#147): the welcome panel, the
// ways in, the fields and the page frame. Used by AuthGate and SetPasswordScreen.
// StudyDesk, LimeLog and Nexus Command Center draw the same structure, each
// with its own tokens; the three copies differ only in signin.css's first block.

const ICONS = {
  back: 'M19 12H5M12 19l-7-7 7-7',
  mail: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 7l9 6 9-6',
  phone: 'M9 2.500h6a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2zM11 18.500h2',
  laptop: 'M5.500 5h13A1.500 1.500 0 0 1 20 6.500v8a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 14.500v-8A1.500 1.500 0 0 1 5.500 5zM2 19.500h20',
  chev: 'm9 6 6 6-6 6',
  eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeoff: 'M10 5.700c.6-.1 1.300-.2 2-.2 6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-2.600 3.300M6.500 7.200A16.500 16.500 0 0 0 2.500 12s3.500 6.500 9.500 6.500c1.900 0 3.500-.6 4.900-1.500M9.900 9.900a3 3 0 0 0 4.200 4.200M3.500 3.500l17 17',
  alert: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.500v5.500M12 16.300v.2',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.500M12 7.500v.2',
  spin: 'M12 3a9 9 0 1 0 9 9',
};

function Ic({ name, size = 22, className = '' }) {
  return (
    <svg className={`si-ic si-ic--${name} ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={ICONS[name]} />
    </svg>
  );
}

// Google's own mark, colours included: its branding rules allow no other.
function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" />
      <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" />
    </svg>
  );
}

/** One way in. `kind` picks the icon and the colours. `quiet` is Google below
 *  another main button. */
export function Way({ kind, label, onClick, busy = false, disabled = false, quiet = false }) {
  return (
    <button type="button" className={`si-way si-way--${kind}${quiet ? ' is-quiet' : ''}`} onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined}>
      <span className="si-way-ic">
        {busy ? <Ic name="spin" size={20} /> : kind === 'google' ? <GoogleMark /> : kind === 'email' ? <Ic name="mail" /> : <img src={nexusTile} alt="" width={24} height={24} />}
      </span>
      <span className="si-way-text">{label}</span>
    </button>
  );
}

/** "Continue as guest": a choice of its own with its one line, not a footnote. */
export function GuestRow({ label, line, onClick, disabled = false }) {
  return (
    <button type="button" className="si-way si-guest" onClick={onClick} disabled={disabled}>
      <span className="si-way-ic"><Ic name="phone" className="si-narrow" /><Ic name="laptop" className="si-wide" /></span>
      <span className="si-way-text">
        <span className="si-guest-name">{label}</span>
        <span className="si-guest-line">{line}</span>
      </span>
      <Ic name="chev" size={20} className="si-flip" />
    </button>
  );
}

/** A message above the button it is about. */
export function Msg({ kind, children }) {
  return (
    <div className={`si-msg si-msg--${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Ic name={kind === 'error' ? 'alert' : 'info'} size={20} />
      <span>{children}</span>
    </div>
  );
}

/** Label, input, and its error or helper line. A password gets the show/hide
 *  button; `code` is the one-time-code look (one field, any length). `rules` is
 *  the id of a checklist that describes the field. */
export function Field({ label, type = 'text', value, onChange, error = '', helper = '', code = false, rules = '', ...rest }) {
  const { t } = useTranslation();
  const id = useId();
  const [shown, setShown] = useState(false);
  const secret = type === 'password';
  const described = [error && `${id}-e`, helper && `${id}-h`, rules].filter(Boolean).join(' ');
  return (
    <div className="si-field">
      <label className="si-label" htmlFor={id}>{label}</label>
      <div className={secret ? 'si-box si-box--secret' : 'si-box'}>
        <input
          {...rest}
          id={id}
          className={code ? 'si-input si-input--code' : 'si-input'}
          type={type === 'email' || (secret && shown) ? 'text' : type}
          inputMode={type === 'email' ? 'email' : rest.inputMode}
          dir={type === 'text' && !code ? undefined : 'ltr'}
          autoCapitalize={type === 'text' && !code ? undefined : 'none'}
          autoCorrect={type === 'text' && !code ? undefined : 'off'}
          spellCheck={false}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : rest['aria-invalid']}
          aria-describedby={described || undefined}
        />
        {secret && (
          <button type="button" className="si-eye" aria-label={t(shown ? 'si.hide' : 'si.show')} disabled={rest.disabled} onClick={() => setShown(!shown)}>
            <Ic name={shown ? 'eyeoff' : 'eye'} />
          </button>
        )}
      </div>
      {error && <p className="si-err" id={`${id}-e`} role="alert"><Ic name="alert" size={16} /><span>{error}</span></p>}
      {helper && <p className="si-help" id={`${id}-h`}>{helper}</p>}
    </div>
  );
}

/** The form's one main button. Never disabled for an incomplete form: the press
 *  lands and the screen says what is missing. */
export function Submit({ label, busyLabel, busy = false, disabled = false }) {
  return (
    <button type="submit" className="si-submit" disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy && <Ic name="spin" size={18} />}
      <span>{(busy && busyLabel) || label}</span>
    </button>
  );
}

export function LinkBtn({ children, onClick, disabled = false }) {
  return <button type="button" className="si-link" onClick={onClick} disabled={disabled}>{children}</button>;
}

/** "New here? Create account" and its counterpart. */
export function Swap({ question, label, onClick, disabled = false }) {
  return <div className="si-swap"><span>{question}</span><LinkBtn onClick={onClick} disabled={disabled}>{label}</LinkBtn></div>;
}

/** GDPR Art. 8: consent for an online service is only valid from 16 (13 in some
 *  countries). Ages cannot be checked here, but the limit is stated wherever an
 *  account can start, next to the option that needs none. */
export function AgeNote() {
  const { t } = useTranslation();
  return (
    <p className="si-age">
      {t('auth.ageNote')}{' '}
      <a href="https://limecore.dev/privacy" target="_blank" rel="noopener noreferrer">{t('auth.privacyLink')}</a>
    </p>
  );
}

export function Head({ title, children }) {
  return (
    <div className="si-head">
      <h1 className="si-h1" tabIndex={-1}>{title}</h1>
      {children && <p className="si-sub">{children}</p>}
    </div>
  );
}

/** A sentence with the address in it, the address set apart. */
export function WithEmail({ k, email }) {
  const { t } = useTranslation();
  const [before, after] = t(k, { email: '\n' }).split('\n');
  return <>{before}<bdi className="si-addr">{email}</bdi>{after}</>;
}

// The ruled page is the panel's own background (signin.css); nothing to draw.
const Motif = () => null;

// The screen shown last: a change of screen moves focus, the first one does not.
let lastScreen = '';

/** The page. `welcome` shows the app's name panel on every size; a form screen
 *  shows it only beside the form, on a wide window. `screen` names what is on
 *  show: when it changes, focus moves to the new screen (its field where the
 *  keyboard should open, its heading otherwise). `onBack` draws the back button
 *  and answers Android's back gesture. */
export function SignInPage({ screen, welcome = false, returning = false, onBack, children }) {
  const { t } = useTranslation();
  const main = useRef(null);
  useEffect(() => {
    const first = !lastScreen;
    if (lastScreen === screen) return;
    lastScreen = screen;
    const el = main.current;
    if (first || !el) return;
    el.scrollTop = 0;
    const typing = screen.includes('code') || window.matchMedia('(min-width: 1024px)').matches;
    const target = (typing && el.querySelector('.si-act input'))
      || [...el.querySelectorAll('.si-h1')].find((h) => h.offsetParent !== null);
    target?.focus();
  }, [screen]);

  const back = useRef(onBack);
  useEffect(() => { back.current = onBack; });
  const hasBack = !!onBack;
  useEffect(() => {
    if (!hasBack || !Capacitor.isNativePlatform()) return;
    const sub = CapApp.addListener('backButton', () => back.current?.());
    return () => { void sub.then((s) => s.remove()).catch(() => {}); };
  }, [hasBack]);

  const id = (title, line, cls, heading) => (
    <div className={`si-id ${cls}`}>
      {heading ? <h1 className="si-name si-h1" tabIndex={-1}>{title}</h1> : <p className="si-name">{title}</p>}
      <p className="si-line">{line}</p>
    </div>
  );
  return (
    <main className={`si ${welcome ? 'si--welcome' : 'si--form'}`} ref={main}>
      <div className="si-in">
        <header className="si-panel">
          <div className="si-motif" aria-hidden="true"><Motif /></div>
          <div className="si-brand">
            <img className="si-logo" src={logo} alt="" width={64} height={64} />
            {welcome && returning && id(t('si.welcomeBack'), t('si.backLine'), 'si-narrow', true)}
            {id(APP_NAME, t('si.line'), returning || !welcome ? 'si-wide' : '', welcome && !returning)}
            <div className="si-adds si-wide">
              <p>{t('si.adds')}</p>
              <p>{t('si.addsLine')}</p>
            </div>
          </div>
        </header>
        <section className="si-act">
          <div className="si-col">
            {onBack && (
              <button type="button" className="si-back" aria-label={t('si.back')} onClick={onBack}><Ic name="back" size={24} className="si-flip" /></button>
            )}
            {welcome && returning && <div className="si-wide"><Head title={t('si.welcomeBack')}>{t('si.backLine')}</Head></div>}
            {children}
          </div>
        </section>
      </div>
    </main>
  );
}
