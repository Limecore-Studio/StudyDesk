// StudyDesk#528 (SD-3) — deleting a term or a weekly lesson asks first, with
// what goes with it, and a no leaves everything. Stand-in hooks: no DOM here.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, Fragment } from 'react';
import TimetableView from './TimetableView.jsx';
import { reducer } from '../../lib/appReducer.js';
import * as outbox from '../../lib/outbox.js';

const dialog = vi.hoisted(() => ({ asked: [], answer: true }));
const hooks = vi.hoisted(() => ({ at: 0, set: {} }));
vi.mock('../../lib/supabase.js', () => ({ supabase: {} }));
vi.mock('../../lib/useConfirm.js', () => ({ useConfirm: () => async (message, opts) => {
  dialog.asked.push({ message, ...opts });
  return dialog.answer;
} }));
vi.mock('react', async (original) => ({
  ...(await original()),
  // `false` states read as true, so the Terms & breaks sheet is open.
  useState: (v) => {
    const i = hooks.at++;
    const first = typeof v === 'function' ? v() : v;
    return [i in hooks.set ? hooks.set[i] : first === false ? true : first, () => {}];
  },
  useRef: (v) => ({ current: v }),
  useMemo: (f) => f(),
  useEffect: () => {},
}));
vi.mock('react-i18next', async (original) => ({ ...(await original()), useTranslation: () => ({
  t: (k, o) => (o ? `${k}(${Object.values(o).join(',')})` : k),
}) }));
vi.stubGlobal('React', { createElement, Fragment });
vi.stubGlobal('navigator', { language: 'en', languages: ['en-GB'], onLine: false });
const store = new Map();
vi.stubGlobal('localStorage', {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
});

const term = (id, level, parentId, name = id) => ({ id, level, parentId, name, position: 0 });
const lesson = (id, termId, weekday, seriesId) => ({ id, termId, weekday, seriesId, title: 'Maths', startsAt: '08:00:00', endsAt: '09:00:00' });
let app;
const session = { user: { id: 'u' } };
function find(node, match, out = []) {
  if (Array.isArray(node)) node.forEach((n) => find(n, match, out));
  else if (node?.props) { if (match(node)) out.push(node); find(node.props.children, match, out); }
  return out;
}
const tree = () => { hooks.at = 0; return TimetableView({ state: app, dispatch: (a) => { app = reducer(app, a); }, session }); };
const deleteTerm = (id) => find(tree(), (n) => n.props.term && n.props.onDelete && n.props.terms)
  .map((n) => n.props)[0].onDelete(app.academicTerms.find((x) => x.id === id));
const queued = () => outbox.queuedItems().map((i) => i.kind);

beforeEach(() => {
  store.clear();
  outbox.clear();
  hooks.set = {};
  dialog.asked = [];
  dialog.answer = true;
  app = {
    courses: {}, attendance: [{ id: 'm', timetableEntryId: 'a1' }],
    academicTerms: [term('y', 'year', null, 'Year'), term('s', 'semester', 'y'), term('p1', 'period', 's'), term('p2', 'period', 's')],
    // Six lessons, two of them on two days.
    timetableEntries: [
      lesson('a1', 'y', 1, 'A'), lesson('a2', 'y', 3, 'A'), lesson('b1', 's', 2, 'B'), lesson('b2', 's', 4, 'B'),
      lesson('c', 'p1', 1, 'C'), lesson('d', 'p1', 2, null), lesson('e', 'p2', 5, 'E'), lesson('f', 'p2', 5, 'F'),
    ],
  };
});

describe('deleting a term', () => {
  it('asks with its sub-terms and its lessons as series, and Cancel leaves all', async () => {
    dialog.answer = false;
    const before = JSON.stringify(app);
    await deleteTerm('y');
    expect(dialog.asked).toEqual([{
      title: 'ask.deleteNamed(Year)',
      message: 'ask.termBody(ask.semesters(1), ask.periods(2) and ask.lessons(6))',
      confirmLabel: 'common.delete',
    }]);
    expect(JSON.stringify(app)).toBe(before);
    expect(queued()).toEqual([]);
  });

  it('then deletes exactly those', async () => {
    await deleteTerm('y');
    expect([app.academicTerms, app.timetableEntries, app.attendance]).toEqual([[], [], []]);
    expect(queued().filter((k) => k === 'delete_term')).toHaveLength(1);
  });

  it('leaves out what it has none of', async () => {
    dialog.answer = false;
    await deleteTerm('p1');
    expect(dialog.asked[0].message).toBe('ask.termBody(ask.lessons(2))');
  });

  it('says an empty term has no lessons', async () => {
    app.timetableEntries = [];
    app.academicTerms = [term('y', 'year', null)];
    dialog.answer = false;
    await deleteTerm('y');
    expect(dialog.asked[0].message).toBe('ask.termEmpty');
  });
});

describe('deleting a weekly lesson', () => {
  const remove = () => {
    // The third state is the lesson being edited.
    hooks.set = { 2: { ...app.timetableEntries[1] } };
    return find(tree(), (n) => n.props.draft && n.props.onDelete)[0].props.onDelete();
  };

  it('asks with its days, and Cancel leaves it', async () => {
    dialog.answer = false;
    const before = JSON.stringify(app);
    await remove();
    expect(dialog.asked).toEqual([{
      title: 'ask.deleteNamed(Maths)', message: 'ask.lessonBody(Monday and Wednesday)', confirmLabel: 'common.delete',
    }]);
    expect(JSON.stringify(app)).toBe(before);
    expect(queued()).toEqual([]);
  });

  it('then deletes every one of those days and their marks', async () => {
    await remove();
    expect(app.timetableEntries.map((e) => e.id)).toEqual(['b1', 'b2', 'c', 'd', 'e', 'f']);
    expect(app.attendance).toEqual([]);
    expect(queued().filter((k) => k === 'delete_timetable')).toHaveLength(2);
  });
});
