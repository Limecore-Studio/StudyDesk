// The deadline form's values, and what they save (StudyDesk#569).
import { COURSE_COLORS } from '../../lib/courseColors.js';

export const BLANK_COURSE = { name: '', color: COURSE_COLORS[0] };
export const BLANK_DEADLINE = { kind: 'assignment', date: '', title: '' };

/**
 * The reducer action for a deadline, without its course. Only the date is
 * asked for: a blank title becomes the word on the switch, and an assignment
 * gets no type, because nobody said it is an essay. An exam starts on the
 * middle level, as in the Add exam form.
 */
export function deadlineAction({ kind, date, title }, t) {
  const name = title.trim() || t(`fd.${kind}`);
  return kind === 'exam'
    ? { type: 'ADD_EXAM', title: name, dueDate: date, level: 3, difficulty: 'medium' }
    : { type: 'ADD_ASSIGNMENT', title: name, dueDate: date, assignType: null };
}
