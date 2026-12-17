// StudyDesk#330 (v1.24) — the Help page and tour strings
// (help.*), loaded with the screens that use them (onboarding, Settings, the tour)
// instead of at startup. Same pattern and reasons as deletionStrings.js:
// en.json is in the startup bundle (check:bundle-size), and a language's own
// file must be loaded before its strings are merged. keys.test.js counts these
// keys as present. Import this module for its side effect.
import i18n from 'i18next';
import STRINGS from './helpStrings.json';

function register(lng) {
  const strings = STRINGS[lng];
  if (!strings || !i18n.hasResourceBundle(lng, 'translation')) return;
  i18n.addResourceBundle(lng, 'translation', { help: strings }, true, true);
}

const registerAll = () => Object.keys(STRINGS).forEach(register);
if (i18n.isInitialized) registerAll();
else i18n.on('initialized', registerAll);
i18n.on('languageChanged', register);
