// StudyDesk#524 — the words the main process shows: the tray menu and the
// page the browser lands on after sign-in. The renderer has the translations
// and sends them over (src/lib/desktopLabels.js); until it has, English.
// Pure: no Electron.
'use strict';

const DEFAULTS = {
  lang: 'en',
  dir: 'ltr',
  widget: 'Glance widget',
  open: 'Open StudyDesk',
  quit: 'Quit',
  signedIn: 'Signed in',
  signedInBody: 'You can close this tab and go back to StudyDesk.',
  failed: 'Sign-in failed',
  failedBody: 'Close this tab and try again from StudyDesk.',
};

let current = DEFAULTS;

const labels = () => current;

/** Takes only the known keys, and only short non-empty strings. */
function setLabels(next) {
  current = Object.fromEntries(Object.entries(DEFAULTS).map(([key, fallback]) => {
    const value = next?.[key];
    return [key, typeof value === 'string' && value && value.length <= 200 ? value : fallback];
  }));
}

const escape = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function callbackPage(ok) {
  const l = Object.fromEntries(Object.entries(current).map(([k, v]) => [k, escape(v)]));
  return `<!doctype html>
<html lang="${l.lang}" dir="${l.dir}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>StudyDesk</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
       background:#f5f2ed;color:#1a1814;font:16px/1.6 system-ui,sans-serif;text-align:center;padding:24px;}
  h1{font-size:20px;margin:0 0 8px;} p{margin:0;color:#6b6560;font-size:14px;}
</style></head><body><div>
  <h1>${ok ? l.signedIn : l.failed}</h1>
  <p>${ok ? l.signedInBody : l.failedBody}</p>
</div></body></html>`;
}

module.exports = { labels, setLabels, callbackPage };
