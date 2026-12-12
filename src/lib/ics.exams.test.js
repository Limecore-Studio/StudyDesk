import { describe, it, expect } from 'vitest';
import { buildIcs } from './ics.js';

// #392: an exam with a time (#389) is a timed, floating event; without one it
// stays all-day.
const now = new Date(2026, 11, 1);
const exam = { id: 'e1', courseId: 'c1', title: 'Optics quiz', dueDate: '2026-12-28', notes: '', done: false };
const vevents = (text) => text.split('BEGIN:VEVENT').slice(1).map((v) => v.split('END:VEVENT')[0]);

describe('ICS export of an exam', () => {
  it('writes a timed exam as a floating local time with no end', () => {
    const [ev] = vevents(buildIcs({ exams: [{ ...exam, examTime: '09:30' }] }, { now }).text);
    expect(ev).toContain('DTSTART:20261228T093000\r\n');
    expect(ev).not.toMatch(/DTSTART[^\r]*Z\r\n/); // floating, not UTC
    expect(ev).not.toContain('TZID');
    expect(ev).not.toContain('DTEND');
  });
  it('keeps an exam without a time all-day', () => {
    const [ev] = vevents(buildIcs({ exams: [exam] }, { now }).text);
    expect(ev).toContain('DTSTART;VALUE=DATE:20261228\r\n');
    expect(ev).toContain('DTEND;VALUE=DATE:20261229\r\n');
  });
  it('treats a stored HH:MM:SS time the same, and junk as no time', () => {
    const [a] = vevents(buildIcs({ exams: [{ ...exam, examTime: '14:05:00' }] }, { now }).text);
    expect(a).toContain('DTSTART:20261228T140500\r\n');
    const [b] = vevents(buildIcs({ exams: [{ ...exam, examTime: 'soon' }] }, { now }).text);
    expect(b).toContain('DTSTART;VALUE=DATE:20261228\r\n');
  });
});
