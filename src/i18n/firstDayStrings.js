// StudyDesk#569 — the first day (fd.*), loaded with the screens that use it
// instead of at startup. Same pattern and reasons as deletionStrings.js.
// Import this module for its side effect.
import i18n from 'i18next';
import STRINGS from './firstDayStrings.json';

function register(lng) {
  const strings = STRINGS[lng];
  if (!strings || !i18n.hasResourceBundle(lng, 'translation')) return;
  i18n.addResourceBundle(lng, 'translation', { fd: strings }, true, true);
}

const registerAll = () => Object.keys(STRINGS).forEach(register);
if (i18n.isInitialized) registerAll();
else i18n.on('initialized', registerAll);
i18n.on('languageChanged', register);
