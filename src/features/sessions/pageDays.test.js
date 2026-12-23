// StudyDesk#524 — the session log drew every session at once.
import { describe, it, expect } from 'vitest';
import { firstDays, PAGE_SIZE } from './pageDays.js';

const days = Array.from({ length: 400 }, (_, i) => [`day${i}`, [1, 2, 3]]);

describe('firstDays', () => {
  it('stops at the first day that fills the page, without cutting it', () => {
    const shown = firstDays(days, PAGE_SIZE);
    expect(shown).toHaveLength(34);
    expect(shown.at(-1)[1]).toHaveLength(3);
  });

  it('returns everything when it fits', () => {
    expect(firstDays(days.slice(0, 5), PAGE_SIZE)).toHaveLength(5);
    expect(firstDays(days, Infinity)).toHaveLength(400);
  });
});
