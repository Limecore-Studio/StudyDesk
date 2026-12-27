import { describe, it, expect } from 'vitest';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import '../../i18n/index.js';
import TermWeights from './TermWeights.jsx';
import CourseScale from './CourseScale.jsx';
import KindWeights from './KindWeights.jsx';
import { scaleFor } from '../../lib/gradeScale.js';

// The test runner compiles JSX the classic way.
globalThis.React = React;

const html = (what, props) => renderToStaticMarkup(createElement(what, { onSave: () => {}, ...props })).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
const terms = [
  { id: 'y', level: 'year', parentId: null, name: '2026–27', startsOn: '2026-08-10' },
  { id: 'a', level: 'semester', parentId: 'y', name: 'Autumn', startsOn: '2026-08-10' },
  { id: 'b', level: 'semester', parentId: 'y', name: 'Spring', startsOn: '2027-01-07' },
];
const termWeights = [{ id: 'a', name: 'Autumn', from: '2026-08-10', weight: 1 }, { id: 'b', name: 'Spring', from: '2027-01-07', weight: 3 }];
const g = (id, grade, date, kind = null) => ({ id, grade, weight: 1, date, kind });
const grades = [g('1', 10, '2026-09-01', 'exam'), g('2', 14, '2027-02-01', 'test')];

describe('the terms panel (#261)', () => {
  it('shows each term with its average and its share', () => {
    expect(html(TermWeights, { course: { id: 'c', termWeights }, grades, terms })).toContain('|Autumn|10.00|25% of the course|Spring|14.00|75% of the course|');
  });
  it('a term with no grade yet is not counted yet', () => {
    expect(html(TermWeights, { course: { id: 'c', termWeights }, grades: grades.slice(0, 1), terms })).toContain('|Autumn|10.00|100% of the course|Spring|not counted yet|');
  });
  it('points to the timetable without two terms, and keeps saved terms that were deleted', () => {
    expect(html(TermWeights, { course: { id: 'c' }, grades, terms: [], onGo: () => {} })).toContain('Set up terms');
    expect(html(TermWeights, { course: { id: 'c', termWeights }, grades, terms: [] })).toContain('|Edit terms|');
  });
  it('the shares by kind follow the terms', () => {
    expect(html(KindWeights, { course: { id: 'c', termWeights, kindWeights: { exam: 1, test: 1 } }, grades, kindIds: ['exam', 'test'] }))
      .toContain('|Exam|25% of the course|Test|75% of the course|');
  });
});

describe('the scale panel (#225)', () => {
  const panel = (gradeScale) => html(CourseScale, { course: { id: 'c', gradeScale }, grades, accountLabel: 'IB 1–7', accountScale: scaleFor('ib') });
  it('names the account scale, a preset or an own range', () => {
    expect(panel(null)).toContain('Same as your account (IB 1–7)');
    expect(panel({ min: 0, max: 20, passMark: 10, direction: 'up', name: '' })).toContain('France · 0–20');
    expect(panel({ min: 1, max: 5, passMark: 4, direction: 'down', name: '' })).toContain('1–5 · pass 4 · 1 best');
  });
});
