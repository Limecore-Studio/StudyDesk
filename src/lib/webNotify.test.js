import { expect, it } from 'vitest';
import { dueReminders } from './webNotify.js';

// 2.0.1 - a block moved to later after its reminder is owed a new one.
it('the reminder key changes with the time of the block', () => {
  const labels = { soon: () => 's', now: 'n', fallback: 'f' };
  const keys = (iso) => dueReminders([{ id: 'p', startsAt: iso }], { lead: 0, atStart: true }, {}, Date.parse(iso) + 1000, labels).map((r) => r.key);
  const before = keys('2026-12-23T10:00:00Z');
  expect(before).toHaveLength(2);
  expect(keys('2026-12-23T10:00:00Z')).toEqual(before);
  expect(keys('2026-12-23T16:00:00Z').some((k) => before.includes(k))).toBe(false);
});
