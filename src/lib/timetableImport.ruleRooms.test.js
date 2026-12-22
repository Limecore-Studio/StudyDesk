import { describe, it, expect } from 'vitest';
import { lessonsFromIcs } from './timetableImport.js';

// StudyDesk#483 — a room change exported as two weekly rules.
const rule = (uid, day, room, extra = '', from = '0815', to = '0900') => [
  'BEGIN:VEVENT', `UID:${uid}`, `DTSTART:${day}T${from}00`, `DTEND:${day}T${to}00`,
  `RRULE:FREQ=WEEKLY${extra}`, 'SUMMARY:Maths', `LOCATION:${room}`, 'END:VEVENT',
];
const read = (...events) => lessonsFromIcs(
  ['BEGIN:VCALENDAR', ...events.flat(), 'END:VCALENDAR'].join('\r\n'), { termStart: '2027-01-04', termEnd: '2027-03-28' },
).lessons.map((l) => [l.weekday, l.room, l.weekParity]).sort();

describe('weekly rules for one slot in two rooms', () => {
  it('one after the other are one lesson, in the later room', () => {
    expect(read(rule('a', '20270104', 'R1', ';UNTIL=20270131T235959'), rule('b', '20270201', 'R2'))).toEqual([[1, 'R2', null]]);
  });

  it('a single week in another room between them does not become the room', () => {
    expect(read(
      rule('a', '20270104', 'R1', ';UNTIL=20270221T235959'),
      rule('b', '20270222', 'R2', ';COUNT=1'),
      rule('c', '20270301', 'R1'),
    )).toEqual([[1, 'R1', null]]);
  });

  it('running together stay two lessons', () => {
    expect(read(rule('a', '20270104', 'R1'), rule('b', '20270104', 'R2'))).toEqual([[1, 'R1', null], [1, 'R2', null]]);
  });

  it('on alternate weeks stay two lessons', () => {
    expect(read(rule('a', '20270104', 'R1', ';INTERVAL=2'), rule('b', '20270111', 'R2', ';INTERVAL=2'))).toEqual([[1, 'R1', 1], [1, 'R2', 2]]);
  });

  it('a change on one weekday of two leaves the other', () => {
    expect(read(
      rule('a', '20270104', 'R1', ';BYDAY=MO,WE;UNTIL=20270131T235959'),
      rule('b', '20270201', 'R2', ';BYDAY=MO'),
      rule('c', '20270203', 'R1', ';BYDAY=WE'),
    )).toEqual([[1, 'R2', null], [3, 'R1', null]]);
  });
});
