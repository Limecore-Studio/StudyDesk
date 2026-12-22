// limecore#147 — the sign-in screens' own strings (`si.*`), loaded with those
// screens instead of at startup. Same mechanism as passwordStrings.js: only
// languages already loaded get them, plus each one as it becomes active.
// keys.test.js counts these keys as present.
import i18n from 'i18next';
import STRINGS from './signinStrings.json';

function register(lng) {
  const strings = STRINGS[lng];
  if (!strings || !i18n.hasResourceBundle(lng, 'translation')) return;
  i18n.addResourceBundle(lng, 'translation', { si: strings }, true, true);
}

const registerAll = () => Object.keys(STRINGS).forEach(register);
if (i18n.isInitialized) registerAll();
else i18n.on('initialized', registerAll);
i18n.on('languageChanged', register);
