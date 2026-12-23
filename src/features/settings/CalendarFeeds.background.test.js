// 2.0.1 — subscribed calendars refresh without the Settings page: the same
// component, mounted by App with `background`. Stand-in hooks: no DOM here.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, Fragment } from 'react';

const effects = [];
vi.mock('../../lib/useConfirm.js', () => ({ useConfirm: () => async () => true }));
vi.mock('react', async (original) => ({
  ...(await original()),
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  useRef: (v) => ({ current: v }),
  useCallback: (f) => f,
  useEffect: (f) => { effects.push(f); },
}));
vi.mock('react-i18next', async (original) => ({ ...(await original()), useTranslation: () => ({ t: (k) => k }) }));
vi.stubGlobal('React', { createElement, Fragment });

const store = new Map();
vi.stubGlobal('localStorage', {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
});
let visible;
let onChange;
vi.stubGlobal('document', {
  get visibilityState() { return visible; },
  addEventListener: (type, f) => { if (type === 'visibilitychange') onChange = f; },
  removeEventListener: () => {},
});
let status = 200;
const fetched = vi.fn(async () => new Response('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a1\r\nSUMMARY:Essay\r\nDTSTART:20990110T100000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n', { status }));
vi.stubGlobal('fetch', fetched);

const { default: CalendarFeeds } = await import('./CalendarFeeds.jsx');
const subscribe = (id, over = {}) => store.set('studydesk-calendar-feeds', JSON.stringify([{ id, url: `https://x.test/${id}.ics`, label: id, ...over }]));
const dispatch = vi.fn();
const mount = (props = { background: true }) => {
  effects.length = 0;
  const out = CalendarFeeds({ state: { courses: {}, assignments: [], attachments: [] }, dispatch, session: null, showFlash: () => {}, ...props });
  effects.forEach((f) => f());
  return out;
};
const rows = () => dispatch.mock.calls.filter(([a]) => a.type === 'UPSERT_ASSIGNMENT').length;

beforeEach(() => { store.clear(); fetched.mockClear(); dispatch.mockClear(); visible = 'visible'; status = 200; });

describe('background refresh of a subscribed calendar', () => {
  it('shows nothing and brings the deadline in', async () => {
    subscribe('one');
    expect(mount()).toBeNull();
    await vi.waitFor(() => expect(rows()).toBe(1));
  });

  it('leaves a feed alone that was read less than six hours ago', async () => {
    subscribe('two', { lastFetchedAt: new Date(Date.now() - 3600_000).toISOString() });
    mount();
    await new Promise((r) => setTimeout(r, 20));
    expect(fetched).not.toHaveBeenCalled();
  });

  it('asks again when the app comes back and the feed is due, not while hidden', async () => {
    subscribe('three', { lastFetchedAt: new Date().toISOString() });
    mount();
    subscribe('three', { lastFetchedAt: new Date(Date.now() - 7 * 3600_000).toISOString() });
    visible = 'hidden'; await onChange();
    expect(fetched).not.toHaveBeenCalled();
    visible = 'visible'; await onChange();
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it('is one request when Settings is open too, and none again soon after a failure', async () => {
    subscribe('four'); status = 500;
    mount(); mount({});
    await vi.waitFor(() => expect(JSON.parse(store.get('studydesk-calendar-feeds'))[0].lastError).toBeTruthy());
    const n = fetched.mock.calls.length;
    await onChange();
    expect(fetched.mock.calls.length).toBe(n);
    expect(n).toBe(1);
  });
});
