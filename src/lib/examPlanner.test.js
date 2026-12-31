// #154 — the exam planner. Dates are in Helsinki, which changes its clocks on
// 28 March 2027 (03:00 → 04:00) and 31 October 2027 (04:00 → 03:00).
import process from 'node:process';
import { describe, expect, it } from 'vitest';
import {
  acceptSteps, blockProblem, busyDays, cleanPrefs, defaultBlocksPerTopic, defaultPrefs, earlierPlan,
  loggedFor, planExams, planReplacing, plannableExams, timesExist, topicsOverBlocks, EARLY_DAYS, GAP_MIN,
} from './examPlanner.js';
import { INITIAL, reducer } from './appReducer.js';
import { addDays, parseLocalDate } from './dates.js';
import { localTimestamp } from './timetable.js';

process.env.TZ = 'Europe/Helsinki';

const NOW = new Date(2027, 0, 11, 8, 0); // a Monday morning
const TODAY = '2027-01-11';
const PREFS = { dailyMax: 120, blockMin: 45, from: 16 * 60, to: 21 * 60, freeDays: [] };
const topics = (...names) => names.map((title, i) => ({ id: `t${i}`, title }));
const exam = (o = {}) => ({ id: 'e1', courseId: 'c1', title: 'Mechanics', dueDate: '2027-01-25', level: 3, topics: topics('A', 'B', 'C'), ...o });
const empty = { exams: [], commitments: [], plannedSessions: [], timetableEntries: [], academicTerms: [], courses: {} };
const plan = (o = {}) => planExams({ exams: [exam()], state: empty, prefs: PREFS, now: NOW, ...o });

const codes = (r) => r.issues.map((x) => x.code);
const issue = (r, code, examId) => r.issues.find((x) => x.code === code && (!examId || x.examId === examId));
const daysOf = (blocks) => [...new Set(blocks.map((b) => b.iso))];
const hours = (b) => [b.startMin, b.startMin + b.durationMinutes];
const planned = (iso, min, durationMinutes, o = {}) => ({ id: `p-${iso}-${min}`, startsAt: localTimestamp(iso, min).toISOString(), durationMinutes, title: 'Old', ...o });

/** What must hold for every plan, whatever the input. */
function check(r, { exams, state, prefs, now, weekStart, breaks, skipPlanned }) {
  const busyOn = busyDays(state, { weekStart, breaks, skipPlanned });
  const free = new Set(prefs.freeDays);
  for (const iso of daysOf(r.blocks)) {
    const day = r.blocks.filter((b) => b.iso === iso);
    const busy = busyOn(iso);
    const already = busy.reduce((n, b) => n + (b.counts || 0), 0);
    expect(already + day.reduce((n, b) => n + b.durationMinutes, 0)).toBeLessThanOrEqual(prefs.dailyMax);
    expect(free.has(parseLocalDate(iso).getDay())).toBe(false);
    day.forEach((b, i) => {
      const [from, to] = hours(b);
      expect(from).toBeGreaterThanOrEqual(prefs.from);
      expect(to).toBeLessThanOrEqual(prefs.to);
      expect(localTimestamp(iso, from).getTime()).toBeGreaterThan(now.getTime());
      for (const x of busy) expect(from >= x.to || to <= x.from).toBe(true);
      if (i) expect(from).toBeGreaterThanOrEqual(hours(day[i - 1])[1] + GAP_MIN);
    });
  }
  for (const e of exams) {
    const mine = r.blocks.filter((b) => b.examId === e.id);
    for (const b of mine) expect(b.iso < e.dueDate).toBe(true);
    const firstReview = mine.findIndex((b) => b.kind === 'review');
    if (mine.length) {
      expect(firstReview).toBeGreaterThanOrEqual(0);
      expect(mine.slice(firstReview).every((b) => b.kind === 'review')).toBe(true);
    }
    // Every ticked topic is in the plan, unless there was one block or none.
    if (mine.length > 1) expect(new Set(mine.flatMap((b) => b.topics.map((x) => x.id))).size).toBe((e.topics || []).length);
  }
}

describe('one exam with time to spare', () => {
  const r = plan();

  it('gives each topic its blocks in order, then review', () => {
    expect(r.issues).toEqual([]);
    expect(r.blocks.map((b) => b.topics.map((x) => x.title).join() || b.kind))
      .toEqual(['A', 'A', 'B', 'B', 'C', 'C', 'review', 'review']);
  });

  it('starts when the difficulty says and spreads over the days', () => {
    expect(r.blocks[0].iso).toBe('2027-01-18'); // level 3: seven days before
    expect(daysOf(r.blocks)).toHaveLength(7);
  });

  it('reviews on the days just before the exam, not on the day itself', () => {
    expect(r.blocks.filter((b) => b.kind === 'review').map((b) => b.iso)).toEqual(['2027-01-23', '2027-01-24']);
  });

  it('is the same every time, whatever order the exams come in', () => {
    const two = [exam(), exam({ id: 'e2', dueDate: '2027-01-27' })];
    expect(plan()).toEqual(r);
    expect(plan({ exams: [...two].reverse() })).toEqual(plan({ exams: two }));
  });

  it('spreads a few blocks across a long window', () => {
    const { blocks } = plan({ exams: [exam({ level: 5, dueDate: '2027-02-10', topics: topics('A', 'B'), blocksPerTopic: 1 })] });
    const study = blocks.filter((b) => b.kind !== 'review').map((b) => b.iso);
    expect(study[0]).toBe('2027-01-20');
    expect(study[1] >= '2027-01-27').toBe(true);
  });

  it('changes nothing it was given', () => {
    const exams = Object.freeze([Object.freeze(exam())]);
    const state = Object.freeze({ ...empty, plannedSessions: Object.freeze([Object.freeze(planned('2027-01-19', 17 * 60, 45))]) });
    expect(() => plan({ exams, state })).not.toThrow();
  });
});

describe('what an exam needs', () => {
  it('follows difficulty and block length', () => {
    expect([1, 2, 3, 4, 5].map((level) => defaultBlocksPerTopic({ level }, 45))).toEqual([1, 1, 2, 3, 3]);
    expect(defaultBlocksPerTopic({ level: 3 }, 90)).toBe(1);
    expect(defaultBlocksPerTopic({ difficulty: 'hard' }, 60)).toBe(2); // an exam from an old version
  });

  it('takes the blocks per topic the user set', () => {
    const { blocks } = plan({ exams: [exam({ blocksPerTopic: 1 })] });
    expect(blocks.filter((b) => b.kind === 'topics')).toHaveLength(3);
  });

  it('plans general study when no topics are listed', () => {
    const { blocks } = plan({ exams: [exam({ topics: [] })] });
    expect(blocks.filter((b) => b.kind === 'study')).toHaveLength(8);
    expect(blocks.at(-1).kind).toBe('review');
  });
});

describe('fitting around the week', () => {
  // A lesson every Monday, and one in odd weeks only.
  const term = { id: 'y', level: 'year', name: '26/27', startsOn: '2027-01-10', endsOn: '2027-06-01' }; // a Sunday
  const lesson = (o) => ({ id: 'l', termId: 'y', subjectId: 'c1', title: 'Physics', weekday: 1, startsAt: '16:00:00', endsAt: '18:10:00', ...o });
  const training = { id: 'k', title: 'Training', weekday: 2, startsOn: '2027-01-05', startTime: '16:30:00', endTime: '18:00:00' };

  it('works around lessons and commitments, with a rest after them', () => {
    const state = { ...empty, academicTerms: [term], timetableEntries: [lesson()], commitments: [training] };
    const r = plan({ state });
    check(r, { exams: [exam()], state, prefs: PREFS, now: NOW });
    expect(r.blocks.find((b) => b.iso === '2027-01-18').startMin).toBe(18 * 60 + 30); // 18:10 + rest, on the quarter
    expect(r.blocks.find((b) => b.iso === '2027-01-19').startMin).toBe(18 * 60 + 15);
  });

  it('knows there are no lessons in a holiday', () => {
    const state = { ...empty, academicTerms: [term], timetableEntries: [lesson()] };
    const breaks = [{ id: 'b', name: 'Break', startDate: '2027-01-18', endDate: '2027-01-24' }];
    expect(plan({ state, breaks }).blocks.find((b) => b.iso === '2027-01-18').startMin).toBe(16 * 60);
  });

  it('counts A and B weeks from the user\'s first weekday', () => {
    // The term starts on a Sunday. With weeks from Sunday, 18 January is in
    // week 2; with weeks from Monday the 10th closes week 1, so it is in week 3.
    const state = { ...empty, academicTerms: [term], timetableEntries: [lesson({ weekParity: 1 })] };
    const at = (weekStart) => plan({ state, weekStart }).blocks.find((b) => b.iso === '2027-01-18').startMin;
    expect(at(0)).toBe(16 * 60);
    expect(at(1)).toBe(18 * 60 + 30);
  });

  it('leaves blocks already planned alone and counts them in the daily maximum', () => {
    const state = { ...empty, plannedSessions: [planned('2027-01-18', 17 * 60, 90), planned('2027-01-19', 16 * 60 + 30, 45)] };
    const r = plan({ state });
    check(r, { exams: [exam()], state, prefs: PREFS, now: NOW });
    expect(r.blocks.some((b) => b.iso === '2027-01-18')).toBe(false); // 90 of 120 minutes taken
    expect(r.blocks.filter((b) => b.iso === '2027-01-19').map((b) => b.startMin)).toEqual([17 * 60 + 30]);
  });

  it('ignores deleted and dropped blocks and the plan it replaces', () => {
    const at = ['2027-01-18', 16 * 60, 120];
    const state = { ...empty, plannedSessions: [
      planned(...at, { id: 'a', dismissedAt: 'x' }), planned(...at, { id: 'b', deletedAt: 'x' }), planned(...at, { id: 'c' }),
    ] };
    expect(plan({ state, skipPlanned: ['c'] })).toEqual(plan());
  });

  it('sees a block that runs past midnight on both days', () => {
    const busyOn = busyDays({ ...empty, plannedSessions: [planned('2027-01-18', 23 * 60 + 30, 90)] });
    expect(busyOn('2027-01-18')).toMatchObject([{ from: 1410, to: 1440 }]);
    expect(busyOn('2027-01-19')).toMatchObject([{ from: 0, to: 60 }]);
  });

  it('keeps the time of another exam free', () => {
    const state = { ...empty, exams: [{ id: 'x', title: 'Other', dueDate: '2027-01-18', examTime: '16:00' }] };
    expect(plan({ state }).blocks.find((b) => b.iso === '2027-01-18').startMin).toBe(18 * 60 + 15);
  });

  it('keeps free days free', () => {
    const prefs = { ...PREFS, freeDays: [0, 6] };
    const r = plan({ prefs });
    check(r, { exams: [exam()], state: empty, prefs, now: NOW });
    expect(r.issues.filter((x) => x.code === 'short')).toEqual([]);
  });
});

describe('several exams close together', () => {
  const a = exam({ id: 'a', dueDate: '2027-01-14' });
  const b = exam({ id: 'b', dueDate: '2027-01-15' });

  it('shares the time when it is short, instead of the first one taking it', () => {
    const r = plan({ exams: [a, b] }); // four days, two blocks a day, 16 needed
    check(r, { exams: [a, b], state: empty, prefs: PREFS, now: NOW });
    const n = (id) => r.blocks.filter((x) => x.examId === id).length;
    expect(n('a') + n('b')).toBe(8);
    expect(Math.abs(n('a') - n('b'))).toBeLessThanOrEqual(1);
    expect(issue(r, 'short', 'a')).toMatchObject({ needed: 360, reason: 'dailyMax' });
    expect(issue(r, 'short', 'b')).toBeTruthy();
  });

  it('fits both whenever both can fit', () => {
    // Three days before a, one more before b: exactly enough, but only if b
    // leaves the first three days to a.
    const one = { blocksPerTopic: 1 };
    const r = plan({ exams: [exam({ ...one, id: 'a', dueDate: '2027-01-14', topics: topics('A', 'B', 'C', 'D') }), exam({ ...one, id: 'b', dueDate: '2027-01-15', topics: [], level: 1, blocksPerTopic: 1 })], prefs: { ...PREFS, dailyMax: 180 } });
    expect(r.blocks.filter((x) => x.examId === 'a')).toHaveLength(6);
    expect(codes(r)).not.toContain('short');
  });
});

describe('short on time', () => {
  it('exam today: nothing to plan, and it says so', () => {
    expect(plan({ exams: [exam({ dueDate: TODAY })] })).toEqual({ blocks: [], issues: [{ code: 'examToday', examId: 'e1' }] });
  });

  it('exam tomorrow: what is left of today', () => {
    const r = plan({ exams: [exam({ dueDate: '2027-01-12' })], now: new Date(2027, 0, 11, 17, 50) });
    expect(r.blocks.map((b) => [b.iso, b.startMin, b.kind])).toEqual([[TODAY, 18 * 60 + 15, 'topics'], [TODAY, 19 * 60 + 15, 'review']]);
    expect(issue(r, 'short')).toMatchObject({ planned: 90, needed: 360 });
    expect(issue(r, 'shared')).toMatchObject({ topics: 3, blocks: 1 });
  });

  it('one block is a review of everything', () => {
    const r = plan({ exams: [exam({ dueDate: '2027-01-12' })], now: new Date(2027, 0, 11, 19, 50) });
    expect(r.blocks.map((b) => b.kind)).toEqual(['review']);
    expect(codes(r)).toEqual(['short', 'reviewOnly']);
  });

  it('exam tomorrow, late in the evening: no time left', () => {
    const r = plan({ exams: [exam({ dueDate: '2027-01-12' })], now: new Date(2027, 0, 11, 20, 45) });
    expect(r.blocks).toEqual([]);
    expect(issue(r, 'none')).toMatchObject({ planned: 0, reason: 'busy' });
  });

  it('no free time at all', () => {
    const all = Array.from({ length: 7 }, (_, weekday) => ({ id: `k${weekday}`, title: 'Work', weekday, startsOn: '2027-01-01', startTime: '15:00:00', endTime: '22:00:00' }));
    const r = plan({ state: { ...empty, commitments: all } });
    expect(r.blocks).toEqual([]);
    expect(r.issues).toEqual([{ code: 'none', examId: 'e1', planned: 0, needed: 360, reason: 'busy' }]);
    expect(codes(plan({ prefs: { ...PREFS, freeDays: [0, 1, 2, 3, 4, 5, 6] } }))).toEqual(['none']);
  });

  it('begins before the usual start when it has to, and says so', () => {
    const many = topics(...'ABCDEFGHIJ');
    const r = plan({ exams: [exam({ topics: many })] });
    expect(r.blocks).toHaveLength(22);
    expect(issue(r, 'early')).toMatchObject({ usual: '2027-01-18' });
    expect(codes(r)).not.toContain('short');
    // ...but not before a start date the user picked.
    const held = plan({ exams: [exam({ topics: many, studyStart: '2027-01-18' })] });
    expect(held.blocks[0].iso).toBe('2027-01-18');
    expect(codes(held)).toEqual(['short']);
  });

  it('does not begin months early', () => {
    const r = plan({ exams: [exam({ dueDate: '2027-06-01', topics: topics(...Array.from({ length: 60 }, (_, i) => `T${i}`)) })] });
    expect(r.blocks[0].iso >= addDays('2027-05-25', -EARLY_DAYS)).toBe(true);
    expect(codes(r)).toContain('short');
  });

  it('says when the settings leave no room for a block', () => {
    expect(codes(plan({ prefs: { ...PREFS, to: PREFS.from + 30 } }))).toEqual(['window']);
    expect(codes(plan({ prefs: { ...PREFS, dailyMax: 30 } }))).toEqual(['dailyMax']);
  });

  it('skips exams without a date or in the past', () => {
    expect(codes(plan({ exams: [exam({ id: 'x', dueDate: null }), exam({ id: 'y', dueDate: '2027-01-10' })] }))).toEqual(['past', 'noDate']);
    expect(plan({ exams: [] })).toEqual({ blocks: [], issues: [] });
  });
});

describe('when the clocks change', () => {
  const night = { ...PREFS, from: 0, to: 6 * 60, dailyMax: 480 };

  it('knows the times that do not exist or happen twice', () => {
    expect(timesExist('2027-03-28', 3 * 60, 45)).toBe(false);
    expect(timesExist('2027-03-28', 2 * 60 + 30, 45)).toBe(false);
    expect(timesExist('2027-03-28', 4 * 60, 45)).toBe(true);
    expect(timesExist('2027-10-31', 3 * 60 + 30, 45)).toBe(false);
    expect(timesExist('2027-10-31', 16 * 60, 45)).toBe(true);
    expect(timesExist('2027-01-11', 23 * 60 + 15, 45)).toBe(true); // ends at midnight
  });

  it.each([['2027-03-28', new Date(2027, 2, 27, 12)], ['2027-10-31', new Date(2027, 9, 30, 12)]])('on %s every block keeps its length and its clock time', (iso, now) => {
    const e = exam({ dueDate: addDays(iso, 1), topics: topics(...'ABCDEFGH') });
    const r = planExams({ exams: [e], state: empty, prefs: night, now });
    const day = r.blocks.filter((b) => b.iso === iso);
    expect(day.length).toBeGreaterThan(2);
    for (const b of day) expect(timesExist(iso, b.startMin, b.durationMinutes)).toBe(true);
  });

  it('keeps 16:00 at 16:00 on both sides, with no day lost', () => {
    const now = new Date(2027, 2, 20, 8);
    const { blocks } = planExams({ exams: [exam({ dueDate: '2027-04-01' })], state: empty, prefs: PREFS, now });
    expect(daysOf(blocks)).toEqual(['2027-03-25', '2027-03-26', '2027-03-27', '2027-03-28', '2027-03-29', '2027-03-30', '2027-03-31']);
    const first = daysOf(blocks).map((iso) => blocks.find((b) => b.iso === iso));
    expect(first.every((b) => b.startMin === 16 * 60)).toBe(true);
    const { actions } = acceptSteps({ blocks: first, newId: () => 'x' });
    expect(actions.map((x) => x.startsAt.slice(11, 16))).toEqual(['14:00', '14:00', '14:00', '13:00', '13:00', '13:00', '13:00']);
  });
});

describe('any week', () => {
  // A small seeded generator: the same 150 weeks on every run.
  const random = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

  it('holds the rules for 150 made-up weeks', () => {
    const rnd = random(7);
    const pick = (n) => Math.floor(rnd() * n);
    let blocksSeen = 0;
    for (let k = 0; k < 150; k += 1) {
      const now = new Date(2027, pick(12), 1 + pick(28), pick(24), pick(60));
      const day = (n) => addDays(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`, n);
      const time = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
      const exams = Array.from({ length: 1 + pick(4) }, (_, i) => exam({ id: `e${i}`, dueDate: day(1 + pick(25)), level: 1 + pick(5), topics: topics(...'ABCDEFGHIJKL'.slice(0, pick(12))) }));
      const state = {
        ...empty,
        academicTerms: [{ id: 'y', level: 'year', startsOn: day(-60), endsOn: day(200) }],
        timetableEntries: Array.from({ length: pick(12) }, (_, i) => { const s = 480 + pick(500); return { id: `l${i}`, termId: 'y', title: 'L', weekday: pick(7), startsAt: time(s), endsAt: time(s + 45 + pick(60)), weekParity: [null, 1, 2][pick(3)] }; }),
        commitments: Array.from({ length: pick(5) }, (_, i) => { const s = 900 + pick(300); return { id: `k${i}`, title: 'K', weekday: pick(7), startsOn: day(-9), startTime: time(s), endTime: time(s + 30 + pick(120)), intervalWeeks: 1 + pick(3) }; }),
        plannedSessions: Array.from({ length: pick(8) }, (_, i) => planned(day(pick(20)), pick(1440), 15 + pick(120), { id: `p${i}` })),
      };
      const from = pick(18) * 60;
      const prefs = { blockMin: [25, 45, 60, 90][pick(4)], dailyMax: 90 + pick(8) * 30, from, to: Math.min(1440, from + 180 + pick(400)), freeDays: [pick(7)] };
      const input = { exams, state, prefs, now, weekStart: pick(2) };
      const r = planExams(input);
      check(r, input);
      blocksSeen += r.blocks.length;
      // What is missing is reported: planned + missing = needed.
      for (const e of exams) {
        const n = r.blocks.filter((b) => b.examId === e.id).length * prefs.blockMin;
        const short = r.issues.find((x) => x.examId === e.id && ['short', 'none'].includes(x.code));
        if (short) expect([short.planned, short.needed > n]).toEqual([n, true]);
        else expect(n).toBeGreaterThan(0);
      }
    }
    expect(blocksSeen).toBeGreaterThan(500);
  });

  it('plans a whole exam season quickly', () => {
    const exams = Array.from({ length: 10 }, (_, i) => exam({ id: `e${i}`, level: 5, dueDate: addDays('2027-05-01', i * 2), topics: topics(...'ABCDEFGHIJKLMNO') }));
    const t0 = performance.now();
    const r = plan({ exams, prefs: { ...PREFS, dailyMax: 300, from: 540 } });
    expect(r.blocks.length).toBeGreaterThan(100);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe('topicsOverBlocks', () => {
  const run = (m, n) => topicsOverBlocks(topics(...'ABCDEFG'.slice(0, m)), n).map((x) => x.map((y) => y.title).join(''));
  it('covers every topic in order', () => {
    expect(run(3, 3)).toEqual(['A', 'B', 'C']);
    expect(run(2, 5)).toEqual(['A', 'A', 'A', 'B', 'B']);
    expect(run(7, 3)).toEqual(['ABC', 'DE', 'FG']);
    expect(run(0, 2)).toEqual(['', '']);
    expect(run(3, 0)).toEqual([]);
  });
});

describe('a block the user moved', () => {
  const block = { key: 'e1#0', examId: 'e1', iso: '2027-01-18', startMin: 960, durationMinutes: 45 };
  const state = { ...empty, commitments: [{ id: 'k', title: 'Training', startsOn: '2027-01-19', weekday: null, startTime: '00:10:00', endTime: '01:00:00' }] };
  const ctx = { blocks: [block, { ...block, key: 'e1#1', startMin: 1080 }], exam: exam(), busyOn: busyDays(state), now: NOW };
  const at = (o) => blockProblem({ ...block, ...o }, ctx);

  it('says what is in the way', () => {
    expect(at({})).toBe(null);
    expect(at({ startMin: 1050 })).toMatchObject({ code: 'overlap', with: { key: 'e1#1' } });
    expect(at({ startMin: 1035 })).toBe(null); // ends as the next one starts
    expect(at({ startMin: 1420 })).toMatchObject({ code: 'overlap', with: { title: 'Training' } }); // past midnight
    expect(at({ iso: TODAY, startMin: 480 })).toEqual({ code: 'past' });
    expect(at({ iso: '2027-01-25' })).toEqual({ code: 'afterExam' });
  });
});

describe('accepting a plan', () => {
  const { blocks } = plan();
  const named = blocks.map((b) => ({ ...b, title: `Mechanics: ${b.topics[0]?.title || 'Review'}`, notes: '' }));
  let n = 0;
  const steps = acceptSteps({ blocks: named, replace: ['old'], newTopics: [{ examId: 'e1', title: 'D' }], newId: () => `id${n++}` });

  it('writes planned blocks and nothing that counts as study', () => {
    const before = { ...INITIAL, exams: [exam()], plannedSessions: [planned('2027-01-20', 960, 45, { id: 'old', seriesId: 'e1' })] };
    const after = steps.actions.reduce(reducer, before);
    expect(after.studySessions).toEqual(before.studySessions);
    expect(after.plannedSessions).toHaveLength(8);
    expect(after.plannedSessions[0]).toMatchObject({ id: 'id0', subjectId: 'c1', title: 'Mechanics: A', durationMinutes: 45, seriesId: 'e1', fulfilledBy: null });
    expect(after.exams[0].topics.map((x) => x.title)).toEqual(['A', 'B', 'C', 'D']);
    // A second plan for the same exam finds these, from the next one on.
    expect(earlierPlan(after.plannedSessions, 'e1', NOW)).toHaveLength(8);
    expect(earlierPlan(after.plannedSessions, 'e1', new Date(2027, 0, 18, 17))).toHaveLength(6); // two were on the 18th
    expect(earlierPlan(after.plannedSessions, 'e2', NOW)).toEqual([]);
  });

  it('queues only operations every version already sends', () => {
    expect([...new Set(steps.outbox.map(([op]) => op))]).toEqual(['delete_planned', 'upsert_planned']);
    expect(steps.outbox[1][1]).toEqual({
      id: 'id0', subjectId: 'c1', startsAt: localTimestamp(blocks[0].iso, blocks[0].startMin).toISOString(),
      durationMinutes: 45, title: 'Mechanics: A', notes: '', seriesId: 'e1', fulfilledBy: null, dismissedAt: null,
    });
  });
});

describe('planning again', () => {
  const again = (o = {}) => planReplacing({ exams: [exam()], state: empty, prefs: PREFS, now: NOW, ...o });
  const old = (id, iso, min, seriesId, o = {}) => planned(iso, min, 45, { id, seriesId, ...o });

  it('an exam that gets no new block keeps its earlier ones, and the plan goes around them', () => {
    const today = exam({ id: 'today', dueDate: TODAY });
    const state = { ...empty, plannedSessions: [old('a', TODAY, 960, 'today'), old('b', '2027-01-20', 960, 'e1')] };
    const r = again({ exams: [today, exam({ dueDate: '2027-01-12' })], state });
    expect(r.replacing).toEqual(['e1']);
    expect(codes(r)).toContain('examToday');
    expect(r.blocks.length).toBeGreaterThan(0);
    for (const b of r.blocks) expect(b.iso === TODAY && b.startMin < 1005 && b.startMin + 45 > 960).toBe(false);
  });

  it('nothing fits at all: nothing is replaced', () => {
    const state = { ...empty, plannedSessions: [old('a', '2027-01-20', 960, 'e1')] };
    expect(again({ state, prefs: { ...PREFS, freeDays: [0, 1, 2, 3, 4, 5, 6] } })).toMatchObject({ blocks: [], replacing: [] });
  });

  it('is the plain plan without the earlier blocks when every exam gets some', () => {
    const state = { ...empty, plannedSessions: [old('a', '2027-01-20', 960, 'e1')] };
    expect(again({ state })).toEqual({ ...plan({ state, skipPlanned: ['a'] }), replacing: ['e1'] });
  });

  it('knows what is logged: this exam only, by the length of the session, never work', () => {
    const state = {
      plannedSessions: [old('a', TODAY, 1, 'e1', { fulfilledBy: 's1' }), old('b', TODAY, 2, 'e1', { fulfilledBy: 'elsewhere' }), old('c', TODAY, 3, 'e1', { fulfilledBy: 'gone' }),
        old('d', TODAY, 4, 'e1', { fulfilledBy: 'job' }), old('e', TODAY, 5, 'e1'), old('f', TODAY, 6, 'e2', { fulfilledBy: 's1' })],
      studySessions: [{ id: 's1', durationMinutes: 30 }, { id: 'gone', durationMinutes: 45, deletedAt: 'x' }, { id: 'job', durationMinutes: 45, activity: 'work' }],
    };
    expect(loggedFor(state, 'e1')).toEqual({ count: 2, minutes: 75 });
    expect(loggedFor({}, 'e1')).toEqual({ count: 0, minutes: 0 });
  });
});

describe('preferences', () => {
  it('start from the timetable and the "study until" setting', () => {
    expect(defaultPrefs({ timetableEntries: [], studyUntil: 20 * 60 })).toMatchObject({ from: 960, to: 1200 });
    expect(defaultPrefs({ timetableEntries: [{ id: 'l' }], studyUntil: null })).toMatchObject({ from: 540, to: 1260 });
    expect(defaultPrefs({ studyUntil: 6 * 60 })).toMatchObject({ from: 960, to: 1260 }); // earlier than the start
  });

  it('survive a damaged stored copy', () => {
    const d = defaultPrefs({});
    expect(cleanPrefs(null, d)).toEqual(d);
    expect(cleanPrefs({ dailyMax: 'x', blockMin: 7, from: 1300, to: 900, freeDays: [6, 6, 9, 'a', 0] }, d)).toEqual({ ...d, freeDays: [0, 6] });
    expect(cleanPrefs({ dailyMax: 180, blockMin: 60, from: 600, to: 1200, freeDays: [] }, d)).toEqual({ dailyMax: 180, blockMin: 60, from: 600, to: 1200, freeDays: [] });
  });
});

it('plannableExams: open, dated, today or later, earliest first', () => {
  const list = [exam({ id: 'c', dueDate: '2027-02-01' }), exam({ id: 'a', dueDate: TODAY }), exam({ id: 'd', done: true }), exam({ id: 'n', dueDate: null }), exam({ id: 'p', dueDate: '2027-01-01' })];
  expect(plannableExams(list, TODAY).map((e) => e.id)).toEqual(['a', 'c']);
});
