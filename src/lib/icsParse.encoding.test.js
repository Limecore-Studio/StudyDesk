import { describe, it, expect, vi } from 'vitest';
import { parseIcs, decodeIcs } from './icsParse.js';
import { lessonsFromIcs } from './timetableImport.js';

// StudyDesk#438.
const cal = (lines) => ['BEGIN:VCALENDAR', ...lines, 'END:VCALENDAR'].join('\r\n');
const ev = (lines) => ['BEGIN:VEVENT', 'UID:a', ...lines, 'END:VEVENT'];
const bytes = (s) => new TextEncoder().encode(s);

describe('calendar files as they are really written (#438)', () => {
  it('a fold inside a two-byte character still reads as that character', async () => {
    const whole = bytes(cal(ev(['DTSTART:20270104T081500', 'SUMMARY:Tyätä'])));
    // Fold between the two octets of the first "ä".
    const at = whole.indexOf(0xc3) + 1;
    const folded = new Uint8Array([...whole.slice(0, at), 13, 10, 32, ...whole.slice(at)]);
    expect(parseIcs(decodeIcs(folded.buffer)).events[0].summary).toBe('Tyätä');
  });

  it('component names in any case', () => {
    const lower = cal(ev(['DTSTART:20270104T081500', 'SUMMARY:Maths'])).replace(/BEGIN:\w+|END:\w+/g, (m) => m.toLowerCase());
    expect(parseIcs(lower).events).toHaveLength(1);
  });

  it('DTSTART with DURATION and no DTEND is a lesson', () => {
    const r = lessonsFromIcs(cal(ev(['DTSTART:20270104T081500', 'DURATION:PT1H30M', 'SUMMARY:Maths'])), { termStart: '2027-01-04' });
    expect(r.lessons.map((l) => [l.startsAt, l.endsAt])).toEqual([['08:15', '09:45']]);
  });

  it('UTC times are read in the calendar’s zone, not the device’s', () => {
    vi.stubEnv('TZ', 'UTC');
    // Berlin 08:00 on Mondays, either side of the spring clock change (2027-03-28).
    const events = [['20270315', '07'], ['20270322', '07'], ['20270329', '06'], ['20270405', '06']].flatMap(([d, h], i) => (
      ['BEGIN:VEVENT', `UID:${i}`, `DTSTART:${d}T${h}0000Z`, `DTEND:${d}T${h}4500Z`, 'SUMMARY:Maths', 'END:VEVENT']
    ));
    const r = lessonsFromIcs(cal(['X-WR-TIMEZONE:Europe/Berlin', ...events]), { termStart: '2027-03-15' });
    expect(r.lessons.map((l) => [l.startsAt, l.endsAt])).toEqual([['08:00', '08:45']]);
    vi.unstubAllEnvs();
  });
});
