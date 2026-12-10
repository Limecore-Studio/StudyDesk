// StudyDesk#330 — start the tour from wherever it is offered (the last
// onboarding step, Settings → Help) without App holding any of it.
//
// The card is rendered into its own small React root on <body> rather than
// from App: App is the startup bundle, and the tour needs nothing of App's
// state except a way to go to a tab (`go`, App.goFirstStep), which the caller
// passes in. Strings come from the shared i18n instance and colours from the
// theme variables on the document, so a separate root looks the same.
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import Tour from './Tour.jsx';

let root = null;

export function startTour(go) {
  if (root) return; // already showing
  const el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  const close = () => {
    root?.unmount();
    root = null;
    el.remove();
  };
  root.render(createElement(Tour, { go, onClose: close }));
}
