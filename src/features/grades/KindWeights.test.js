import { describe, it, expect } from 'vitest';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import '../../i18n/index.js';
import KindWeights from './KindWeights.jsx';

// The test runner compiles JSX the classic way.
globalThis.React = React;

// StudyDesk#444 — the panel shows the shares the average really uses.
const panel = (grades, kindWeights = { exam: 60, test: 30, oral: 10 }) => renderToStaticMarkup(
  createElement(KindWeights, { course: { id: 'c', kindWeights }, grades, kindIds: ['exam', 'test', 'oral'], onSave: () => {} }),
);
const rows = (html) => [...html.matchAll(/<li><span>([^<]+)<\/span><span>([^<]+)<\/span><\/li>/g)].map((m) => [m[1], m[2]]);
const g = (id, kind) => ({ id, grade: 5, weight: 1, kind });

describe('weights by kind: the shares shown', () => {
  it('shares only between the kinds that have grades', () => {
    expect(rows(panel([g('a', 'exam'), g('b', 'test')]))).toEqual([
      ['Exam', '67% of the course'], ['Test', '33% of the course'], ['Oral / participation', 'not counted yet'],
    ]);
  });
  it('shows the split as set up while the course has no grades', () => {
    expect(rows(panel([])).map((r) => r[1])).toEqual(['60% of the course', '30% of the course', '10% of the course']);
  });
  it('says a kind set to 0 does not count, and counts no grade as left out when the average counts them all', () => {
    const html = panel([g('a', null)], { exam: 100, test: 0 });
    expect(rows(html)).toEqual([['Exam', 'not counted yet'], ['Test', 'does not count']]);
    expect(html).not.toContain('Left out');
  });
});
