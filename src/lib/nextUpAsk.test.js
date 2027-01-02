// StudyDesk#598, #596, #597: one question at a time in Next Up, in one order.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map();
vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
let native = {};
const platform = { now: 'web' };
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ hasWidgets: async () => native }), Capacitor: { getPlatform: () => platform.now, isNativePlatform: () => platform.now === 'android' } }));
const { asksForm, nextUpAsk, pickAsk } = await import('./nextUpAsk.js');
const { hidePast, pastDeadlines } = await import('./pastDeadlines.js');
const { answerFirstDay, startFirstDay } = await import('./firstDay.js');
const { noteVisit } = await import('./lastVisit.js');
const { endWidgetOffer, lookForWidget } = await import('./widgetOffer.js');
const { dismissStep, outstandingSteps } = await import('./firstSteps.js');

beforeEach(() => { store.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date(2027, 0, 20, 12)); });

const courses = { c1: { id: 'c1', name: 'Physics' }, old: { id: 'old', name: 'Old', archivedAt: '2026-06-01' } };
const a = (id, dueDate, o) => ({ id, courseId: 'c1', title: id, dueDate, done: false, ...o });
const S = (assignments = [], exams = [], o = {}) => ({ courses, assignments, exams, ...o });
const ALL = { back: 1, past: 1, ios: 1, early: 1, remind: 1, more: 1, steps: 1, tour: 1, widget: 1 };
const order = (o) => { const open = { ...ALL }; const out = []; for (let q; (q = pickAsk(open, o)); open[q] = 0) out.push(q); return out; };

describe('the order', () => {
  it('on the first day, and after it', () => {
    expect(order({ firstDay: true })).toEqual(['back', 'past', 'ios', 'early', 'remind', 'more', 'steps', 'tour', 'widget']);
    expect(order({})).toEqual(['back', 'past', 'ios', 'early', 'steps', 'remind', 'more', 'tour', 'widget']);
  });
  it('beside a form only what is not another question about setting up', () => {
    expect(order({ form: true })).toEqual(['back', 'past', 'ios', 'early', 'tour']);
    expect(order({ form: true, firstDay: true })).toEqual(['back', 'past', 'ios', 'early', 'tour']);
  });
  it('nothing open, nothing asked', () => expect(pickAsk({})).toBeNull());
});

describe('past deadlines', () => {
  it('counts open assignments and exams from before today, not today, done, undated or archived ones', () => {
    const s = S(
      [a('a1', '2027-01-19'), a('a2', '2027-01-20'), a('a3', '2027-01-10', { done: true }), a('a4', null), a('a5', '2026-05-01', { courseId: 'old' }), a('a6', '2027-01-02', { courseId: null })],
      [a('e1', '2027-01-01'), a('e2', '2027-02-01')],
    );
    expect(pastDeadlines(s)).toEqual([{ kind: 'assignment', id: 'a1' }, { kind: 'assignment', id: 'a6' }, { kind: 'exam', id: 'e1' }]);
  });
  it('only past ones: the form is asked, and they are mentioned beside it', () => {
    const s = S([a('a1', '2027-01-10')]);
    expect(asksForm(s)).toBe(true);
    expect(nextUpAsk(s)).toBe('past');
  });
  it('a mix: no form, and they are mentioned', () => {
    const s = S([a('a1', '2027-01-10'), a('a2', '2027-01-20')]);
    expect(asksForm(s)).toBe(false);
    expect(nextUpAsk(s)).toBe('past');
  });
  it('none: Next steps, as before', () => {
    expect(nextUpAsk(S([a('a2', '2027-01-25')]))).toBe('steps');
    expect(nextUpAsk(S())).toBeNull(); // the form alone
  });
  it('closed until another deadline passes', () => {
    const s = S([a('a1', '2027-01-10'), a('a2', '2027-01-20')]);
    hidePast(pastDeadlines(s));
    expect(nextUpAsk(s)).toBe('steps');
    vi.setSystemTime(new Date(2027, 0, 21, 12));
    expect(nextUpAsk(s)).toBe('past');
  });
  it('after two weeks away it is the welcome, also for ones closed before', () => {
    noteVisit('2027-01-02');
    const s = S([a('a1', '2027-01-01')]);
    hidePast(pastDeadlines(s));
    expect(nextUpAsk(s)).toBe('back');
  });
  it('no welcome without anything open to show', () => {
    noteVisit('2027-01-02');
    expect(nextUpAsk(S([a('a1', '2027-01-25')]))).toBe('steps');
  });
});

describe('the reminder question', () => {
  const s = S([a('a1', '2027-01-25')]);
  it('is Android only, before Next steps on the first day and after them later', () => {
    startFirstDay({ remind: true }, '2027-01-20');
    answerFirstDay('more');
    expect(nextUpAsk(s, { native: true })).toBe('remind');
    expect(nextUpAsk(s, { native: false })).toBe('steps');
    expect(nextUpAsk({ ...s, notifEnabled: true }, { native: true })).toBe('steps');
    startFirstDay({ remind: true }, '2027-01-19');
    expect(nextUpAsk(s, { native: true })).toBe('steps');
  });
});

describe('what else is due (StudyDesk#596)', () => {
  const n = (count) => S(Array.from({ length: count }, (_, i) => a('a' + i, '2027-01-25')));
  it('after the first deadline, until there are three, exams and done ones included', () => {
    startFirstDay({ remind: false }, '2027-01-20');
    expect(nextUpAsk(S())).toBe('tour'); // the page asks for the first one itself
    expect(nextUpAsk(n(1))).toBe('more');
    expect(nextUpAsk(n(2))).toBe('more');
    expect(nextUpAsk(n(3))).toBe('steps');
    expect(nextUpAsk(S([a('a1', '2027-01-25'), a('a2', '2027-01-25', { done: true })], [a('e1', '2027-01-30')]))).toBe('steps');
  });
  it('“Nothing else” is for good', () => {
    startFirstDay({ remind: false }, '2027-01-20');
    answerFirstDay('more');
    expect(nextUpAsk(n(1))).toBe('steps');
  });
  it('waits for the reminder question', () => {
    startFirstDay({ remind: true }, '2027-01-20');
    expect(nextUpAsk(n(1), { native: true })).toBe('remind');
  });
  it('is never asked where setup ran on an older version, or left no marker', () => {
    expect(nextUpAsk(n(1))).toBe('steps');
    store.set('studydesk-first-day', JSON.stringify({ on: '2027-01-20', remind: false, tour: true, system: true }));
    expect(nextUpAsk(n(1))).toBe('steps');
  });
});

it('Next steps starts with the study session', () => {
  expect(outstandingSteps(S())).toEqual(['session', 'timetable', 'grade']);
});

describe('the widget offer (StudyDesk#597)', () => {
  const s = S([a('a1', '2027-01-25')]);
  const look = (o) => { platform.now = 'android'; native = o; return lookForWidget(); };
  beforeEach(async () => {
    await look({ placed: false, canPin: true });
    store.set('studydesk.guestMode', '1');
    store.set('studydesk.consent.guest', '{"update":false}');
    noteVisit('2027-01-19');
    for (const step of ['session', 'timetable', 'grade']) dismissStep(step);
  });
  it('on the second day, last of all', () => {
    expect(nextUpAsk(s)).toBe('widget');
    expect(nextUpAsk(S())).toBeNull(); // nothing ahead to put on it
    startFirstDay({ remind: false }, '2027-01-19');
    answerFirstDay('more');
    expect(nextUpAsk(s)).toBe('tour');
  });
  it('not on the first day', () => {
    store.delete('studydesk-last-visit');
    expect(nextUpAsk(s)).toBeNull();
    vi.setSystemTime(new Date(2027, 0, 21, 12));
    expect(nextUpAsk(s)).toBe('widget');
  });
  it('waits for the opt-in questions at the top of the page', () => {
    store.delete('studydesk.consent.guest');
    expect(nextUpAsk(s)).toBeNull();
  });
  it('once per device', () => {
    endWidgetOffer();
    expect(nextUpAsk(s)).toBeNull();
  });
  it('not with a widget placed, a launcher that cannot add one, or an older app around it', async () => {
    for (const o of [{ placed: true, canPin: true }, { placed: false, canPin: false }, { placed: false }]) {
      await look(o);
      expect(nextUpAsk(s), JSON.stringify(o)).toBeNull();
      await look({ placed: false, canPin: true });
      expect(nextUpAsk(s)).toBe('widget');
    }
  });
});
