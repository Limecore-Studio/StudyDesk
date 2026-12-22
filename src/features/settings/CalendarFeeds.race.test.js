// Two feeds refreshed at once must both keep their own list. The component is
// called directly with stand-in hooks: there is no DOM in these tests.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, Fragment } from 'react';
import CalendarFeeds from './CalendarFeeds.jsx';

// StudyDesk#528: removing asks first. Here the answer is yes.
vi.mock('../../lib/useConfirm.js', () => ({ useConfirm: () => async () => true }));
vi.mock('react', async (original) => ({
  ...(await original()),
  // `open` starts closed; the feed rows are only built when it is open.
  useState: (v) => { const value = typeof v === 'function' ? v() : v; return [value === false ? true : value, () => {}]; },
  useRef: (v) => ({ current: v }),
  useCallback: (f) => f,
  useEffect: () => {},
}));
vi.mock('react-i18next', async (original) => ({ ...(await original()), useTranslation: () => ({ t: (k) => k }) }));

// The test build compiles JSX to `React.createElement`.
vi.stubGlobal('React', { createElement, Fragment });

const store = new Map();
vi.stubGlobal('localStorage', {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
});

const ITEMS = 'studydesk-calendar-feed-items';
const ev = (uid) => `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${uid}\r\nDTSTART:20990110T100000\r\nEND:VEVENT\r\n`;
const bodies = {};
vi.stubGlobal('fetch', async (url) => new Response(`BEGIN:VCALENDAR\r\n${bodies[url].map(ev).join('')}END:VCALENDAR\r\n`, { status: 200 }));

const feeds = ['A', 'B'].map((id) => ({ id, url: `https://x.test/${id}.ics`, label: id }));
const lists = () => Object.fromEntries(Object.entries(JSON.parse(store.get(ITEMS))).map(([k, v]) => [k, v.map((i) => i.uid)]));

/** Every element in the tree whose text is `label`, as its click handler. */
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
const render = () => CalendarFeeds({ state: { courses: {}, assignments: [], attachments: [] }, dispatch: () => {}, session: null, showFlash: () => {} });

beforeEach(() => {
  store.clear();
  store.set('studydesk-calendar-feeds', JSON.stringify(feeds));
  store.set(ITEMS, JSON.stringify({ A: [], B: [] }));
  bodies['https://x.test/A.ics'] = ['a1', 'a2'];
  bodies['https://x.test/B.ics'] = ['b1', 'b2'];
});

describe('the stored feed lists', () => {
  it('both survive two refreshes at once', async () => {
    await Promise.all(clicks(render(), 'feed.refresh').map((click) => click()));
    expect(lists()).toEqual({ A: ['a1', 'a2'], B: ['b1', 'b2'] });
  });

  it('survive a feed removed while another refreshes', async () => {
    store.set(ITEMS, JSON.stringify({ A: [{ uid: 'a1', dueDate: '2099-01-10' }], B: [] }));
    const tree = render();
    const [, refreshB] = clicks(tree, 'feed.refresh');
    const [removeA] = removes(tree);
    await Promise.all([refreshB(), removeA()]);
    expect(lists()).toEqual({ B: ['b1', 'b2'] });
  });
});
