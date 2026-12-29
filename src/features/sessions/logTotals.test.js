// StudyDesk#579 — the count beside the study hours must count the same sessions.
import { it, expect } from 'vitest';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import '../../i18n/index.js';
import SessionsView from './SessionsView.jsx';

// The test runner compiles JSX the classic way.
globalThis.React = React;

it('work adds to its own total, not to the study sessions or hours', () => {
  const s = (id, activity) => ({ id, activity, subjectId: null, startedAt: `2026-12-0${id}T10:00:00Z`, durationMinutes: 60 });
  const state = { courses: {}, studySessions: [s(1, null), s(2, null), s(3, 'work')] };
  const text = renderToStaticMarkup(React.createElement(SessionsView, { state, dispatch: () => {}, showFlash: () => {} }))
    .replace(/<style>.*?<\/style>/gs, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
  expect(text).toContain('|All-time sessions|2|All-time hours|2.0h|Work, all time|1.0h|');
});
