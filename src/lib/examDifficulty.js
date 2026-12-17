// Exam difficulty — how many days before the exam the study plan starts, and
// the colour each level is shown in.
//
// Pulled out of App.jsx (SD-6) because both the exam form (now PlanForms.jsx in
// features/plan) and ExamCard (still in App.jsx) need them, and a component
// file cannot export constants under react-refresh/only-export-components.

export const DIFFICULTY_DAYS = { easy: 3, medium: 7, hard: 14, brutal: 21 };
// #389 (v1.24): a 1–5 level, stored as exams.difficulty_level next to the
// old name, which every shipped build still reads. The migration
// (20261212_exam_time_difficulty_start.sql) keeps the two in step on the
// server with this same table; an exam without a level takes it from its name,
// so every existing exam keeps its lead time. Indexed by level.
export const LEVEL_DAYS = [0, 3, 5, 7, 14, 21];
export const LEVEL_NAME = [null, 'easy', 'medium', 'medium', 'hard', 'brutal'];
export const NAME_LEVEL = { easy: 1, medium: 3, hard: 4, brutal: 5 };
export const examLevel = (e) => e.level || NAME_LEVEL[e.difficulty] || 3;

export const DIFFICULTY_COLORS = { easy: '#2e7d52', medium: '#d4860a', hard: '#c0392b', brutal: '#6d3fa0' };
