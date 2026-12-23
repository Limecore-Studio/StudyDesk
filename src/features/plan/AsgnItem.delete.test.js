// StudyDesk#528 (SD-9) — ask or undo, never both: an assignment with no files
// goes at once and can be undone; one with files asks, counts them, and has no
// undo. Stand-in hooks: no DOM.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, Fragment } from 'react';
import AsgnItem from './AsgnItem.jsx';
import { RowActions } from '../../lib/kit/Menu.jsx';
import { reducer } from '../../lib/appReducer.js';
import { heldDeleteOffer, undoHeldDelete, __resetHeldDeleteForTest } from '../../lib/heldDelete.js';

const H = vi.hoisted(() => ({ asked: [], answer: true, queued: [] }));
vi.mock('../../lib/useConfirm.js', () => ({ useConfirm: () => async (message, o) => { H.asked.push({ message, ...o }); return H.answer; } }));
vi.mock('../../lib/outbox.js', () => ({ enqueue: (kind, payload) => H.queued.push({ kind, payload }) }));
vi.mock('./useAttachmentDrop.js', () => ({ useAttachmentDrop: () => ({ isOver: false, dropProps: {} }) }));
vi.mock('react', async (original) => ({ ...(await original()), useState: (v) => [v, () => {}] }));
vi.mock('react-i18next', async (original) => ({ ...(await original()), useTranslation: () => ({ t: (k, o) => (o ? `${k} ${JSON.stringify(o)}` : k) }) }));
vi.stubGlobal('React', { createElement, Fragment });
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });

const rows = [{ id: 'x', title: 'first' }, { id: 'a', title: 'Essay', notes: 'keep', done: true }, { id: 'z', title: 'last' }];
let app;
const dispatch = (a) => { app = reducer(app, a); };
function find(node, type) {
  if (Array.isArray(node)) return node.map((n) => find(n, type)).find(Boolean);
  if (!node?.props) return null;
  return node.type === type ? node : find(node.props.children, type);
}
const remove = (attachments) => {
  const tree = AsgnItem({ asgn: rows[1], courses: {}, dispatch, attachments, all: app.assignments, session: { user: { id: 'u' } } });
  return find(tree, RowActions).props.onDelete();
};

beforeEach(() => {
  __resetHeldDeleteForTest();
  H.asked.length = 0;
  H.queued.length = 0;
  H.answer = true;
  app = { assignments: rows };
});

describe('deleting an assignment', () => {
  it('with no files: no question, and undo puts it back in its place', async () => {
    await remove([]);
    expect(H.asked).toEqual([]);
    expect(app.assignments.map((a) => a.id)).toEqual(['x', 'z']);
    expect(heldDeleteOffer().name).toBe('Essay');
    expect(H.queued).toEqual([]);
    dispatch(undoHeldDelete());
    expect(app.assignments).toEqual(rows);
    expect(H.queued).toEqual([]);
  });

  it('with files: asks with the count, and offers no undo', async () => {
    const files = [{ id: 'f1', assignmentId: 'a', storagePath: 'u/a/1' }, { id: 'f2', assignmentId: 'a', storagePath: 'u/a/2' }, { id: 'f3', assignmentId: 'other' }];
    await remove(files);
    expect(H.asked).toHaveLength(1);
    expect(H.asked[0].message).toBe('pf.deleteAsgnFiles {"count":2}');
    expect(heldDeleteOffer()).toBeNull();
    expect(H.queued.map((q) => q.kind)).toEqual(['delete_assignment', 'delete_attachment', 'delete_attachment']);
    expect(app.assignments.map((a) => a.id)).toEqual(['x', 'z']);
  });

  it('with files: Cancel leaves everything', async () => {
    H.answer = false;
    await remove([{ id: 'f1', assignmentId: 'a' }]);
    expect(app.assignments).toEqual(rows);
    expect(H.queued).toEqual([]);
  });
});
