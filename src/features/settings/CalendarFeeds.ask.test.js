// StudyDesk#528 (SD-1) — removing a feed asks first, with the number of rows
// that go, and a no leaves everything. Stand-in hooks, as in the #502 tests.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, Fragment } from 'react';
import CalendarFeeds from './CalendarFeeds.jsx';
import { reducer } from '../../lib/appReducer.js';
import * as outbox from '../../lib/outbox.js';

// `hook.at` names the wait to interrupt; `hook.run` runs once, inside it.
const hook = vi.hoisted(() => ({ at: null, run: null, async hit(name) {
  if (this.at !== name) return;
  this.at = null;
  await this.run();
} }));
const around = vi.hoisted(() => (actual, names) => ({
  ...actual,
  ...Object.fromEntries(names.map((n) => [n, async (...args) => {
    const out = await actual[n](...args);
    await hook.hit(n);
    return out;
  }])),
}));
vi.mock('../../lib/feedImport.js', async (original) => around(await original(), ['rekeyPlan', 'allIdsForEvent', 'toAssignments']));
vi.mock('../../lib/feedWithdraw.js', async (original) => around(await original(), ['withdrawnRows']));
vi.mock('../../lib/supabase.js', () => ({ supabase: {} }));
vi.mock('../../lib/sync.js', () => ({ touchedAssignments: async () => new Set(), assignmentStates: async () => [] }));
// Each question is recorded; `dialog.answer` says what is tapped.
const dialog = vi.hoisted(() => ({ asked: [], answer: async () => true }));
vi.mock('../../lib/useConfirm.js', () => ({ useConfirm: () => async (message, opts) => {
  dialog.asked.push({ message, ...opts });
  return dialog.answer(dialog.asked.length);
} }));
const page = vi.hoisted(() => ({ section: null }));
vi.mock('react', async (original) => ({
  ...(await original()),
  useState: (v) => { const value = typeof v === 'function' ? v() : v; return [value === false ? true : value, () => {}]; },
  // The component's state ref follows the stand-in app state; the section ref
  // gets whatever a test puts in `page.section`.
  useRef: (v) => (v?.assignments ? { get current() { return app; }, set current(_v) {} } : { current: v === null ? page.section : v }),
  useCallback: (f) => f,
  useEffect: () => {},
}));
vi.mock('react-i18next', async (original) => ({ ...(await original()), useTranslation: () => ({ t: (k, o) => (k === 'ask.feedBody' ? `${k} ${o.count}` : k) }) }));
// The test build compiles JSX to `React.createElement`.
vi.stubGlobal('React', { createElement, Fragment });
vi.stubGlobal('navigator', { onLine: false });

const store = new Map();
vi.stubGlobal('localStorage', {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
});

const URL_A = 'https://x.test/A.ics';
const ev = (uid) => `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${uid}\r\nDTSTART:20990110T100000\r\nEND:VEVENT\r\n`;
let body;
let status;
vi.stubGlobal('fetch', async () => {
  await hook.hit('fetch');
  return new Response(`BEGIN:VCALENDAR\r\n${body.map(ev).join('')}END:VCALENDAR\r\n`, { status });
});

let app;
let flashes;
let session;
function clicks(node, label, out = []) {
  if (Array.isArray(node)) node.forEach((n) => clicks(n, label, out));
  else if (node && typeof node === 'object') {
    const { onClick, children, 'aria-label': aria } = node.props || {};
    if (onClick && (children === label || aria === label)) out.push(onClick);
    clicks(children, label, out);
  }
  return out;
}
/** `Remove`, in the ⋯ menu of each feed row. */
function removes(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => removes(n, out));
  else if (node && typeof node === 'object') {
    const { onDelete, children } = node.props || {};
    if (onDelete) out.push(onDelete);
    removes(children, out);
  }
  return out;
}
const render = () => CalendarFeeds({ state: app, dispatch: (a) => { app = reducer(app, a); }, session, showFlash: (m) => flashes.push(m) });
const feedsNow = () => JSON.parse(store.get('studydesk-calendar-feeds'));
const listsNow = () => Object.values(JSON.parse(store.get('studydesk-calendar-feed-items'))).map((v) => v.map((i) => i.uid));

beforeEach(async () => {
  store.clear();
  outbox.clear();
  app = { courses: { X: { id: 'X', name: 'X' } }, assignments: [], exams: [], actions: [], attachments: [], grades: [] };
  flashes = [];
  session = { user: { id: 'u' } };
  status = 200;
  body = ['a1', 'a2', 'a3'];
  hook.at = null;
  dialog.asked = [];
  dialog.answer = async () => true;
  page.section = null;
  store.set('studydesk-calendar-feeds', JSON.stringify([{ id: 'A', url: URL_A, label: 'A', courseId: 'X' }]));
  await clicks(render(), 'feed.refresh')[0]();
  app.attachments = [{ id: 'f1', assignmentId: app.assignments[0].id, storagePath: 'u/x/f1' }];
  outbox.clear();
  flashes.length = 0;
});

const remove = () => removes(render())[0]();
const all = () => JSON.stringify([app.assignments, app.attachments, feedsNow(), listsNow(), outbox.queuedItems()]);
const goneRows = () => outbox.queuedItems().filter((i) => i.kind === 'delete_assignment').length;

describe('removing a calendar feed asks first', () => {
  it('asks with the number of its rows, and Cancel leaves everything', async () => {
    dialog.answer = async () => false;
    const before = all();
    await remove();
    expect(dialog.asked).toEqual([{ message: 'ask.feedBody 3', title: 'ask.feedTitle', confirmLabel: 'ask.remove' }]);
    expect(all()).toBe(before);
    expect(flashes).toEqual([]);
  });

  it('focuses the section after the only feed, with something else before its row', async () => {
    const before = { matches: () => false };
    const row = { nextElementSibling: null, previousElementSibling: before };
    page.section = { querySelector: () => row, focus: vi.fn() };
    await remove();
    await new Promise((done) => setTimeout(done, 0));
    expect(page.section.focus).toHaveBeenCalled();
  });

  it('removes as many rows as it said', async () => {
    await remove();
    expect(dialog.asked.map((a) => a.message)).toEqual(['ask.feedBody 3']);
    expect(app.assignments).toEqual([]);
    expect(app.attachments).toEqual([]);
    expect(goneRows()).toBe(3);
  });

  it('does not count rows already deleted, nor the user\'s own', async () => {
    app.assignments = [app.assignments[0], { id: 'mine', title: 'mine' }];
    await remove();
    expect(dialog.asked.map((a) => a.message)).toEqual(['ask.feedBody 1']);
    expect(app.assignments.map((a) => a.id)).toEqual(['mine']);
    expect(goneRows()).toBe(1);
  });

  it('asks with 0 when it has no rows left', async () => {
    app.assignments = [];
    await remove();
    expect(dialog.asked.map((a) => a.message)).toEqual(['ask.feedBody 0']);
    expect(feedsNow()).toEqual([]);
  });

  it.each([['yes', true], ['no', false]])('asks again when a refresh changes the number, answered %s', async (_n, second) => {
    body = ['a1', 'a2', 'a3', 'a4'];
    let before;
    dialog.answer = async (n) => {
      if (n > 1) return second;
      await clicks(render(), 'feed.refresh')[0]();
      outbox.clear();
      before = all();
      return true;
    };
    await remove();
    expect(dialog.asked.map((a) => a.message)).toEqual(['ask.feedBody 3', 'ask.feedBody 4']);
    if (second) expect([app.assignments.length, goneRows()]).toEqual([0, 4]);
    else expect(all()).toBe(before);
  });
});
