// StudyDesk#592 — Safari on an iPhone can put the web app on the home screen,
// but never says so. One card on Next Up does, until "Got it".
const KEY = 'studydesk-ios-hint';

/** Safari itself, in a tab on an iPhone. Not the added app (`standalone`), and
 *  not other browsers or in-app ones: they leave out "Version/" or add their
 *  own name, and their menus are not Safari's. */
export function inIphoneSafari(nav = globalThis.navigator) {
  const ua = nav?.userAgent || '';
  if (!/iPhone|iPod/.test(ua) || nav.standalone === true) return false;
  return /Version\/[\d.]+.*Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|DuckDuckGo|Ddg\//.test(ua);
}

const answered = () => {
  try { return localStorage.getItem(KEY) === '1'; } catch { return true; } // private mode: it could not be "once"
};

export const iosHintDue = () => !answered() && inIphoneSafari();

export function endIosHint() {
  try { localStorage.setItem(KEY, '1'); } catch { /* private mode: never shown */ }
}
