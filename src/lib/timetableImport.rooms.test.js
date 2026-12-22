import { describe, it, expect } from 'vitest';
import { lessonsFromIcs } from './timetableImport.js';

// StudyDesk#468 — temporary and overlapping rooms.
const monday = (w) => new Date(Date.UTC(2027, 0, 4 + 7 * w)).toISOString().slice(0, 10).replaceAll('-', '');
const lesson = (room, weeks) => weeks.flatMap((w) => [
  'BEGIN:VEVENT', `UID:${room}${w}`, `DTSTART:${monday(w)}T081500`, `DTEND:${monday(w)}T090000`, 'SUMMARY:Maths', `LOCATION:${room}`, 'END:VEVENT',
]);
const read = (...lessons) => lessonsFromIcs(
  ['BEGIN:VCALENDAR', ...lessons.flat(), 'END:VCALENDAR'].join('\r\n'), { termStart: '2027-01-04' },
).lessons.map((l) => l.room).sort();

describe('the room of an imported lesson', () => {
  it('a swap in the last listed week does not become the room', () => {
    expect(read(lesson('R101', [0, 1, 2, 3, 4, 5, 6]), lesson('R205', [7]))).toEqual(['R101']);
  });

  it('a change of room that lasted two weeks does', () => {
    expect(read(lesson('R101', [0, 1, 2, 3, 4, 5]), lesson('R205', [6, 7]))).toEqual(['R205']);
  });

  it.each([3, 4, 8])('two rooms listed together once (week %i) are still one lesson', (both) => {
    const old = [...new Set([0, 1, 2, 3, both])];
    const now = [...new Set([4, 5, 6, 7, both])];
    expect(read(lesson('R101', old), lesson('R102', now))).toEqual(['R102']);
  });

  it('rooms used together most weeks are two lessons', () => {
    expect(read(lesson('R1', [0, 1, 2, 3]), lesson('R2', [0, 1, 2, 3]))).toEqual(['R1', 'R2']);
  });
});
