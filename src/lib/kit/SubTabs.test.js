// StudyDesk#602: the row that switches between the views of a page.
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import SubTabs from './SubTabs.jsx';

globalThis.React = React; // the test runner compiles JSX the classic way
const html = (value) => renderToStaticMarkup(createElement(SubTabs, { label: 'View', value, onChange: () => {}, options: [['a', 'List'], ['b', 'Calendar'], ['c', 'Timetable']] }));

it('is a tab list with one tab selected, and the fill on it', () => {
  expect(html('b')).toContain('role="tablist" aria-label="View" style="--n:3;--at:1"');
  expect(html('b').match(/aria-selected="true">[^<]*/g)).toEqual(['aria-selected="true">Calendar']);
});
it('shows no fill for a value that is not there', () => {
  expect(html('x')).not.toContain('sub-tabs-fill');
});
