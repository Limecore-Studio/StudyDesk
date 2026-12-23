import { describe, expect, it } from 'vitest';
import { lessonLanes } from './timetable.js';

// 2.0.1 — week A and week B in one slot were drawn on top of each other.
const at = (from, to) => ({ from, to });
describe('lessonLanes', () => {
  it('gives a lesson on its own the whole column', () => {
    expect(lessonLanes([at(540, 600), at(600, 660)])).toEqual([{ lane: 0, lanes: 1 }, { lane: 0, lanes: 1 }]);
  });
  it('puts two in the same slot side by side', () => {
    expect(lessonLanes([at(540, 615), at(540, 615)])).toEqual([{ lane: 0, lanes: 2 }, { lane: 1, lanes: 2 }]);
  });
  it('reuses a lane that is free again, and keeps the group one width', () => {
    expect(lessonLanes([at(540, 720), at(540, 600), at(600, 660), at(720, 780)]))
      .toEqual([{ lane: 0, lanes: 2 }, { lane: 1, lanes: 2 }, { lane: 1, lanes: 2 }, { lane: 0, lanes: 1 }]);
  });
  it('answers in the order asked, and for none', () => {
    expect(lessonLanes([at(600, 700), at(540, 660)]).map((x) => x.lane)).toEqual([1, 0]);
    expect(lessonLanes([])).toEqual([]);
  });
});
