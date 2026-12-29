import { describe, it, expect } from 'vitest';
import { lessonsFromIcs, planImport } from './timetableImport.js';
import { weekParityOf } from './timetable.js';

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

  it('a double lesson that some weeks list as two singles is one lesson (#428)', () => {
    const double = (w) => ev(`d${w}`, monday(w), '14:10', '15:45', 'Maths', '621');
    const singles = (w) => [ev(`a${w}`, monday(w), '14:10', '14:55', 'Maths', '620'), ev(`b${w}`, monday(w), '15:00', '15:45', 'Maths', '621')];
    const times = (events) => lessonsFromIcs(cal(...events), { termStart: monday(0) }).lessons.map((l) => `${l.startsAt}-${l.endsAt}`);
    expect(times([0, 1, 4, 6].map(double).concat([2, 3, 5].flatMap(singles)))).toEqual(['14:10-15:45']);
    expect(times([2, 3].map(double).concat([0, 1, 4, 5, 6].flatMap(singles)))).toEqual(['14:10-14:55', '15:00-15:45']);
    // Longer for good from week 4: both are kept, as before.
    expect(times([4, 5, 6, 7].map(double).concat([0, 1, 2, 3].map((w) => singles(w)[0])))).toHaveLength(2);
    // Both on the same day: a double and a single are two lessons.
    expect(times([0, 1, 2, 3].flatMap((w) => [double(w), singles(w)[0]]))).toHaveLength(2);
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

// StudyDesk#428: a year-long feed with periods (jaksot) and holidays.
describe('a school-year feed (StudyDesk#428)', () => {
  const start = (n) => { const d = new Date(2026, 7, 17 + 7 * n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // week index -> jakso: breaks at 7 (autumn), 15-16 (Christmas), 24 (winter).
  const JAKSOS = [[0, 6], [8, 14], [17, 23], [25, 31]];
  const yearFeed = () => {
    const events = [];
    JAKSOS.forEach(([from, to], j) => {
      for (let w = from; w <= to; w++) {
        events.push(ev(`m${w}`, start(w), '08:15', '09:00', 'Maths', 'R1'));                          // all year
        events.push(ev(`e${w}`, addDays(start(w), 1), '09:15', '10:00', 'English', 'R2'));            // all year
        events.push(ev(`c${j}-${w}`, addDays(start(w), 2), '10:15', '11:00', `Course ${j + 1}`, 'R3')); // new each jakso
      }
    });
    events.push(ev('sub', addDays(start(10), 3), '12:00', '12:45', 'Cover lesson'));
    return cal(...events);
  };
  const titles = (r) => r.lessons.map((l) => l.title).sort();

  it('with the jakso’s dates it finds that jakso’s lessons, and counts the rest as outside', () => {
    const r = lessonsFromIcs(yearFeed(), { termStart: start(8), termEnd: addDays(start(14), 6) });
    expect(titles(r)).toEqual(['Course 2', 'English', 'Maths']);
    expect(r.stats.outside).toBe(7 * 3 * 3);
    expect(r.stats.oneOff).toBe(1); // the cover lesson
    expect(r.stats.schoolWeeks).toBe(7);
  });

  it('a whole-year term keeps what runs all year (school weeks, not calendar weeks) and drops what changed each jakso', () => {
    const r = lessonsFromIcs(yearFeed(), { termStart: start(0), termEnd: addDays(start(31), 6) });
    expect(titles(r)).toEqual(['English', 'Maths']);
    expect(r.stats.schoolWeeks).toBe(28); // the 4 break weeks do not count
  });

  it('a semester of two jaksos keeps both jaksos’ lessons', () => {
    // Course 1 and Course 2 each run 7 of 14 school weeks (50%).
    const r = lessonsFromIcs(yearFeed(), { termStart: start(0), termEnd: addDays(start(14), 6) });
    expect(titles(r)).toEqual(['Course 1', 'Course 2', 'English', 'Maths']);
  });

  it('a term without dates uses the latest stretch of weeks', () => {
    const r = lessonsFromIcs(yearFeed(), {});
    expect(titles(r)).toEqual(['Course 4', 'English', 'Maths']);
    expect(r.stats.outside).toBeGreaterThan(0);
  });

  it('the old rule (30% of calendar weeks) would have found nothing here', () => {
    // Course 2 runs 7 of 32 calendar weeks: under 30%. With the term's dates it is found.
    const r = lessonsFromIcs(yearFeed(), { termStart: start(8), termEnd: addDays(start(14), 6) });
    expect(r.lessons.some((l) => l.title === 'Course 2')).toBe(true);
  });

  it('a term that does not overlap the feed says why with numbers', () => {
    const r = lessonsFromIcs(yearFeed(), { termStart: '2030-01-01', termEnd: '2030-06-01' });
    expect(r.lessons).toEqual([]);
    expect(r.stats.events).toBeGreaterThan(0);
    expect(r.stats.outside).toBe(r.stats.events);
  });

  it('a one-week feed is that week', () => {
    const r = lessonsFromIcs(cal(ev('a', start(3), '08:15', '09:00', 'Maths'), ev('b', addDays(start(3), 1), '08:15', '09:00', 'Art')), {});
    expect(titles(r)).toEqual(['Art', 'Maths']);
    expect(r.stats.schoolWeeks).toBe(1);
  });

  it('a feed with weekly rules only, whatever the term (a rule that ended before the term is outside)', () => {
    const rule = (uid, date, rrule, summary) => ev(uid, date, '08:15', '09:00', summary, '', `RRULE:${rrule}`);
    const r = lessonsFromIcs(cal(
      rule('a', start(0), 'FREQ=WEEKLY;BYDAY=MO,WE', 'Maths'),
      rule('b', start(1), 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU', 'Lab'),
      rule('old', start(0), 'FREQ=WEEKLY;UNTIL=20261001T000000Z', 'Old course'),
    ), { termStart: start(8), termEnd: addDays(start(14), 6) });
    expect(titles(r)).toEqual(['Lab', 'Maths', 'Maths']);
    expect(r.stats.outside).toBe(1);
  });

  it('alternating weeks across holidays keep their parity', () => {
    const events = [];
    const weeks = [8, 9, 10, 11, 12, 13, 14];
    for (const w of weeks) events.push(ev(`m${w}`, start(w), '08:15', '09:00', 'Maths'));
    for (const w of weeks.filter((x) => x % 2 === 0)) events.push(ev(`a${w}`, addDays(start(w), 4), '13:00', '14:30', 'Chemistry lab'));
    for (const w of weeks.filter((x) => x % 2 === 1)) events.push(ev(`b${w}`, addDays(start(w), 4), '13:00', '14:30', 'Physics lab'));
    // plus the earlier jakso and a break, so the feed spans more than the term
    for (const w of [0, 1, 2, 3, 4, 5, 6]) events.push(ev(`z${w}`, start(w), '08:15', '09:00', 'Maths'));
    const r = lessonsFromIcs(cal(...events), { termStart: start(8), termEnd: addDays(start(14), 6) });
    const by = Object.fromEntries(r.lessons.map((l) => [l.title, l.weekParity]));
    expect(by).toEqual({ Maths: null, 'Chemistry lab': 1, 'Physics lab': 2 });
  });

  it('explains an empty file', () => {
    const r = lessonsFromIcs(cal(), { termStart: start(0) });
    expect(r.stats.events).toBe(0);
  });

  // The owner's real feed, if they saved it next to the registry. Never printed or committed.
  it('reads the owner’s own feed, when it is there', async () => {
    const { existsSync, readFileSync } = await import('node:fs');
    const { homedir } = await import('node:os');
    const file = `${homedir()}/projects/limecore/untis.ics`;
    if (!existsSync(file)) return;
    const r = lessonsFromIcs(readFileSync(file, 'utf8'), {});
    expect(r.lessons.length).toBeGreaterThan(0);
  });
});

describe('planImport', () => {
  const lessons = [{ key: 'k1', title: 'maths', room: 'R1', weekday: 1, startsAt: '08:15', endsAt: '09:00', weekParity: null }];

  it('links a lesson to a course of the same name and never writes study sessions', async () => {
    const { add } = await planImport({ lessons, termId: 't1', userId: 'u1', courses: [{ id: 'c1', name: 'Maths' }] });
    expect(add).toHaveLength(1);
    expect(add[0]).toMatchObject({ termId: 't1', subjectId: 'c1', weekday: 1, startsAt: '08:15', endsAt: '09:00', room: 'R1', weekParity: null });
    expect(Object.keys(add[0])).not.toContain('studySessions');
  });

  it('ids are stable per account and term, and a second import writes nothing', async () => {
    const a = await planImport({ lessons, termId: 't1', userId: 'u1' });
    const b = await planImport({ lessons, termId: 't1', userId: 'u1' });
    const otherTerm = await planImport({ lessons, termId: 't2', userId: 'u1' });
    const otherUser = await planImport({ lessons, termId: 't1', userId: 'u2' });
    expect(a.add[0].id).toBe(b.add[0].id);
    expect(a.add[0].id).not.toBe(otherTerm.add[0].id);
    expect(a.add[0].id).not.toBe(otherUser.add[0].id);
    expect(a.add[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
    const again = await planImport({ lessons, termId: 't1', userId: 'u1', existing: a.add });
    expect([again.add, again.update, again.gone]).toEqual([[], [], []]);
    expect(again.unchanged).toHaveLength(1);
  });
});

// StudyDesk#432-#437: importing again, and what a feed really means.
describe('re-import', () => {
  const weekly = (from, to, room = 'R101', weeks = [0, 1, 2, 3, 4, 5], title = 'Maths') => weeks.map((w) => ev(`${title}${from}${w}`, monday(w), from, to, title, room));
  const read = (events, opts = {}) => lessonsFromIcs(cal(...events), { termStart: monday(0), ...opts }).lessons;
  const plan = (lessons, existing = [], extra = {}) => planImport({ lessons, termId: 't1', userId: 'u1', existing, ...extra });
  const first = async (events, opts = {}) => (await plan(read(events), [], opts)).add;

  it('keeps the colour, course link and series the user set (#432)', async () => {
    const [made] = await first(weekly('08:15', '09:00'));
    const mine = { ...made, color: '#ff0000', subjectId: 'c9', seriesId: 's1' };
    const same = await plan(read(weekly('08:15', '09:00')), [mine]);
    expect([same.add, same.update]).toEqual([[], []]);
    const moved = await plan(read(weekly('08:15', '09:00', 'R205')), [mine]);
    expect(moved.add).toEqual([]);
    expect(moved.update).toHaveLength(1);
    expect(moved.update[0]).toMatchObject({ id: made.id, room: 'R205', color: '#ff0000', subjectId: 'c9', seriesId: 's1' });
  });

  it('brings a deleted lesson back with an explicit revival (#433)', async () => {
    const [made] = await first(weekly('08:15', '09:00'));
    expect(made.deletedAt).toBeNull();
    const again = await plan(read(weekly('08:15', '09:00')), []);
    expect(again.add[0]).toMatchObject({ id: made.id, deletedAt: null });
  });

  it('a new time is the same lesson, not a second one (#434)', async () => {
    const [made] = await first(weekly('08:15', '09:00'));
    const next = await plan(read(weekly('08:30', '09:15')), [made]);
    expect(next.add).toEqual([]);
    expect(next.update.map((r) => [r.id, r.startsAt])).toEqual([[made.id, '08:30']]);
    expect(next.gone).toEqual([]);
  });

  it('a lesson that already moved once is still recognised without this device\'s list (#471)', async () => {
    const [made] = await first(weekly('08:15', '09:00'));
    const { update: [moved] } = await plan(read(weekly('08:30', '09:15')), [made]);
    const again = await plan(read(weekly('08:45', '09:30')), [moved], { imported: new Set() });
    expect(again.add).toEqual([]);
    expect(again.update.map((r) => [r.id, r.startsAt])).toEqual([[made.id, '08:45']]);
    const gone = await plan(read(weekly('08:45', '09:30', 'R1', undefined, 'Art')), [moved], { imported: new Set() });
    expect(gone.gone.map((e) => e.id)).toEqual([made.id]);
  });

  it('a lesson made by hand is never taken for an imported one (#471)', async () => {
    const [made] = await first(weekly('08:15', '09:00'));
    const byHand = { ...made, id: crypto.randomUUID() };
    const next = await plan(read(weekly('08:30', '09:15')), [byHand]);
    expect([next.add.length, next.update.length, next.gone.length]).toEqual([1, 0, 0]);
  });

  it('a guest import is recognised after signing in (#434)', async () => {
    const lessons = read(weekly('08:15', '09:00'));
    const guest = (await planImport({ lessons, termId: 't1', userId: null })).add;
    const signedIn = await plan(lessons, guest);
    expect([signedIn.add, signedIn.update, signedIn.gone]).toEqual([[], [], []]);
  });

  it('reports lessons the file no longer has, and never touches ones made by hand', async () => {
    const [made] = await first([...weekly('08:15', '09:00')]);
    const hand = { id: 'hand-1', termId: 't1', title: 'Choir', weekday: 2, startsAt: '16:00', endsAt: '17:00', room: '', weekParity: null };
    const handMaths = { ...hand, id: 'hand-2', title: 'art', weekday: 3, startsAt: '10:00', endsAt: '10:45', color: '#0f0' };
    const art = [0, 1, 2].map((w) => ev(`art${w}`, addDays(monday(w), 2), '10:00', '10:45', 'Art', 'A1'));
    const next = await plan(read(art), [made, hand, handMaths]);
    expect(next.gone.map((e) => e.id)).toEqual([made.id]);
    expect([next.add, next.update]).toEqual([[], []]);
    expect(next.mine.map((e) => e.id)).toEqual(['hand-2']);
  });

  it('remembers an imported lesson that was changed by an earlier re-import', async () => {
    const [made] = await first(weekly('08:15', '09:00'));
    const changed = { ...made, startsAt: '08:30', endsAt: '09:15' }; // its id no longer matches its fields
    const next = await plan(read(weekly('09:00', '09:45')), [changed], { imported: new Set([made.id]) });
    expect(next.update.map((r) => r.id)).toEqual([made.id]);
    expect(next.add).toEqual([]);
  });

  it('a room change during the term is one lesson with the latest room (#437)', () => {
    const lessons = read([...weekly('08:15', '09:00', 'R101', [0, 1, 2, 3]), ...weekly('08:15', '09:00', 'R102', [4, 5, 6, 7])]);
    expect(lessons.map((l) => [l.title, l.room, l.weekParity])).toEqual([['Maths', 'R102', null]]);
  });

  it('rooms used at the same time, or taking turns by week, stay apart', () => {
    const both = read([...weekly('08:15', '09:00', 'R1'), ...weekly('08:15', '09:00', 'R2').map((e) => e.replace('UID:', 'UID:b'))]);
    expect(both.map((l) => l.room).sort()).toEqual(['R1', 'R2']);
    const turns = read([...weekly('08:15', '09:00', 'R1', [0, 2, 4]), ...weekly('08:15', '09:00', 'R2', [1, 3, 5])]);
    expect(turns.map((l) => [l.room, l.weekParity]).sort()).toEqual([['R1', 1], ['R2', 2]]);
  });
});

describe('what a feed really means', () => {
  const rule = (uid, date, rrule, summary, extra = '') => ev(uid, date, '08:15', '09:00', summary, '', `RRULE:${rrule}${extra}`);

  it('a moved single week is not a second weekly lesson (#435)', () => {
    const moved = ev('a', addDays(monday(2), 2), '13:00', '13:45', 'Maths', '', `RECURRENCE-ID:${monday(2).replace(/-/g, '')}T081500`);
    const r = lessonsFromIcs(cal(rule('a', monday(0), 'FREQ=WEEKLY;BYDAY=MO', 'Maths'), moved), { termStart: monday(0) });
    expect(r.lessons.map((l) => [l.weekday, l.startsAt])).toEqual([[1, '08:15']]);
  });

  it('honours COUNT, and UNTIL in a term without dates (#435)', () => {
    const counted = lessonsFromIcs(cal(rule('a', '2026-09-07', 'FREQ=WEEKLY;COUNT=10', 'Old')), { termStart: '2027-01-04', termEnd: '2027-03-28' });
    expect(counted.lessons).toEqual([]);
    const ended = lessonsFromIcs(cal(rule('b', '2025-09-01', 'FREQ=WEEKLY;UNTIL=20251201', 'Older')), { today: '2026-12-21' });
    expect(ended.lessons).toEqual([]);
    const running = lessonsFromIcs(cal(rule('c', '2026-09-07', 'FREQ=WEEKLY;COUNT=40', 'Now')), { termStart: '2027-01-04' });
    expect(running.lessons.map((l) => l.title)).toEqual(['Now']);
  });

  it('counts A/B weeks with the Timetable’s week start (#436)', () => {
    // Term starting Sunday 2027-01-03; Chem on Mondays 01-04, 01-18, 02-01.
    const events = [0, 1, 2, 3, 4].map((w) => ev(`m${w}`, addDays(monday(w), 1), '08:15', '09:00', 'Maths'));
    for (const w of [0, 2, 4]) events.push(ev(`c${w}`, monday(w), '10:00', '10:45', 'Chem'));
    const r = lessonsFromIcs(cal(...events), { termStart: '2027-01-03', weekStart: 0 });
    const chem = r.lessons.find((l) => l.title === 'Chem');
    for (const w of [0, 2, 4]) expect(weekParityOf(monday(w), '2027-01-03', 0)).toBe(chem.weekParity);
    expect(chem.weekParity).not.toBeNull();
  });

  it('keeps A and B apart in a term without dates (#436)', () => {
    const events = [0, 1, 2, 3, 4, 5].map((w) => ev(`m${w}`, monday(w), '08:15', '09:00', 'Maths'));
    for (const w of [0, 2, 4]) events.push(ev(`c${w}`, addDays(monday(w), 4), '13:00', '14:30', 'Chem'));
    for (const w of [1, 3, 5]) events.push(ev(`p${w}`, addDays(monday(w), 4), '13:00', '14:30', 'Phys'));
    const by = Object.fromEntries(lessonsFromIcs(cal(...events), {}).lessons.map((l) => [l.title, l.weekParity]));
    expect([by.Chem, by.Phys].sort()).toEqual([1, 2]);
  });

  it('sees alternation in short terms (#436)', () => {
    for (const weeks of [4, 5]) {
      const events = [];
      for (let w = 0; w < weeks; w++) events.push(ev(`x${w}`, monday(w), '13:00', '14:30', w % 2 ? 'Phys' : 'Chem'));
      const r = lessonsFromIcs(cal(...events), { termStart: monday(0) });
      expect(Object.fromEntries(r.lessons.map((l) => [l.title, l.weekParity])), `${weeks} weeks`).toEqual({ Chem: 1, Phys: 2 });
    }
  });
});

describe('import sheet strings', () => {
  it('every tti key the sheet and the Timetable ask for exists in all ten languages', async () => {
    const { readFileSync } = await import('node:fs');
    const all = JSON.parse(readFileSync(new URL('../i18n/ttImportStrings.json', import.meta.url), 'utf8'));
    const files = ['../features/timetable/ImportSheet.jsx', '../features/timetable/TimetableView.jsx'];
    const keys = new Set(['err.notCalendar', 'err.invalid', 'err.cors', 'err.forbidden', 'err.failed', 'none', 'noneOutside', 'noneEmpty']);
    for (const f of files) {
      const src = readFileSync(new URL(f, import.meta.url), 'utf8');
      for (const m of src.matchAll(/t\('tti\.([a-zA-Z.]+)'/g)) keys.add(m[1]);
    }
    const en = Object.keys(all);
    expect(en).toHaveLength(10);
    for (const lng of en) for (const k of keys) {
      const at = (key) => key.split('.').reduce((o, p) => o?.[p], all[lng]);
      expect(at(k) ?? at(`${k}_other`), `${lng}: ${k}`).toBeTypeOf('string');
    }
  });
});

// StudyDesk#439.
describe('the import sheet’s checks', () => {
  const lesson = (i = 1) => ({ key: `k${i}`, title: 'Maths', room: '', weekday: 1, startsAt: '08:15', endsAt: '09:00', weekParity: null });

  it('links a lesson to the current course, never an archived one', async () => {
    const courses = [{ id: 'now', name: 'Maths' }, { id: 'old', name: 'Maths', archivedAt: '2026-06-01T00:00:00Z' }];
    const { add } = await planImport({ lessons: [lesson()], termId: 't1', courses });
    expect(add[0].subjectId).toBe('now');
    const only = await planImport({ lessons: [lesson()], termId: 't1', courses: [courses[1]] });
    expect(only.add[0].subjectId).toBeNull();
  });

  it('refuses a login page and an oversized download', async () => {
    const { calendarProblem } = await import('./timetableImport.js');
    expect(calendarProblem('<html>Sign in</html>')).toBe('notCalendar');
    expect(calendarProblem('BEGIN:VCALENDAR\nEND:VCALENDAR')).toBeNull();
    expect(calendarProblem('BEGIN:VCALENDAR' + 'x'.repeat(100), 50)).toBe('failed');
  });

  it('offers nothing for removal when the file was cut at the lesson cap', async () => {
    const [made] = (await planImport({ lessons: [lesson()], termId: 't1' })).add;
    const other = { ...lesson(2), title: 'Art', weekday: 2 };
    expect((await planImport({ lessons: [other], termId: 't1', existing: [made], imported: new Set([made.id]) })).gone).toHaveLength(1);
    expect((await planImport({ lessons: [other], termId: 't1', existing: [made], imported: new Set([made.id]), partial: true })).gone).toEqual([]);
  });
});

describe('a rule that repeats a weekday', () => {
  it('is one lesson, and does not multiply its dates', () => {
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:r1', 'SUMMARY:Maths',
      'DTSTART:20260907T080000', 'DTEND:20260907T090000',
      `RRULE:FREQ=WEEKLY;BYDAY=${Array(2000).fill('MO').join(',')}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const { lessons } = lessonsFromIcs(ics, { termStart: '2026-09-01', termEnd: '2026-12-18' });
    expect(lessons).toHaveLength(1);
    expect(lessons[0].count).toBe(1);
  });
});
