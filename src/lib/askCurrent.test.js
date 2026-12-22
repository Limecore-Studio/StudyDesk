import { describe, expect, it, vi } from 'vitest';
import { askCurrent } from './askCurrent.js';

const q = (n) => ({ message: `${n} go`, title: 't', confirmLabel: 'Delete', ids: Array(n).fill(0) });

describe('askCurrent', () => {
  it('resolves to what was confirmed', async () => {
    const confirm = vi.fn(async () => true);
    expect((await askCurrent(confirm, () => q(2))).ids).toHaveLength(2);
    expect(confirm).toHaveBeenCalledTimes(1);
  });
  it('a no gives nothing', async () => {
    expect(await askCurrent(async () => false, () => q(2))).toBeNull();
  });
  it('asks again when the number changed while it was up', async () => {
    let n = 1;
    const asked = [];
    const out = await askCurrent(async (m) => { asked.push(m); n = 3; return true; }, () => q(n));
    expect(asked).toEqual(['1 go', '3 go']);
    expect(out.ids).toHaveLength(3);
  });
  it('does not ask when there is nothing, and stops when it has all gone', async () => {
    const confirm = vi.fn(async () => true);
    expect(await askCurrent(confirm, () => null)).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
    let left = q(1);
    expect(await askCurrent(async () => { left = null; return true; }, () => left)).toBeNull();
  });
});
