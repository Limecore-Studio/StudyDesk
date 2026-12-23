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
