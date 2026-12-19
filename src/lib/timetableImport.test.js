import { describe, it, expect } from 'vitest';
import { lessonsFromIcs, planImport } from './timetableImport.js';

// A school export: one VEVENT per dated lesson, floating local times.
const ev = (uid, date, from, to, summary, loc = '', extra = '') => [
  'BEGIN:VEVENT', `UID:${uid}`, `DTSTART:${date.replace(/-/g, '')}T${from.replace(':', '')}00`, `DTEND:${date.replace(/-/g, '')}T${to.replace(':', '')}00`,
  `SUMMARY:${summary}`, loc ? `LOCATION:${loc}` : '', extra, 'END:VEVENT',
].filter(Boolean).join('\r\n');
const cal = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Timetable 10B', ...events, 'END:VCALENDAR'].join('\r\n');

// Mondays of January-February 2027 (Mon 2027-01-04 ...).
const monday = (n) => { const d = new Date(2027, 0, 4 + 7 * n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

describe('lessons from an iCalendar export', () => {
  it('turns weekly occurrences into weekly lessons, in Monday-first order', () => {
    const events = [];
    for (let w = 0; w < 8; w++) {
      events.push(ev(`m${w}`, monday(w), '08:15', '09:00', 'Maths', 'R101'));
      events.push(ev(`h${w}`, addDays(monday(w), 2), '10:00', '10:45', 'History', 'R202'));
    }
    const r = lessonsFromIcs(cal(...events), { termStart: monday(0) });
    expect(r.name).toBe('Timetable 10B');
    expect(r.lessons.map((l) => [l.title, l.weekday, l.startsAt, l.endsAt, l.room, l.weekParity])).toEqual([
      ['Maths', 1, '08:15', '09:00', 'R101', null],
      ['History', 3, '10:00', '10:45', 'R202', null],
    ]);
  });

  it('still counts a lesson that was missed in a holiday week', () => {
    const events = [0, 1, 2, 4, 5, 6, 7].map((w) => ev(`m${w}`, monday(w), '08:15', '09:00', 'Maths'));
    events.push(ev('x', addDays(monday(3), 1), '09:00', '09:45', 'Biology'));
    for (let w = 0; w < 8; w++) if (w !== 3) events.push(ev(`b${w}`, addDays(monday(w), 1), '09:00', '09:45', 'Biology'));
    const r = lessonsFromIcs(cal(...events), { termStart: monday(0) });
    expect(r.lessons.map((l) => l.title).sort()).toEqual(['Biology', 'Maths']);
  });

  it('recognises a lesson every other week and counts the parity from the term start', () => {
    const events = [];
    for (let w = 0; w < 8; w++) events.push(ev(`m${w}`, monday(w), '08:15', '09:00', 'Maths'));
    for (const w of [0, 2, 4, 6]) events.push(ev(`c${w}`, addDays(monday(w), 4), '13:00', '14:30', 'Chemistry lab'));
    for (const w of [1, 3, 5, 7]) events.push(ev(`p${w}`, addDays(monday(w), 4), '13:00', '14:30', 'Physics lab'));
    const r = lessonsFromIcs(cal(...events), { termStart: monday(0) });
    const by = Object.fromEntries(r.lessons.map((l) => [l.title, l.weekParity]));
    expect(by).toEqual({ Maths: null, 'Chemistry lab': 1, 'Physics lab': 2 });
    // The same lessons with the term starting a week later swap their parity.
    const later = lessonsFromIcs(cal(...events), { termStart: monday(1) });
    expect(Object.fromEntries(later.lessons.map((l) => [l.title, l.weekParity]))).toEqual({ Maths: null, 'Chemistry lab': 2, 'Physics lab': 1 });
  });

  it('leaves out one-offs, cancelled lessons, all-day events and lessons without a usable time', () => {
    const events = [];
    for (let w = 0; w < 6; w++) events.push(ev(`m${w}`, monday(w), '08:15', '09:00', 'Maths'));
    events.push(ev('sub', addDays(monday(2), 3), '11:00', '11:45', 'Cover lesson'));
    events.push(ev('gone', addDays(monday(1), 1), '11:00', '11:45', 'Art', '', 'STATUS:CANCELLED'));
    events.push('BEGIN:VEVENT\r\nUID:ad\r\nDTSTART;VALUE=DATE:20270105\r\nSUMMARY:Sports day\r\nEND:VEVENT');
    events.push(ev('bad', addDays(monday(0), 1), '12:00', '11:00', 'Backwards'));
    const r = lessonsFromIcs(cal(...events), { termStart: monday(0) });
    expect(r.lessons.map((l) => l.title)).toEqual(['Maths']);
    expect(r.stats).toMatchObject({ oneOff: 1, cancelled: 1, allDay: 1, unusable: 1 });
  });

  it('a one-week export is that week’s timetable', () => {
    const r = lessonsFromIcs(cal(ev('a', monday(0), '08:15', '09:00', 'Maths'), ev('b', addDays(monday(0), 1), '08:15', '09:00', 'Art')), { termStart: monday(0) });
    expect(r.lessons.map((l) => l.title)).toEqual(['Maths', 'Art']);
    expect(r.stats.oneOff).toBe(0);
  });

  it('reads weekly rules, with several days and alternating weeks', () => {
    const rule = (uid, date, rrule, summary) => ev(uid, date, '08:15', '09:00', summary, '', `RRULE:${rrule}`);
    const r = lessonsFromIcs(cal(
      rule('a', monday(0), 'FREQ=WEEKLY;BYDAY=MO,WE', 'Maths'),
      rule('b', monday(1), 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU', 'Lab'),
      rule('c', monday(0), 'FREQ=MONTHLY', 'Monthly thing'),
    ), { termStart: monday(0) });
    expect(r.lessons.map((l) => [l.title, l.weekday, l.weekParity])).toEqual([['Maths', 1, null], ['Lab', 2, 2], ['Maths', 3, null]]);
    expect(r.stats.unsupported).toBe(1);
  });

  it('never throws on rubbish', () => {
    expect(lessonsFromIcs('not a calendar').lessons).toEqual([]);
    expect(lessonsFromIcs(null).lessons).toEqual([]);
  });
});

describe('planImport', () => {
  const lessons = [{ key: 'k1', title: 'maths', room: 'R1', weekday: 1, startsAt: '08:15', endsAt: '09:00', weekParity: null }];

  it('links a lesson to a course of the same name and never writes study sessions', async () => {
    const rows = await planImport({ lessons, termId: 't1', userId: 'u1', courses: [{ id: 'c1', name: 'Maths' }] });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ termId: 't1', subjectId: 'c1', weekday: 1, startsAt: '08:15', endsAt: '09:00', room: 'R1', weekParity: null });
    expect(Object.keys(rows[0])).not.toContain('studySessions');
  });

  it('ids are stable per account and term, so importing again updates instead of duplicating', async () => {
    const a = await planImport({ lessons, termId: 't1', userId: 'u1' });
    const b = await planImport({ lessons, termId: 't1', userId: 'u1' });
    const otherTerm = await planImport({ lessons, termId: 't2', userId: 'u1' });
    const otherUser = await planImport({ lessons, termId: 't1', userId: 'u2' });
    expect(a[0].id).toBe(b[0].id);
    expect(a[0].id).not.toBe(otherTerm[0].id);
    expect(a[0].id).not.toBe(otherUser[0].id);
    expect(a[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
    const again = await planImport({ lessons, termId: 't1', userId: 'u1', existingIds: new Set([a[0].id]) });
    expect(again[0].known).toBe(true);
  });
});

describe('import sheet strings', () => {
  it('every tti key the sheet and the Timetable ask for exists in all ten languages', async () => {
    const { readFileSync } = await import('node:fs');
    const all = JSON.parse(readFileSync(new URL('../i18n/ttImportStrings.json', import.meta.url), 'utf8'));
    const files = ['../features/timetable/ImportSheet.jsx', '../features/timetable/TimetableView.jsx'];
    const keys = new Set(['err.invalid', 'err.cors', 'err.forbidden', 'err.failed']);
    for (const f of files) {
      const src = readFileSync(new URL(f, import.meta.url), 'utf8');
      for (const m of src.matchAll(/t\('tti\.([a-zA-Z.]+)'/g)) keys.add(m[1]);
    }
    const en = Object.keys(all);
    expect(en).toHaveLength(10);
    for (const lng of en) for (const k of keys) {
      expect(k.split('.').reduce((o, p) => o?.[p], all[lng]), `${lng}: ${k}`).toBeTypeOf('string');
    }
  });
});
