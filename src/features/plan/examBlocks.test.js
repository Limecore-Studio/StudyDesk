// StudyDesk#154: blocks from the exam planner do not outlive their exam unasked.
import process from 'node:process';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.TZ = 'Europe/Helsinki';
const H = vi.hoisted(() => ({ queued: [] }));
vi.mock('../../lib/outbox.js', () => ({ enqueue: (kind, payload) => H.queued.push([kind, payload.id]) }));
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });

const { deleteExam, offerRemoval } = await import('./examBlocks.js');
const { INITIAL, reducer } = await import('../../lib/appReducer.js');
const HD = await import('../../lib/heldDelete.js');

const at = (day, hour) => new Date(2027, 0, day, hour).toISOString();
const block = (id, day, o = {}) => ({ id, startsAt: at(day, 17), durationMinutes: 45, title: id, seriesId: 'e1', fulfilledBy: null, dismissedAt: null, ...o });
const exam = { id: 'e1', courseId: 'c1', title: 'Mechanics', dueDate: '2027-01-25', topics: [] };
const planned = [
  block('past', 5), block('logged', 14, { fulfilledBy: 's1' }), block('a', 12), block('other', 13, { seriesId: 'e2' }),
  block('b', 20), block('own', 21, { seriesId: null }), block('c', 24), block('after', 26),
];

let state, asked, answer, app;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2027, 0, 11, 8) });
  HD.__resetHeldDeleteForTest();
  HD.setHeldDeleteUser('u1');
  H.queued.length = 0;
  state = { ...INITIAL, exams: [{ id: 'e0' }, exam, { id: 'e2' }], plannedSessions: planned };
  asked = [];
  answer = () => true;
  app = {
    confirm: async (message, o) => { asked.push([message, o.title]); return answer(); },
    t: (k, o) => [k, o?.count, o?.name ?? o?.title].filter((x) => x !== undefined).join(' '),
    dispatch: (a) => { state = reducer(state, a); },
    getState: () => state,
  };
});
const ids = () => state.plannedSessions.map((p) => p.id);
const undo = () => { const r = HD.undoHeldDelete(); if (r) app.dispatch(r); }; // as App does

describe('deleting an exam', () => {
  it('takes the blocks still ahead along; past, logged and other blocks stay', async () => {
    await deleteExam(app, { exam });
    expect(asked).toEqual([['ask.blocksAhead 4', 'ask.blocksTitle Mechanics']]);
    expect(ids()).toEqual(['past', 'logged', 'other', 'own']);
    expect(state.exams.map((e) => e.id)).toEqual(['e0', 'e2']);
    expect(H.queued).toEqual([]);
    HD.commitHeldDelete();
    expect(H.queued).toEqual([['delete_exam', 'e1'], ...['a', 'b', 'c', 'after'].map((id) => ['delete_planned', id])]);
  });

  it('one Undo brings back the exam and every block, as they were, and queues nothing', async () => {
    const before = state;
    await deleteExam(app, { exam });
    undo();
    expect(state.plannedSessions).toEqual(before.plannedSessions);
    expect(state.exams).toEqual(before.exams);
    HD.commitHeldDelete();
    expect(H.queued).toEqual([]);
  });

  it('keeping the blocks deletes the exam only; closing the question deletes nothing', async () => {
    answer = () => null;
    await deleteExam(app, { exam });
    expect(state.exams).toHaveLength(3);
    answer = () => false;
    await deleteExam(app, { exam });
    expect(state.exams).toHaveLength(2);
    expect(state.plannedSessions).toEqual(planned);
  });

  it('asks nothing when no block is ahead', async () => {
    state = { ...state, plannedSessions: planned.slice(0, 2) };
    await deleteExam(app, { exam });
    expect(asked).toEqual([]);
    expect(state.exams).toHaveLength(2);
  });

  it('a block logged on another device while it asks is asked about again, and stays', async () => {
    answer = () => { state = { ...state, plannedSessions: state.plannedSessions.map((p) => (p.id === 'a' ? { ...p, fulfilledBy: 's2' } : p)) }; return true; };
    await deleteExam(app, { exam });
    expect(asked.map(([m]) => m)).toEqual(['ask.blocksAhead 4', 'ask.blocksAhead 3']);
    expect(ids()).toContain('a');
  });
});

describe('an exam that is done, moved, or gone with its course', () => {
  it('several exams at once, with Undo', async () => {
    await offerRemoval(app, { ids: ['e1', 'e2'], name: 'Physics' });
    expect(asked).toEqual([['ask.blocksAhead 5', 'ask.blocksTitle Physics']]);
    expect(ids()).toEqual(['past', 'logged', 'own']);
    expect(HD.heldDeleteOffer().title).toBe('ask.blocksGone 5');
    undo();
    expect(state.plannedSessions).toEqual(planned);
  });

  it('moved earlier: only blocks between the new day and the old one', async () => {
    await offerRemoval(app, { ids: ['e1'], name: 'Mechanics', from: '2027-01-20', until: '2027-01-25' });
    expect(asked[0][0]).toBe('ask.blocksMoved 2');
    expect(ids()).toEqual(['past', 'logged', 'a', 'other', 'own', 'after']);
  });

  it('a no, or closing the question, keeps them', async () => {
    for (const a of [false, null]) {
      answer = () => a;
      await offerRemoval(app, { ids: ['e1'], name: 'Mechanics' });
    }
    expect(state.plannedSessions).toEqual(planned);
    expect(HD.heldDeleteOffer()).toBe(null);
  });

  it('App asks when a course is deleted, about the exams it had', () => {
    const src = readFileSync(new URL('../../App.jsx', import.meta.url), 'utf8');
    const del = src.slice(src.indexOf('const gone = {'), src.indexOf('onClose={()=>setEditingCourse(null)}'));
    expect(del).toMatch(/gone = \{ ids: state\.exams\.filter\(\(e\)=>e\.courseId===id\)[\s\S]*DELETE_COURSE[\s\S]*examBlocks\("offerRemoval", gone\)/);
  });

  it('Next Up asks when an exam is ticked off there', () => {
    const src = readFileSync(new URL('../actions/ActionsView.jsx', import.meta.url), 'utf8');
    expect(src).toMatch(/if\(!a\.done\)[\s\S]*?if\(toggle\.type==="TOGGLE_EXAM"\) onExamBlocks\?\.\("offerRemoval"/);
  });
});
