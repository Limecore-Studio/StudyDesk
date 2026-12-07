// limecore#136 (v1.23) — the account-deletion strings (deletion.*), loaded
// with the screens that use them (Settings and the pending-deletion banner)
// instead of at startup. Same pattern and reasons as passwordStrings.js:
// en.json is in the startup bundle (check:bundle-size), and a language's own
// file must be loaded before its strings are merged. keys.test.js counts these
// keys as present. Import this module for its side effect.
import i18n from 'i18next';
import STRINGS from './deletionStrings.json';

function register(lng) {
  const strings = STRINGS[lng];
  if (!strings || !i18n.hasResourceBundle(lng, 'translation')) return;
  i18n.addResourceBundle(lng, 'translation', { deletion: strings }, true, true);
}

const registerAll = () => Object.keys(STRINGS).forEach(register);
if (i18n.isInitialized) registerAll();
else i18n.on('initialized', registerAll);
i18n.on('languageChanged', register);
