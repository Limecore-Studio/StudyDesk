import { describe, it, expect } from 'vitest';
import { termProblems, lessonProblems, breakProblems, blockProblems, blockerProblems, messages } from './formChecks.js';
import pf from '../i18n/planFormStrings.json';
import breaks from '../i18n/breakStrings.json';
import en from '../i18n/locales/en.json';

const exists = (key) => {
  const [ns, k] = key.split('.');
  return Boolean({ pf: pf.en, breaks: breaks.en, tt: en.tt }[ns]?.[k]);
};

const lesson = { subjectId: 'c', title: '', weekdays: [1], start: '08:00', end: '09:00' };
const block = { date: '2026-12-23', start: '10:00', duration: '45' };
const blocker = { title: 'Training', startsOn: '2026-12-23', start: '17:00', end: '18:00', repeat: 'once', endsOn: '' };
const rest = { name: 'Winter', startDate: '2026-12-21', endDate: '2027-01-06' };

describe('the five forms on FormSheet', () => {
  it('passes what is complete', () => {
    expect([
      termProblems({ name: 'Autumn', startsOn: '', endsOn: '' }), lessonProblems(lesson), breakProblems(rest),
      blockProblems(block), blockerProblems(blocker),
    ]).toEqual([{}, {}, {}, {}, {}]);
  });

  it('asks for whole minutes instead of doing nothing (#517)', () => {
    for (const duration of ['8,5', '8.5', '', '0', 'x']) {
      expect(blockProblems({ ...block, duration })).toEqual({ duration: 'pf.wholeMinutes' });
    }
    expect(blockProblems({ ...block, duration: '2000' })).toEqual({ duration: 'pf.maxMinutes' });
  });

  it('names the field that is missing or wrong', () => {
    const all = [
      termProblems({ name: '  ', startsOn: '2026-09-02', endsOn: '2026-09-01' }),
      lessonProblems({ subjectId: '', title: ' ', weekdays: [], start: '', end: '' }),
      lessonProblems({ ...lesson, end: '08:00' }),
      breakProblems({ name: '', startDate: '', endDate: '' }),
      breakProblems({ ...rest, endDate: '2026-12-01' }),
      breakProblems({ ...rest, endDate: '2028-06-01' }),
      blockProblems({ date: '', start: '', duration: '30' }),
      blockerProblems({ ...blocker, title: '', startsOn: '', end: '16:00' }),
      blockerProblems({ ...blocker, repeat: 'weekly', endsOn: '2026-12-01' }),
    ];
    expect(all).toEqual([
      { name: 'pf.needName', endsOn: 'tt.errDates' },
      { subjectId: 'tt.errIdentity', weekdays: 'tt.errNoDays', start: 'pf.needStart', end: 'pf.needEnd' },
      { end: 'tt.errOrder' },
      { name: 'pf.needName', startDate: 'pf.needFirstDay', endDate: 'pf.needLastDay' },
      { endDate: 'breaks.errOrder' },
      { endDate: 'breaks.errLong' },
      { date: 'pf.needDate', start: 'pf.needStart' },
      { title: 'pf.needName', startsOn: 'pf.needDate', end: 'tt.errOrder' },
      { endsOn: 'tt.errDates' },
    ]);
    // Every key the checks can return has a text.
    expect(all.flatMap(Object.values).filter((k) => !exists(k))).toEqual([]);
  });

  it('translates the keys for the fields', () => {
    expect(messages({ name: 'pf.needName' }, (k) => `<${k}>`)).toEqual({ name: '<pf.needName>' });
  });
});
