// StudyDesk#524 — sends the desktop shell its strings in the app's language,
// now and after every switch. Loaded on demand, on desktop only (main.jsx).
import i18n, { i18nReady } from '../i18n/index.js';
import STRINGS from '../i18n/desktopStrings.json';

export function desktopLabels(language) {
  const lang = String(language || 'en').slice(0, 2);
  return { ...(STRINGS[lang] ?? STRINGS.en), lang, dir: lang === 'ar' ? 'rtl' : 'ltr' };
}

export async function sendDesktopLabels() {
  // An older shell has no setLabels.
  const send = () => window.studydeskDesktop?.setLabels?.(desktopLabels(i18n.language));
  i18n.on('languageChanged', send);
  await i18nReady;
  send();
}
