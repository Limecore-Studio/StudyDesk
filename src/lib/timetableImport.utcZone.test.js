import { describe, it, expect, vi, afterEach } from 'vitest';
import { lessonsFromIcs } from './timetableImport.js';

// StudyDesk#466 — a calendar whose own zone is UTC names no school zone.
const cal = (zone) => [
  'BEGIN:VCALENDAR', `X-WR-TIMEZONE:${zone}`,
  'BEGIN:VEVENT', 'UID:a', 'DTSTART:20270104T060000Z', 'DTEND:20270104T064500Z', 'SUMMARY:Maths', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

describe('a UTC zone line', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['UTC', 'Etc/UTC', 'GMT', 'Etc/GMT', 'utc'])('%s follows the device zone', (zone) => {
    vi.stubEnv('TZ', 'Europe/Helsinki');
    const r = lessonsFromIcs(cal(zone), { termStart: '2027-01-04' });
    expect(r.lessons.map((l) => [l.weekday, l.startsAt])).toEqual([[1, '08:00']]);
  });
});
