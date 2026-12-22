// StudyDesk#528 (SD-2) — a file is asked about by name before it goes, and the
// row itself only opens it. Stand-in hooks: there is no DOM in these tests.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, Fragment } from 'react';
import AttachmentList from './Attachments.jsx';
import * as outbox from '../../lib/outbox.js';

const dialog = vi.hoisted(() => ({ asked: [], answer: true }));
vi.mock('../../lib/useConfirm.js', () => ({ useConfirm: () => async (message, opts) => {
  dialog.asked.push({ message, ...opts });
  return dialog.answer;
} }));
vi.mock('react', async (original) => ({ ...(await original()), useState: (v) => [v, () => {}], useRef: (v) => ({ current: v }) }));
vi.mock('react-i18next', async (original) => ({ ...(await original()), useTranslation: () => ({ t: (k, o) => (o?.name ? `${k} ${o.name}` : k) }) }));
vi.stubGlobal('React', { createElement, Fragment });
vi.stubGlobal('navigator', { onLine: false });
const store = new Map();
vi.stubGlobal('localStorage', {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
});

const files = [
  { id: 'f1', assignmentId: 'a', fileName: 'essay.pdf', sizeBytes: 2048, storagePath: 'u/a/essay.pdf' },
  { id: 'f2', assignmentId: 'a', fileName: 'map.png', sizeBytes: 10, storagePath: 'u/a/map.png' },
];
let actions;
function find(node, match, out = []) {
  if (Array.isArray(node)) node.forEach((n) => find(n, match, out));
  else if (node?.props) { if (match(node)) out.push(node); find(node.props.children, match, out); }
  return out;
}
const tree = () => AttachmentList({ attachments: files, dispatch: (a) => actions.push(a), session: { user: { id: 'u' } }, busy: 0 });
const menus = () => find(tree(), (n) => n.props.onDelete);

beforeEach(() => { store.clear(); outbox.clear(); actions = []; dialog.asked = []; dialog.answer = true; });

describe('deleting an attachment', () => {
  it('asks with the file name, and Cancel leaves it', async () => {
    dialog.answer = false;
    await menus()[1].props.onDelete();
    expect(dialog.asked).toEqual([{ message: 'ask.fileBody', title: 'ask.deleteNamed map.png', confirmLabel: 'common.delete' }]);
    expect(actions).toEqual([]);
    expect(outbox.queuedItems()).toEqual([]);
  });

  it('deletes that one file', async () => {
    await menus()[1].props.onDelete();
    expect(actions).toEqual([{ type: 'DELETE_ATTACHMENT', id: 'f2' }]);
    expect(outbox.queuedItems().map((i) => [i.kind, i.payload.id])).toEqual([['delete_attachment', 'f2']]);
  });

  it('has no delete on the row: it opens, and the menu holds Open and Delete', () => {
    const rows = find(tree(), (n) => n.props.className === 'att-open');
    expect(rows.map((r) => r.props['aria-label'])).toEqual(['ask.openFile essay.pdf', 'ask.openFile map.png']);
    expect(menus().map((m) => [m.props.label, m.props.items.map((i) => i.label)])).toEqual([['essay.pdf', ['at.open']], ['map.png', ['at.open']]]);
  });
});
