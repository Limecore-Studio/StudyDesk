// StudyDesk#605: someone whose courses are all archived has to see that, on
// every page that would otherwise look empty, and homework still due stays.
import * as React from 'react';
import { createElement } from 'react';
import { prerenderToNodeStream } from 'react-dom/static';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reducer, INITIAL } from '../../lib/appReducer.js';
import { toLocalISO } from '../../lib/dates.js';

const store = new Map();
vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
// Grades reaches the server client, which needs these at import.
vi.stubGlobal('window', { location: { origin: 'http://localhost', hash: '', search: '', pathname: '/' }, addEventListener() {}, removeEventListener() {} });
vi.mock('../../lib/supabase.js', () => ({ supabase: {}, isNative: false, OAUTH_REDIRECT_URL: '' }));
vi.mock('../../lib/outbox.js', async (original) => ({ ...(await original()), enqueue: vi.fn() }));
globalThis.React = React; // the test runner compiles JSX the classic way
const { default: i18n } = await import('../../i18n/index.js');
const outbox = await import('../../lib/outbox.js');
const { ConfirmContext } = await import('../../lib/useConfirm.js');
const { default: ActionsView } = await import('../actions/ActionsView.jsx');
const { default: PlanView } = await import('./PlanView.jsx');
const { default: GradesPage } = await import('../grades/GradesView.jsx');
const { restoreCourses } = await import('../../lib/restoreCourses.js');
const { openWork, openWorkText, archivedGroups } = await import('../../lib/termArchive.js');
const { nextUpAsk } = await import('../../lib/nextUpAsk.js');
beforeEach(() => store.clear());

const day = (n) => toLocalISO(new Date(Date.now() + n * 86400000));
const course = (id, name, o) => ({ id, name, color: '#123', ...o });
const gone = { archivedAt: '2026-12-20T10:00:00.000Z' };
const row = (id, o) => ({ id, courseId: 'c1', title: id, dueDate: day(3), done: false, topics: [], ...o });
const make = (state) => ({ ...INITIAL, courses: { c1: course('c1', 'Physics', gone), c2: course('c2', 'History', gone) }, ...state });

async function html(view, state) {
  const el = createElement(ConfirmContext.Provider, { value: async () => true },
    createElement(view, { state: make(state), dispatch() {}, showFlash() {} }));
  const { prelude } = await prerenderToNodeStream(el);
  let out = '';
  for await (const part of prelude) out += part;
  return out;
}

const ALL = 'All your courses are archived';

describe('every course archived', () => {
  it('Next Up says so and offers them back', async () => {
    const out = await html(ActionsView, {});
    expect(out).toContain(ALL);
    expect(out).toContain('Restore courses');
  });
  it('Next Up still lists what is due', async () => {
    const out = await html(ActionsView, { assignments: [row('Reading')], exams: [row('Mechanics')] });
    expect(out).toContain(ALL);
    expect(out).toContain('Physics: Reading');
    expect(out).toContain('Mechanics');
  });
  it('Next Up with only old deadlines has no form with nowhere to put one', async () => {
    const out = await html(ActionsView, { assignments: [row('Essay', { dueDate: day(-9) })] });
    expect(out).toContain(ALL);
    expect(out).not.toContain('due next?');
  });
  it('Plan says so instead of asking for a course', async () => {
    const out = await html(PlanView, {});
    expect(out).toContain(ALL);
    expect(out).not.toContain('Add a course to plan');
    expect(out).toContain('Archived (2)');
  });
  it('Grades says so instead of “No courses yet”', async () => {
    const out = await html(GradesPage, {});
    expect(out).toContain(ALL);
    expect(out).not.toContain('No courses yet');
  });
});

describe('some courses archived', () => {
  const courses = { c1: course('c1', 'Physics', gone), c2: course('c2', 'History') };
  it('Plan has a row for them and keeps them out of the list', async () => {
    const out = await html(PlanView, { courses });
    expect(out).toContain('Archived (1)');
    expect(out).not.toContain(ALL);
    expect(out).not.toContain('Physics');
  });
});

it('restoring brings the courses back here and queues it for the server', () => {
  let state = make({});
  const list = Object.values(state.courses);
  restoreCourses(list, { dispatch: (a) => { state = reducer(state, a); }, session: { user: {} } });
  expect(Object.values(state.courses).map((c) => c.archivedAt)).toEqual([null, null]);
  expect(archivedGroups(state.courses)).toEqual([]);
  expect(outbox.enqueue).toHaveBeenCalledWith('archive_courses', expect.objectContaining({ at: null }));
});

it('says how much is still open before archiving', () => {
  const work = openWork(['c1'], [row('a'), row('b'), row('done', { done: true }), row('other', { courseId: 'c2' })], [row('e')]);
  expect(work).toEqual({ assignments: 2, exams: 1 });
  expect(openWorkText(i18n.t.bind(i18n), work)).toContain('2 assignments and 1 exam');
  expect(openWorkText(i18n.t.bind(i18n), openWork(['c9'], [row('a')], []))).toBe('');
});

it('Next Up does not ask what else is due when there is no course to put it in', () => {
  store.set('studydesk-first-day', JSON.stringify({ on: toLocalISO(new Date()), more: true }));
  const state = make({ assignments: [row('Reading')], grades: [{}], studySessions: [{}] });
  expect(nextUpAsk(state, { native: false })).not.toBe('more');
  expect(nextUpAsk({ ...state, courses: { c1: course('c1', 'Physics') } }, { native: false })).toBe('more');
});
