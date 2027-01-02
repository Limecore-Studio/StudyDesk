// StudyDesk#528 (SD-5, SD-6) — the exam card's ticks and header are buttons,
// and a deleted topic can be put back where it was. Stand-in hooks: no DOM.
import { describe, expect, it, vi } from 'vitest';
import { createElement, Fragment } from 'react';
import ExamCard from './ExamCard.jsx';
import { Tick } from '../../lib/Tick.jsx';
import { reducer } from '../../lib/appReducer.js';
import { heldDeleteOffer, heldDeleteItems, undoHeldDelete } from '../../lib/heldDelete.js';

vi.mock('../../lib/useConfirm.js', () => ({ useConfirm: () => async () => true }));
vi.mock('react', async (original) => ({ ...(await original()), useState: (v) => [v === false ? true : v, () => {}] }));
vi.mock('react-i18next', async (original) => ({ ...(await original()), useTranslation: () => ({ t: (k, o) => (o?.title ? `${k} ${o.title}` : k) }) }));
vi.stubGlobal('React', { createElement, Fragment });
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });

const topics = [{ id: 't1', title: 'one' }, { id: 't2', title: 'two', done: true }, { id: 't3', title: 'three' }];
let app = { exams: [{ id: 'e', title: 'Final', difficulty: 'medium', topics }] };
const dispatch = (a) => { app = reducer(app, a); };
function find(node, match, out = []) {
  if (Array.isArray(node)) node.forEach((n) => find(n, match, out));
  else if (node?.props) { if (match(node)) out.push(node); find(node.props.children, match, out); }
  return out;
}
const tree = () => ExamCard({ exam: app.exams[0], courses: {}, dispatch });

describe('the exam card', () => {
  it('ticks are checkboxes named by their title', () => {
    expect(find(tree(), (n) => n.type === Tick).map((n) => [n.props.label, Boolean(n.props.checked)]))
      .toEqual([['Final', false], ['one', false], ['two', true], ['three', false]]);
    const box = Tick({ label: 'one', checked: true, onChange: () => {} });
    expect([box.type, box.props.role, box.props['aria-checked'], box.props['aria-label']]).toEqual(['button', 'checkbox', true, 'one']);
  });

  it('the header opens from a button that says whether it is open', () => {
    const [head] = find(tree(), (n) => n.props.className === 'exam-open');
    expect([head.type, head.props['aria-expanded'], head.props['aria-controls']]).toEqual(['button', true, 'exam-body-e']);
  });

  it('saving it under another course moves its planned blocks (StudyDesk#595)', () => {
    const calls = [];
    const onExamBlocks = async (what, change) => { calls.push([what, change]); };
    const card = ExamCard({ exam: { ...app.exams[0], courseId: 'c1' }, courses: {}, dispatch: () => {}, onExamBlocks });
    const [form] = find(card, (n) => typeof n.props.onSave === 'function');
    form.props.onSave({ title: 'Final', courseId: 'c1' });
    expect(calls).toEqual([]);
    form.props.onSave({ title: 'Final', courseId: 'c2' });
    expect(calls).toEqual([['moveBlocks', { examId: 'e', courseId: 'c2' }]]);
  });

  it('a deleted topic comes back in its place, as it was', () => {
    const [, del] = find(tree(), (n) => n.props.className === 'topic-del');
    expect(del.props['aria-label']).toBe('ask.topicDelete two');
    del.props.onClick({ stopPropagation: () => {} });
    expect(app.exams[0].topics.map((t) => t.id)).toEqual(['t1', 't3']);
    expect(heldDeleteOffer().title).toBe('done.deleted two');
    expect(heldDeleteItems()).toEqual([]);
    dispatch(undoHeldDelete());
    expect(app.exams[0].topics).toEqual(topics);
  });
});

// StudyDesk#154: what tells the app that an exam's planned blocks may go.
describe('the exam planner\'s blocks', () => {
  const exam = { id: 'e', title: 'Final', dueDate: '2027-01-25', difficulty: 'medium', topics: [] };
  const run = (o, act) => {
    const calls = [], sent = [];
    const props = { exam: { ...exam, ...o }, all: [exam], courses: {}, dispatch: (a) => sent.push(a.type), onExamBlocks: async (...a) => { calls.push(a); } };
    act(find(ExamCard(props), () => true));
    return { calls, sent };
  };
  const tick = (nodes) => nodes.find((n) => n.type === Tick).props.onChange();
  const save = (dueDate) => (nodes) => nodes.find((n) => n.props.onSave).props.onSave({ title: 'Final 2', dueDate });

  it('deleting asks first, and removes nothing by itself', () => {
    const { calls, sent } = run({}, (nodes) => nodes.find((n) => n.props.onDelete).props.onDelete());
    expect([calls, sent]).toEqual([[['deleteExam', { exam }]], []]);
  });
  it('ticking it off asks, unticking does not', () => {
    expect(run({}, tick)).toEqual({ calls: [['offerRemoval', { ids: ['e'], name: 'Final' }]], sent: ['TOGGLE_EXAM'] });
    expect(run({ done: true }, tick).calls).toEqual([]);
  });
  it('moving it earlier asks about the days between, moving it later does not', () => {
    expect(run({}, save('2027-01-20'))).toEqual({ calls: [['offerRemoval', { ids: ['e'], name: 'Final 2', from: '2027-01-20', until: '2027-01-25' }]], sent: ['EDIT_EXAM'] });
    expect(run({}, save('2027-01-25')).calls).toEqual([]);
    expect(run({}, save('2027-02-01')).calls).toEqual([]);
  });
});
