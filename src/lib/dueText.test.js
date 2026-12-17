import { describe, it, expect, vi, afterEach } from 'vitest';
import { dueText } from './dueText.js';

const t = (k, o) => (o ? `${k}:${JSON.stringify(o)}` : k);

describe('dueText (Plan rows, #381)', () => {
  afterEach(() => vi.useRealTimers());
  it('reads relative within the week and as a date beyond it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 14, 10, 0)); // Monday 14 Dec 2026
    expect(dueText('2026-12-14', t)).toBe('cal.today');
    expect(dueText('2026-12-15', t)).toBe('cal.tomorrow');
    // A weekday name, not a date, for the rest of the week.
    expect(dueText('2026-12-18', t)).toMatch(/^[^\d]+$/);
    expect(dueText('2026-12-20', t)).toMatch(/^[^\d]+$/);
    // A week out is a date again.
    expect(dueText('2026-12-21', t)).toMatch(/21/);
    expect(dueText('2026-12-12', t)).toBe('av.urgency.overdue:{"n":2}');
    expect(dueText('', t)).toBe('');
  });
});
