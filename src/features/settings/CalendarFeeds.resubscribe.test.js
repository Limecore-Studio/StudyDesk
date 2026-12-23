// StudyDesk#506 — a feed removed and added again while signed in keeps its
// homework, on the server and on every device; what the user deleted one by one
// does not come back. Two devices run the real component (with stand-in hooks:
// there is no DOM), reducer, queue, push diff, pull and merge against a stand-in
// server with the write guard of 20260925_lww_clamp_delete_wins.sql.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, Fragment } from 'react';
import { readFileSync } from 'node:fs';

const S = vi.hoisted(() => ({ rows: {}, failing: new Set() }));
const hooks = vi.hoisted(() => ({ slots: [], at: 0 }));

vi.mock('../../lib/supabase.js', () => {
  // set_updated_at(): clamp a future stamp; a delete always lands; anything
  // else, a revival included, is last-writer-wins. Only sent columns change.
  const guard = (old, patch) => {
    const now = Date.now();
    const at = Math.min(Date.parse(patch.updated_at ?? old.updated_at), now);
    const deletes = !old.deleted_at && patch.deleted_at;
    if (!deletes && at < Math.min(Date.parse(old.updated_at), now)) return;
    Object.assign(old, patch, {
      updated_at: new Date(deletes ? Math.max(at, Math.min(Date.parse(old.updated_at), now)) : at).toISOString(),
    });
  };
  const from = (table) => {
    const filters = []; let op = 'select'; let patch; let max = 1000;
    const rows = () => (S.rows[table] ??= []);
    const hit = () => rows().filter((r) => filters.every((f) => f(r)));
    const run = async () => {
      if (S.failing.has(`${op} ${table}`)) return { data: null, error: new Error('500') };
      if (op === 'update') { for (const r of hit()) guard(r, patch); return { error: null }; }
      if (op === 'upsert') {
        const old = rows().find((r) => r.id === patch.id);
        if (old) guard(old, patch); else rows().push({ deleted_at: null, ...patch });
        return { error: null };
      }
      const all = hit().sort((a, z) => (a.id < z.id ? -1 : 1)).map((r) => ({ ...r }));
      return { data: all.slice(0, max), error: null, count: all.length };
    };
    const q = {
      select: () => q, order: () => q, limit: (n) => { max = n; return q; },
      eq: (c, v) => { filters.push((r) => r[c] === v); return q; },
      gt: (c, v) => { filters.push((r) => r[c] > v); return q; },
      in: (c, v) => { filters.push((r) => v.includes(r[c])); return q; },
      update: (p) => { op = 'update'; patch = p; return q; },
      upsert: (p) => { op = 'upsert'; patch = p; return q; },
      then: (ok, no) => run().then(ok, no),
    };
    return q;
  };
  const user = { id: 'u' };
  return { supabase: { from, storage: { from: () => ({ remove: async () => ({ error: null }) }) }, auth: {
    getUser: async () => ({ data: { user } }), getSession: async () => ({ data: { session: { user } } }),
  } } };
});
// StudyDesk#528: removing asks first. Here the answer is yes.
vi.mock('../../lib/useConfirm.js', () => ({ useConfirm: () => async () => true }));
vi.mock('react', async (original) => ({
  ...(await original()),
  // Hooks that keep their values between calls of the component.
  useState: (v) => {
    const i = hooks.at++;
    if (!(i in hooks.slots)) hooks.slots[i] = typeof v === 'function' ? v() : v === false ? true : v;
    return [hooks.slots[i], (next) => { hooks.slots[i] = typeof next === 'function' ? next(hooks.slots[i]) : next; }];
  },
  useRef: (v) => (v?.assignments ? { get current() { return device.state; }, set current(_v) {} } : { current: v }),
  useCallback: (f) => f,
  useEffect: () => {},
}));
vi.mock('react-i18next', async (original) => ({ ...(await original()), useTranslation: () => ({ t: (k) => k }) }));
// The test build compiles JSX to `React.createElement`.
vi.stubGlobal('React', { createElement, Fragment });

let device;
vi.stubGlobal('localStorage', {
  getItem: (k) => (device.store.has(k) ? device.store.get(k) : null),
  setItem: (k, v) => device.store.set(k, String(v)),
  removeItem: (k) => device.store.delete(k),
  key: (i) => [...device.store.keys()][i] ?? null,
  get length() { return device.store.size; },
});
const online = (on) => vi.stubGlobal('navigator', { onLine: on });

const URL_A = 'https://x.test/a.ics';
let body;
const ev = (uid) => `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${body[uid]}\r\nDTSTART:20990110T100000\r\nEND:VEVENT\r\n`;
vi.stubGlobal('fetch', async () => new Response(`BEGIN:VCALENDAR\r\n${Object.keys(body).map(ev).join('')}END:VCALENDAR\r\n`, { status: 200 }));

let app;
async function launch() {
  vi.resetModules();
  app = {
    CalendarFeeds: (await import('./CalendarFeeds.jsx')).default,
    sync: await import('../../lib/sync.js'),
    outbox: await import('../../lib/outbox.js'),
    merge: await import('../../lib/merge.js'),
    push: await import('../../lib/pushDiff.js'),
    stamps: await import('../../lib/syncStamps.js'),
    edit: await import('../../lib/editStamp.js'),
    reducer: (await import('../../lib/appReducer.js')).reducer,
    wipe: await import('../../lib/accountWipe.js'),
    revive: await import('../../lib/feedRevive.js'),
  };
}

const newDevice = (signedIn = true) => ({
  store: new Map(),
  session: signedIn ? { user: { id: 'u' } } : null,
  stamps: null,
  state: { courses: { X: { id: 'X', name: 'Maths' }, Y: { id: 'Y', name: 'Art' } }, grades: [], assignments: [], exams: [], actions: [], attachments: [], studySessions: [] },
});
function switchTo(d) {
  if (device !== d) app.edit.resetEditStamps();
  device = d;
  hooks.slots = [];
}

/** What `useCloudPushers` does after a render. */
function pushDiffs() {
  if (!device.session) return;
  const next = app.push.snapshotPushState(device.state);
  for (const o of app.push.diffPushes(device.base, next, device.state, device.stamps)) app.outbox.enqueue(o.kind, o.payload);
  device.base = next;
}
let flashes;
function dispatch(action) {
  device.base ??= app.push.snapshotPushState(device.state);
  device.state = app.reducer(device.state, action);
  queueMicrotask(pushDiffs);
}
function render() {
  hooks.at = 0;
  return app.CalendarFeeds({ state: device.state, dispatch, session: device.session, showFlash: (m) => flashes.push(m) });
}
function find(node, match, out = []) {
  if (Array.isArray(node)) node.forEach((n) => find(n, match, out));
  else if (node?.props) { if (match(node)) out.push(node); find(node.props.children, match, out); }
  return out;
}
const button = (label) => find(render(), (n) => n.props.onClick && (n.props.children === label || n.props['aria-label'] === label))[0];

/** So that what comes next is stamped later. */
const tick = () => new Promise((r) => setTimeout(r, 5));
/** An edit on this device, sent. */
async function edit(title, patch) {
  await tick();
  const next = { ...device.state, assignments: device.state.assignments.map((a) => (a.title === title ? { ...a, ...patch, updatedAt: new Date().toISOString() } : a)) };
  device.state = next;
  device.base = app.push.snapshotPushState(next);
  app.outbox.enqueue('upsert_assignment', next.assignments.find((a) => a.title === (patch.title ?? title)));
  await settle();
  await tick();
}
const serverRow = (title) => S.rows.assignments.find((r) => r.title === title);
/** Signs in on a device that was a guest. */
function signIn() {
  device.session = { user: { id: 'u' } };
  device.base = undefined;
  hooks.slots = [];
}
/** Sends what is queued. */
async function settle() {
  for (let i = 0; i < 8; i += 1) {
    await new Promise((r) => setTimeout(r, 0));
    await app.outbox.drain();
  }
}
async function subscribe(course = '') {
  find(render(), (n) => n.props.type === 'url' && n.props.onChange)[0].props.onChange(URL_A);
  if (course) find(render(), (n) => n.props.label === 'feed.courseLabel')[0].props.onChange(course);
  await button('feed.subscribe').props.onClick();
  await settle();
}
async function refresh() { await button('feed.refresh').props.onClick(); await settle(); }
async function unsubscribe() { await find(render(), (n) => n.props.onDelete)[0].props.onDelete(); await settle(); }
/** As AsgnItem does once its undo window has closed. */
async function deleteByHand(title) {
  const { id } = device.state.assignments.find((a) => a.title === title);
  device.state = app.reducer(device.state, { type: 'DELETE_ASSIGNMENT', id });
  device.base = app.push.snapshotPushState(device.state);
  const at = Date.now();
  app.revive.rememberDeleted?.([id], 'user', at);
  app.outbox.enqueue('delete_assignment', { id, at });
  await settle();
  await tick();
}
/** One full pull, in the order App.jsx runs it. */
async function pull() {
  const pulled = await app.sync.pullAllStudyData();
  const remote = app.push.withoutQueuedDeletes(pulled, app.outbox.queuedItems());
  device.stamps = app.stamps.stampsFromPull(remote);
  device.base ??= app.push.snapshotPushState(device.state);
  device.state = app.merge.applyRemotePull(device.state, remote);
  pushDiffs();
  await settle();
}

const titles = () => device.state.assignments.map((a) => a.title).sort();
const onServer = () => (S.rows.assignments || []).filter((r) => !r.deleted_at).map((r) => r.title).sort();
const queued = () => app.outbox.queuedItems().map((i) => i.kind);
const ALL = ['one', 'three', 'two'];

let A;
let B;
beforeEach(async () => {
  body = { u1: 'one', u2: 'two', u3: 'three' };
  S.rows = {
    subjects: ['X', 'Y'].map((id) => ({ id, name: id, updated_at: '2026-01-01T00:00:00.000Z', deleted_at: null })),
    assignments: [],
  };
  S.failing = new Set();
  flashes = [];
  online(true);
  device = { store: new Map() };
  await launch();
  A = newDevice();
  B = newDevice();
  switchTo(A);
});

/** Comes back, and stays through a pull and a refresh, here and on B. */
async function expectKept(want = ALL) {
  expect(titles()).toEqual(want);
  expect(onServer()).toEqual(want);
  await pull();
  await refresh();
  await pull();
  expect(titles()).toEqual(want);
  expect(onServer()).toEqual(want);
  expect(queued()).toEqual([]);
  switchTo(B);
  await pull();
  expect(titles()).toEqual(want);
}

describe('removing a feed and adding it again (#506)', () => {
  it('keeps the homework, with its ticks and notes', async () => {
    await subscribe('X');
    const one = device.state.assignments.find((a) => a.title === 'one').id;
    device.base = app.push.snapshotPushState(device.state);
    dispatch({ type: 'TOGGLE_ASSIGNMENT', id: one });
    dispatch({ type: 'UPDATE_ASSIGNMENT', id: one, patch: { notes: 'mine' }, notes: 'mine' });
    await settle();
    await pull();
    const ticked = () => device.state.assignments.find((a) => a.title === 'one').done;
    const wasTicked = ticked();
    await unsubscribe();
    await pull();
    expect(onServer()).toEqual([]);
    await subscribe('X');
    expect(ticked()).toBe(wasTicked);
    expect(S.rows.assignments.find((r) => r.id === one)).toMatchObject({ done: wasTicked, deleted_at: null });
    await expectKept();
  });

  it('keeps it when "No course" is left chosen, in the course each was in', async () => {
    await subscribe('Y');
    await unsubscribe();
    await subscribe();
    expect(device.state.assignments.map((a) => a.courseId)).toEqual(['Y', 'Y', 'Y']);
    await expectKept();
  });

  it('keeps it when the removal is still unsent', async () => {
    await subscribe('X');
    online(false);
    await unsubscribe();
    await subscribe('X');
    online(true);
    await settle();
    await expectKept();
  });

  it('keeps it when nothing at all had been sent', async () => {
    online(false);
    await subscribe('X');
    await unsubscribe();
    await subscribe('X');
    online(true);
    await settle();
    await expectKept();
  });

  it('keeps it when a write fails and is retried after a restart', async () => {
    await subscribe('X');
    await unsubscribe();
    S.failing.add('upsert assignments');
    await subscribe('X');
    expect(onServer()).toEqual([]);
    // A pull before the send does not take the rows away.
    await pull();
    expect(titles()).toEqual(ALL);
    S.failing.clear();
    await launch();
    hooks.slots = [];
    // Out of attempts by now; this is Settings' "retry".
    expect(app.outbox.getStatus().stuck).toBe(3);
    await app.outbox.drain({ force: true });
    await settle();
    await expectKept();
  });

  it('keeps it across a restart between removing and adding', async () => {
    await subscribe('X');
    online(false);
    await unsubscribe();
    await launch();
    hooks.slots = [];
    online(true);
    await subscribe('X');
    await expectKept();
  });

  it('keeps it with a single event', async () => {
    body = { u1: 'one' };
    await subscribe('X');
    await unsubscribe();
    await subscribe('X');
    await expectKept(['one']);
  });

  it('brings an edit made before the send along with the revival', async () => {
    await subscribe('X');
    await unsubscribe();
    online(false);
    await subscribe('X');
    const one = device.state.assignments.find((a) => a.title === 'one').id;
    dispatch({ type: 'TOGGLE_ASSIGNMENT', id: one });
    await Promise.resolve();
    online(true);
    await settle();
    expect(S.rows.assignments.find((r) => r.id === one)).toMatchObject({ done: true, deleted_at: null });
    await expectKept();
  });

  it('leaves a row deleted when the user deletes it before the send', async () => {
    await subscribe('X');
    await unsubscribe();
    online(false);
    await subscribe('X');
    await deleteByHand('two');
    online(true);
    await settle();
    await expectKept(['one', 'three']);
  });
});

describe('two devices (#506)', () => {
  it.each([['had never synced', false], ['had not pulled the removal', true]])('removed on A, added on B which %s', async (_n, synced) => {
    await subscribe('X');
    if (synced) { switchTo(B); await pull(); switchTo(A); }
    await unsubscribe();
    switchTo(B);
    await subscribe('X');
    await expectKept();
    switchTo(A);
    await pull();
    expect(titles()).toEqual(ALL);
  });

  it('stays removed for a device that is still subscribed, until it adds the feed again', async () => {
    await subscribe('X');
    switchTo(B);
    await subscribe('X');
    switchTo(A);
    await unsubscribe();
    switchTo(B);
    await refresh();
    await pull();
    await refresh();
    body = { u1: 'one renamed', u2: 'two', u3: 'three' };
    await refresh();
    await pull();
    expect(titles()).toEqual([]);
    expect(onServer()).toEqual([]);
    await unsubscribe();
    await subscribe('X');
    expect(titles()).toEqual(['one renamed', 'three', 'two']);
    expect(onServer()).toEqual(['one renamed', 'three', 'two']);
  });

  it('still takes a delete made elsewhere after an unsent re-add', async () => {
    await subscribe('X');
    switchTo(B);
    await pull();
    switchTo(A);
    await unsubscribe();
    S.failing.add('upsert assignments');
    await subscribe('X');
    const later = new Date(Date.now() + 5).toISOString();
    await new Promise((r) => setTimeout(r, 10));
    for (const r of S.rows.assignments) Object.assign(r, { deleted_at: later, updated_at: later });
    await pull();
    expect(titles()).toEqual([]);
    S.failing.clear();
    await app.outbox.drain({ force: true });
    await settle();
    expect(onServer()).toEqual([]);
  });

  it('keeps everything this device removed, though the other added an event meanwhile', async () => {
    await subscribe('X');
    switchTo(B);
    await subscribe('X');
    switchTo(A);
    await unsubscribe();
    switchTo(B);
    await pull();
    body = { ...body, u4: 'four' };
    await refresh();
    switchTo(A);
    await subscribe('X');
    await expectKept(['four', 'one', 'three', 'two']);
  });
});

describe('homework deleted one by one (#506)', () => {
  it('stays deleted through a removal and re-adding on the same device', async () => {
    await subscribe('X');
    await deleteByHand('two');
    await unsubscribe();
    await subscribe('X');
    await expectKept(['one', 'three']);
  });

  it('stays deleted through the same, all unsent', async () => {
    await subscribe('X');
    online(false);
    await deleteByHand('two');
    await unsubscribe();
    await subscribe('X');
    online(true);
    await settle();
    await expectKept(['one', 'three']);
  });

  it('stays deleted, and is not shown, on a device that adds the feed', async () => {
    await subscribe('X');
    await deleteByHand('two');
    switchTo(B);
    await subscribe('X');
    expect(titles()).toEqual(['one', 'three']);
    await expectKept(['one', 'three']);
  });

  it('is not brought back by a refresh or a mapping change', async () => {
    await subscribe('X');
    await deleteByHand('two');
    await refresh();
    body = { ...body, u2: 'two renamed' };
    await refresh();
    const sheet = () => find(render(), (n) => n.props.onSave)[0];
    hooks.slots[5] = JSON.parse(device.store.get('studydesk-calendar-feeds'))[0];
    await sheet().props.onSave({});
    await settle();
    expect(onServer()).toEqual(['one', 'three']);
    expect(app.outbox.queuedItems()).toEqual([]);
  });
});

describe('when the server cannot be asked (#506)', () => {
  it('imports nothing, says so, and the next refresh is still the first import', async () => {
    await subscribe('X');
    await unsubscribe();
    S.failing.add('select assignments');
    await subscribe('X');
    expect(titles()).toEqual([]);
    expect(queued()).toEqual([]);
    expect(flashes.at(-1)).toBe('feed.err.account');
    expect(find(render(), (n) => n.props.className === 'feed-row-err')).toHaveLength(1);
    S.failing.clear();
    await launch();
    hooks.slots = [];
    await refresh();
    await expectKept();
  });
});

describe('an event withdrawn from the feed and listed again (#508)', () => {
  it.each([['as it was', 'two'], ['moved to a new date', 'two moved']])('brings the assignment back, %s', async (_n, title) => {
    await subscribe('X');
    const all = body;
    body = { u1: 'one', u3: 'three' };
    await refresh();
    expect(onServer()).toEqual(['one', 'three']);
    await tick();
    body = { ...all, u2: title };
    await refresh();
    await expectKept(['one', 'three', title].sort());
  });

  it('does not bring back one the user deleted before it was withdrawn', async () => {
    await subscribe('X');
    const all = body;
    await deleteByHand('two');
    body = { u1: 'one', u3: 'three' };
    await refresh();
    body = all;
    await refresh();
    await expectKept(['one', 'three']);
  });
});

describe('a device that is not up to date (#509)', () => {
  it('adding the feed does not write over edits made elsewhere', async () => {
    await subscribe('X');
    await edit('one', { title: 'my title', courseId: 'Y', dueDate: '2099-02-02' });
    switchTo(B);
    await subscribe('X');
    expect(serverRow('my title')).toMatchObject({ subject_id: 'Y', due_date: '2099-02-02' });
    expect(titles()).toEqual(['my title', 'three', 'two']);
  });

  it('a refresh applies the feed change on top of them', async () => {
    await subscribe('X');
    switchTo(B);
    await subscribe('X');
    switchTo(A);
    await edit('one', { notes: 'mine', done: true });
    switchTo(B);
    body = { ...body, u1: 'one moved' };
    await refresh();
    expect(serverRow('one moved')).toMatchObject({ notes: 'mine', done: true });
  });

  it('brings a removed row back from the newest copy, tick and notes included', async () => {
    await subscribe('X');
    switchTo(B);
    await pull();
    switchTo(A);
    await edit('one', { notes: 'mine', done: true });
    await unsubscribe();
    switchTo(B);
    await subscribe('X');
    expect(serverRow('one')).toMatchObject({ notes: 'mine', done: true, deleted_at: null });
    expect(device.state.assignments.find((a) => a.title === 'one')).toMatchObject({ notes: 'mine', done: true });
  });
});

describe('a record of a removal and later deletes (#510)', () => {
  it('leaves deleted what was deleted on another device since', async () => {
    await subscribe('X');
    await unsubscribe();
    await tick();
    switchTo(B);
    await subscribe('X');
    await deleteByHand('two');
    switchTo(A);
    await pull();
    await subscribe('X');
    await expectKept(['one', 'three']);
  });

  it('keeps everything deleted by hand deleted on this device', async () => {
    await subscribe('X');
    for (const title of ALL) await deleteByHand(title);
    await unsubscribe();
    await subscribe('X');
    await expectKept([]);
  });

  it('brings back what it cannot tell apart, on a device that saw no delete', async () => {
    await subscribe('X');
    await deleteByHand('two');
    await unsubscribe();
    switchTo(B);
    await subscribe('X');
    expect(titles()).toEqual(ALL);
    expect(onServer()).toEqual(ALL);
  });

  it('the assignment card records a delete by hand, with the time it sends', () => {
    const card = readFileSync(new URL('../plan/AsgnItem.jsx', import.meta.url), 'utf8');
    expect(card).toContain('rememberDeleted([asgn.id],"user",at)');
    expect(card).toContain('["delete_assignment",{id:asgn.id,at}]');
  });
});

describe('a guest who signs in (#511)', () => {
  const guestThenSignIn = async () => {
    const g = newDevice(false);
    switchTo(g);
    await subscribe('X');
    return g;
  };

  it('keeps the homework of a feed the account had removed', async () => {
    await subscribe('X');
    await unsubscribe();
    await tick();
    await guestThenSignIn();
    signIn();
    await refresh();
    await expectKept();
  });

  it('works for an account that never had the feed', async () => {
    await guestThenSignIn();
    signIn();
    await refresh();
    await expectKept();
  });

  it('does not bring back what the guest deleted', async () => {
    await guestThenSignIn();
    await deleteByHand('two');
    signIn();
    await refresh();
    expect(titles()).toEqual(['one', 'three']);
    expect(onServer()).toEqual(['one', 'three']);
  });
});

describe('an item deleted while the server is being asked', () => {
  it('stays deleted, though it is the only one', async () => {
    body = { u1: 'one' };
    await subscribe('X');
    switchTo(B);
    await pull();
    // Removed elsewhere meanwhile: this import would bring it back.
    switchTo(A);
    await unsubscribe();
    switchTo(B);
    const asked = app.sync.assignmentStates;
    const spy = vi.spyOn(app.sync, 'assignmentStates').mockImplementationOnce(async (ids) => {
      const rows = await asked(ids);
      await deleteByHand('one');
      return rows;
    });
    await subscribe('X');
    spy.mockRestore();
    expect(titles()).toEqual([]);
    expect(onServer()).toEqual([]);
  });
});

describe('the server cannot be asked on a later refresh', () => {
  it('changes nothing, and the next one does it', async () => {
    await subscribe('X');
    body = { u1: 'one', u3: 'three', u4: 'four' };
    S.failing.add('select assignments');
    await refresh();
    expect(titles()).toEqual(ALL);
    expect(onServer()).toEqual(ALL);
    S.failing.clear();
    await refresh();
    expect(onServer()).toEqual(['four', 'one', 'three']);
  });
});

describe('the rest is as before', () => {
  it('a new feed queues no revival', async () => {
    online(false);
    await subscribe('X');
    expect(app.outbox.queuedItems().some((i) => i.payload.revive)).toBe(false);
  });

  it('a guest gets the items back and queues nothing', async () => {
    switchTo(newDevice(false));
    await subscribe('X');
    await unsubscribe();
    await subscribe('X');
    expect(titles()).toEqual(ALL);
    expect(queued()).toEqual([]);
    expect(device.store.has('studydesk-calendar-removed')).toBe(false);
  });

  it('files that went with the removal stay gone', async () => {
    await subscribe('X');
    const one = device.state.assignments.find((a) => a.title === 'one').id;
    device.state.attachments = [{ id: 'f', assignmentId: one, storagePath: 'u/f' }];
    S.rows.assignment_attachments = [{ id: 'f', assignment_id: one, storage_path: 'u/f', updated_at: '2026-01-01T00:00:00.000Z', deleted_at: null }];
    await unsubscribe();
    await subscribe('X');
    expect(device.state.attachments).toEqual([]);
    expect(S.rows.assignment_attachments[0].deleted_at).toBeTruthy();
  });

  it('the record of a removal goes with the account', () => {
    device.store.set('studydesk-calendar-removed', '{"a":{"by":"app","at":1}}');
    app.wipe.wipeAccountLocalData();
    expect(device.store.has('studydesk-calendar-removed')).toBe(false);
  });
});
