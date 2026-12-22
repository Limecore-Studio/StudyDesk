// StudyDesk#528 — the questions asked before something is deleted (ask.*),
// loaded with the views that ask instead of at startup. Same pattern and reasons
// as deletionStrings.js. keys.test.js counts these keys as present. Import this
// module for its side effect.
import i18n from 'i18next';
import STRINGS from './askStrings.json';

function register(lng) {
  const strings = STRINGS[lng];
  if (!strings || !i18n.hasResourceBundle(lng, 'translation')) return;
  i18n.addResourceBundle(lng, 'translation', { ask: strings }, true, true);
}

const registerAll = () => Object.keys(STRINGS).forEach(register);
if (i18n.isInitialized) registerAll();
else i18n.on('initialized', registerAll);
i18n.on('languageChanged', register);
