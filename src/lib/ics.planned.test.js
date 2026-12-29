import { describe, it, expect } from 'vitest';
import { buildIcs } from './ics.js';
import { parseIcs } from './icsParse.js';

// #154: the exam planner exports the study blocks it made.
const now = new Date(Date.UTC(2027, 0, 1));
const block = { id: 'p1', subjectId: 'c1', startsAt: '2027-03-27T14:00:00.000Z', durationMinutes: 45, title: 'Mechanics: Forces, energy', notes: '' };
const state = { courses: { c1: { id: 'c1', name: 'Physics' } }, exams: [{ id: 'e1', courseId: 'c1', title: 'Mechanics', dueDate: '2027-04-01' }], plannedSessions: [block] };
const build = (s = state, o = { planned: true }) => buildIcs(s, { now, ...o });

describe('ICS export of planned blocks', () => {
  it('writes a block as the moment it is stored as, busy, with a stable id', () => {
    const { text, count } = build();
    expect(count).toBe(2); // with the exam
    expect(text).toContain('UID:planned-p1@studydesk.limecore.dev\r\n');
    expect(text).toContain('DTSTART:20270327T140000Z\r\nDTEND:20270327T144500Z\r\n');
    expect(text).toContain('SUMMARY:Mechanics: Forces\\, energy — Physics\r\n');
    expect(text).toContain('TRANSP:OPAQUE');
  });
  it('leaves them out of the ordinary calendar export', () => {
    expect(build(state, {}).text).not.toContain('planned-p1');
  });
  it('leaves out kept, dropped, deleted and broken blocks', () => {
    const plannedSessions = [{ ...block, fulfilledBy: 's' }, { ...block, dismissedAt: 'x' }, { ...block, deletedAt: 'x' }, { ...block, startsAt: 'soon' }, { ...block, startsAt: null }];
    expect(build({ ...state, exams: [], plannedSessions }).count).toBe(0);
  });
  it('can be read back', () => {
    expect(JSON.stringify(parseIcs(build().text))).toContain('Forces, energy');
  });
});
