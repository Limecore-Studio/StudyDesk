// StudyDesk#502 — a refresh that finishes after its feed was removed changes
// nothing. The component is called with stand-in hooks (there is no DOM in these
// tests), and the feed is removed during each of the refresh's waits in turn.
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
// StudyDesk#528: removing asks first. Here the answer is yes.
vi.mock('../../lib/useConfirm.js', () => ({ useConfirm: () => async () => true }));
vi.mock('react', async (original) => ({
  ...(await original()),
  useState: (v) => { const value = typeof v === 'function' ? v() : v; return [value === false ? true : value, () => {}]; },
  // The component's state ref follows the stand-in app state.
  useRef: (v) => (v?.assignments ? { get current() { return app; }, set current(_v) {} } : { current: v }),
  useCallback: (f) => f,
  useEffect: () => {},
}));
vi.mock('react-i18next', async (original) => ({ ...(await original()), useTranslation: () => ({ t: (k) => k }) }));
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
const snapshot = () => ({ titles: app.assignments.map((a) => a.title).sort(), feeds: feedsNow().map((f) => f.id), lists: listsNow(), queue: outbox.queuedItems().map((i) => i.kind) });
const NOTHING = { titles: [], feeds: [], lists: [], queue: [] };

beforeEach(async () => {
  store.clear();
  outbox.clear();
  app = { courses: { X: { id: 'X', name: 'X' } }, assignments: [], exams: [], actions: [], attachments: [], grades: [] };
  flashes = [];
  session = null;
  status = 200;
  body = ['a1', 'a2', 'a3'];
  hook.at = null;
  store.set('studydesk-calendar-feeds', JSON.stringify([{ id: 'A', url: URL_A, label: 'A', courseId: 'X' }]));
  await clicks(render(), 'feed.refresh')[0]();
  // The next fetch adds one event and drops two, so every wait is reached.
  body = ['a1', 'a4'];
});

/** Refresh, tapping × during `at`; then `after`. Returns what was left then. */
async function removeDuring(at, after = async () => {}) {
  const tree = render();
  const [refresh] = clicks(tree, 'feed.refresh');
  const [remove] = removes(tree);
  let left;
  outbox.clear();
  flashes.length = 0;
  hook.at = at;
  hook.run = async () => {
    await remove();
    await after();
    outbox.clear();
    flashes.length = 0;
    left = snapshot();
  };
  await refresh();
  expect(left, `the refresh never reached ${at}`).toBeTruthy();
  return left;
}

describe.each([['guest', null], ['signed in', { user: { id: 'u' } }]])('a feed removed while it refreshes, %s (#502)', (_n, who) => {
  beforeEach(async () => { session = who; });

  it.each(['fetch', 'rekeyPlan', 'allIdsForEvent', 'toAssignments', 'withdrawnRows'])('during %s: nothing comes back', async (at) => {
    const left = await removeDuring(at);
    expect(left).toEqual(NOTHING);
    expect(snapshot()).toEqual(NOTHING);
    expect(flashes).toEqual([]);
  });

  it.each(['fetch', 'rekeyPlan', 'toAssignments', 'withdrawnRows'])('during %s, then added again: the old refresh touches nothing', async (at) => {
    const left = await removeDuring(at, async () => {
      store.set('studydesk-calendar-feeds', JSON.stringify([{ id: 'A2', url: URL_A, label: 'A', courseId: 'X' }]));
      await clicks(render(), 'feed.refresh')[0]();
    });
    expect(left.titles).toEqual(['a1', 'a4']);
    expect(snapshot()).toEqual(left);
    expect(flashes).toEqual([]);
  });

  it('removed just before the fetch lands: nothing comes back', async () => {
    const tree = render();
    let land;
    hook.at = 'fetch';
    hook.run = () => new Promise((r) => { land = r; });
    const refreshing = clicks(tree, 'feed.refresh')[0]();
    await new Promise((r) => setTimeout(r, 0));
    // The fetch lands during the removal's own wait.
    hook.at = 'allIdsForEvent';
    hook.run = async () => { land(); await refreshing; };
    await removes(tree)[0]();
    outbox.clear();
    expect(snapshot()).toEqual(NOTHING);
  });
});

it('a failed fetch for a removed feed says nothing', async () => {
  status = 500;
  await removeDuring('fetch');
  expect(flashes).toEqual([]);
});
