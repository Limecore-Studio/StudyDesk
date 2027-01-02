// StudyDesk#610: the rarely used course settings sit behind one closed row,
// which names the ones a course does use.
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
globalThis.React = React; // the test runner compiles JSX the classic way
await import('../../i18n/index.js');
const { default: MoreGrading } = await import('./MoreGrading.jsx');

const row = (course) => renderToStaticMarkup(createElement(MoreGrading, { course }, createElement('p', null, 'inside')));

it('is closed, and holds the settings', () => {
  const out = row({ id: 'c' });
  expect(out).toMatch(/<details class="gv2-more"><summary>/);
  expect(out).toContain('More options');
  expect(out).toContain('<p>inside</p>');
  expect(out).not.toContain('In use');
});

it('names what the course uses', () => {
  const termWeights = [{ id: 't1', name: 'Autumn', from: '2026-08-01', to: '2026-12-20', weight: 1 }];
  const out = row({ id: 'c', kindWeights: { exam: 60 }, termWeights, gradeScale: { min: 0, max: 20, passMark: 10 } });
  expect(out.replace(/[\u2066-\u2069]/g, '')).toContain('In use: Weights by kind · Terms · Grade scale');
});
