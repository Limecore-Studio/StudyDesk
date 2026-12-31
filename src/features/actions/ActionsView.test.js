// StudyDesk#598: Next Up with nothing ahead asks what is due next, also when
// old deadlines are still open, and never hides what it listed before.
import * as React from 'react';
import { createElement } from 'react';
import { prerenderToNodeStream } from 'react-dom/static';
import { beforeEach, expect, it, vi } from 'vitest';
import { INITIAL } from '../../lib/appReducer.js';
import { toLocalISO } from '../../lib/dates.js';

const store = new Map();
vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
globalThis.React = React; // the test runner compiles JSX the classic way
await import('../../i18n/index.js');
const { ConfirmContext } = await import('../../lib/useConfirm.js');
const { default: ActionsView } = await import('./ActionsView.jsx');
beforeEach(() => store.clear());

const day = (n) => toLocalISO(new Date(Date.now() + n * 86400000));
const row = (id, n, o) => ({ id, courseId: 'c1', title: id, dueDate: day(n), done: false, topics: [], ...o });
async function page(state) {
  const el = createElement(ConfirmContext.Provider, { value: async () => true },
    createElement(ActionsView, { state: { ...INITIAL, courses: { c1: { id: 'c1', name: 'Physics', color: '#123' } }, ...state }, dispatch() {}, showFlash() {} }));
  const { prelude } = await prerenderToNodeStream(el);
  let html = '';
  for await (const part of prelude) html += part;
  return { form: html.includes('due next?'), past: /(\d+) past deadline/.exec(html)?.[1] ?? null, has: (s) => html.includes(s) };
}

it('only past deadlines: the form, and how many are open', async () => {
  const p = await page({ assignments: [row('Essay', -9)], exams: [row('Mechanics', -3)] });
  expect([p.form, p.past]).toEqual([true, '2']);
});
it('a mix: the list and the past ones, no form', async () => {
  const p = await page({ assignments: [row('Essay', -9), row('Reading', 2)] });
  expect([p.form, p.past, p.has('Physics: Reading')]).toEqual([false, '1', true]);
});
it('none: the form alone', async () => {
  const p = await page({ assignments: [row('Essay', -9, { done: true })] });
  expect([p.form, p.past]).toEqual([true, null]);
});
it('tasks and today’s blocks stay on the page when nothing is ahead', async () => {
  const actions = [{ id: 't1', text: 'Buy pens', bucket: 'today', done: false }];
  for (const assignments of [[row('Essay', -9)], []]) {
    const p = await page({ assignments, actions });
    expect([p.form, p.has('Buy pens')]).toEqual([true, true]);
  }
});
