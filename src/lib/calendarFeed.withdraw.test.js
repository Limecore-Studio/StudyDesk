// StudyDesk#490 — a cut-off or empty feed must delete nothing, and a refresh
// keeps past, done and filed assignments.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { refreshFeed, mergeFeedItems } from './calendarFeed.js';
import { withdrawnRows } from './feedWithdraw.js';

const S = vi.hoisted(() => ({ t: {}, fail: null }));
vi.mock('./supabase.js', () => ({
  supabase: {
    from: (table) => ({
      select: () => ({
        in: async (col, ids) => (S.fail === table
          ? { data: null, error: new Error('500') }
          : { data: (S.t[table] || []).filter((r) => ids.includes(r[col])), error: null }),
      }),
    }),
  },
}));

const ev = (i) => `BEGIN:VEVENT\r\nUID:u${i}\r\nSUMMARY:Task ${i}\r\nDTSTART:202701${10 + i}T100000\r\nEND:VEVENT\r\n`;
const full = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${[1, 2, 3, 4, 5].map(ev).join('')}END:VCALENDAR\r\n`;
const fetching = async (body) => {
  vi.stubGlobal('fetch', async () => new Response(body, { status: 200 }));
  return refreshFeed({ id: 'F', url: 'https://x.test/a.ics' });
};

describe('refreshFeed (#490)', () => {
  it.each([
    ['cut off in the third event', full.slice(0, full.indexOf('Task 3') + 3)],
    ['only the first lines', full.slice(0, 30)],
    ['the end line cut in half', full.slice(0, -8)],
    ['the end only quoted in a description', full.replace('END:VCALENDAR\r\n', 'DESCRIPTION:END:VCALENDAR\r\n')],
    ['a second calendar cut off after a whole one', full + full.slice(0, 60)],
  ])('refuses a feed that is %s', async (_name, body) => {
    expect(await fetching(body)).toEqual({ ok: false, code: 'incomplete' });
  });

  it.each([
    ['as published', full],
    ['with a byte order mark and no final line break', `\uFEFF${full.trimEnd()}`],
    ['with bare line feeds', full.replace(/\r/g, '')],
  ])('accepts a complete feed %s', async (_name, body) => {
    expect((await fetching(body)).items).toHaveLength(5);
  });

  it('removes nothing when a complete feed has no events', async () => {
    const before = (await fetching(full)).items;
    const res = await fetching('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n');
    expect(mergeFeedItems(before, res.items)).toMatchObject({ removed: 0, added: 0, updated: 0, items: before });
  });
});

const TODAY = '2026-12-22';
const gone = (id, dueDate = '2027-01-10') => ({ item: { uid: id, dueDate }, ids: [id] });
const asgn = (id, extra = {}) => ({ id, dueDate: '2027-01-10', done: false, ...extra });
const decide = (list, extra = {}) => withdrawnRows(list, { today: TODAY, assignments: list.map((g) => asgn(g.ids[0])), ...extra });

describe('withdrawnRows (#490)', () => {
  it('removes a future, untouched one', async () => {
    expect(await decide([gone('a')])).toEqual({ remove: ['a'], keep: [] });
  });

  it.each([
    ['past', gone('a', '2026-12-01'), asgn('a', { dueDate: '2026-12-01' }), []],
    ['due today', gone('a', TODAY), asgn('a', { dueDate: TODAY }), []],
    ['past in the feed but moved later by the user', gone('a', '2026-12-01'), asgn('a'), []],
    ['moved to the past by the user', gone('a'), asgn('a', { dueDate: '2026-12-01' }), []],
    ['done', gone('a'), asgn('a', { done: true }), []],
    ['one with a file', gone('a'), asgn('a'), [{ id: 'f', assignmentId: 'a' }]],
  ])('keeps an assignment that is %s', async (_name, g, row, attachments) => {
    expect(await withdrawnRows([g], { today: TODAY, assignments: [row], attachments })).toEqual({ remove: [], keep: [g.item] });
  });

  it('forgets an event whose row the user already deleted', async () => {
    expect(await withdrawnRows([{ item: { uid: 'a', dueDate: '2026-12-01' }, ids: [] }], { today: TODAY })).toEqual({ remove: [], keep: [] });
  });

  // Another device ticked one, attached a file, or moved the date earlier.
  beforeEach(() => {
    S.fail = null;
    S.t = {
      assignments: [{ id: 'done', done: true, due_date: '2027-01-10' }, { id: 'early', done: false, due_date: '2026-12-01' }, { id: 'file', done: false, due_date: '2027-01-10' }, { id: 'free', done: false, due_date: '2027-01-10' }],
      assignment_attachments: [{ assignment_id: 'file', deleted_at: null }, { assignment_id: 'free', deleted_at: '2026-12-01' }],
    };
  });
  const list = ['done', 'early', 'file', 'free'].map((id) => gone(id));
  const server = async (ids, today) => (await import('./sync.js')).touchedAssignments(ids, today);

  it('asks the server what another device did', async () => {
    const out = await decide(list, { serverTouched: server });
    expect(out.remove).toEqual(['free']);
    expect(out.keep.map((i) => i.uid)).toEqual(['done', 'early', 'file']);
  });

  it.each(['assignments', 'assignment_attachments'])('removes nothing when %s cannot be read, and asks again', async (table) => {
    S.fail = table;
    expect((await decide(list, { serverTouched: server })).remove).toEqual([]);
    S.fail = null;
    expect((await decide(list, { serverTouched: server })).remove).toEqual(['free']);
  });
});

it('the feed refresh deletes only what withdrawnRows allows', () => {
  const src = readFileSync(new URL('../features/settings/CalendarFeeds.jsx', import.meta.url), 'utf8');
  const refresh = src.slice(src.indexOf('const applyItems'), src.indexOf('const doRefresh'));
  expect(refresh).toContain('withdrawnRows(gone');
  expect(refresh).toContain('for (const id of deleted)');
  expect(refresh).not.toContain('delete_attachment');
  expect(refresh).not.toContain('assignmentAttachmentOps');
});
