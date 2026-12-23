import { describe, it, expect } from 'vitest';
import { lessonsFromIcs } from './timetableImport.js';

// StudyDesk#467 — single events beside weekly rules.
const ev = (uid, lines) => ['BEGIN:VEVENT', `UID:${uid}`, ...lines, 'END:VEVENT'];
const at = (day, from, to) => [`DTSTART:${day}T${from}00`, `DTEND:${day}T${to}00`];
const cal = (...events) => ['BEGIN:VCALENDAR', ...events.flat(), 'END:VCALENDAR'].join('\r\n');
const term = { termStart: '2027-01-04', termEnd: '2027-03-28' };
const maths = ev('m', [...at('20270104', '0815', '0900'), 'RRULE:FREQ=WEEKLY', 'SUMMARY:Maths']);
const exams = [
  ev('e1', [...at('20270201', '0900', '1200'), 'SUMMARY:Exam Maths']),
  ev('e2', [...at('20270203', '0900', '1200'), 'SUMMARY:Exam Physics']),
];

describe('single events in one week, lessons as weekly rules', () => {
  it('are one-offs, not weekly lessons', () => {
    const r = lessonsFromIcs(cal(maths, ...exams), term);
    expect(r.lessons.map((l) => l.title)).toEqual(['Maths']);
    expect(r.stats.oneOff).toBe(2);
  });

  it('a file of one week without rules is still a whole timetable', () => {
    const r = lessonsFromIcs(cal(...exams), term);
    expect(r.lessons.map((l) => l.title)).toEqual(['Exam Maths', 'Exam Physics']);
  });

  it('a rule that ended before the term does not count', () => {
    const old = ev('o', [...at('20260105', '0815', '0900'), 'RRULE:FREQ=WEEKLY;COUNT=3', 'SUMMARY:Old']);
    const r = lessonsFromIcs(cal(old, ...exams), term);
    expect(r.lessons).toHaveLength(2);
  });
});
