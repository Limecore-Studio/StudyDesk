import { lazy, Suspense, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fmtDateFull, toLocalISO } from "../../lib/dates.js";
import { doneItems } from "../../lib/doneList.js";
import DoneList from "../actions/DoneList.jsx";
import { byDueAsc, byDueDesc } from "../../lib/dueAt.js";
import AsgnItem from "./AsgnItem.jsx";
import ExamCard from "./ExamCard.jsx";
import { fmtDuration, fmtHours, fmtMins, fmtNum } from "../../lib/units.js";
import { subjectEffectiveGrade } from "../../lib/gpa.js";
import { COURSE_BACK } from "../../lib/backNav.js";
import { SectionHeader, EmptyState } from "../../lib/kit/Layout.jsx";
import { Menu } from "../../lib/kit/Menu.jsx";
import { Icon } from "../../lib/kit/icons.jsx";
import "../../i18n/planFormStrings.js";
import { isWork, studyOnly } from "../../lib/sessionActivity.js";
import { WorkTag } from "../timer/WorkChoice.jsx";

const ExamPlannerSheet = lazy(() => import("./ExamPlannerSheet.jsx"));

// ── CourseDetailView — the middle pane of the desktop three-pane layout ──────
//
// v1.9 Item 14a. Replaces `StatusView`, which was written for the `status`
// route and then never mounted — clicking a course in the sidebar dispatched
// `view:"status"` and rendered nothing at all. Rather than restore a component
// that only listed assignments, this is the course-detail pane the build plan
// asks for: the sidebar is the list, this is the detail, and on the desktop
// tier a third column carries what is coming up and what has been put in.
export default function CourseDetailView({ state, dispatch, session, showFlash, tier, onAddAsgn, onAddExam, onEditCourse, onStartFocus, onExamBlocks }) {
  const { t } = useTranslation();
  const ac = state.activeCourse;
  const course = ac ? state.courses[ac] : null;
  // v1.19 (#87) — this course's Done list. Above the early return: a hook.
  const [showDone, setShowDone] = useState(false);
  const [planExam, setPlanExam] = useState(null); // #154: the exam the planner is open on
  const moreRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);

  if (!course || course.deletedAt) {
    return <div className="empty">{t('cal.courseGone')}</div>;
  }

  const assignments = state.assignments.filter(a => a.courseId === ac);
  const open = assignments.filter(a => !a.done)
    .sort(byDueAsc);
  const done = assignments.filter(a => a.done)
    .sort(byDueDesc);
  const exams = state.exams.filter(e => e.courseId === ac);
  // v1.18.1 (#148): byDueAsc puts an exam with no date last.
  const openExams = exams.filter(e => !e.done).sort(byDueAsc);
  const doneCount = doneItems(state, { courseId: ac }).length;

  const sessions = (state.studySessions || []).filter(s => !s.deletedAt && s.subjectId === ac);
  const totalMin = studyOnly(sessions).reduce((n, s) => n + (s.durationMinutes || 0), 0);

  // Weighted mean of this course's own grades. No scale conversion: every
  // grade within one course shares the same scale, so the raw weighted mean is
  // the honest number here — converting would need the GPA machinery and would
  // say something different from what the Grades screen already shows.
  const grades = (state.grades || []).filter(g => !g.deletedAt && g.subjectId === ac);
  // v2 (StudyDesk#412): with weights by kind of grade the same number the
  // Grades screen shows; without, the plain weighted mean as before.
  const mean = subjectEffectiveGrade(grades, course.kindWeights, course.termWeights);

  // #381 (C2): no tile that says nothing. Three tiles, and Average as a
  // fourth only once the course has a grade; the grid takes as many columns
  // as there are tiles (two by two on a phone), so no empty cell is left.
  const stats = [
    { label: t('cal.statOpen'), value: open.length },
    { label: t('cal.statExams'), value: openExams.length },
    { label: t('cal.statStudied'), value: totalMin >= 60 ? fmtHours(totalMin, 0) : fmtMins(totalMin) },
    ...(mean === null ? [] : [{ label: t('cal.statAverage'), value: fmtNum(mean, 2) }]),
  ];
  // "Autumn · 2026–27 · 1 credit": joined, so a missing part leaves no stray
  // dot, a year range gets its en dash, and credits are plural per language.
  const sub = [
    course.semester,
    course.schoolYear && String(course.schoolYear).replace(/(\d)-(\d)/, '$1–$2'),
    course.credits != null && t('pf.credits', { count: Number(course.credits) }),
    course.archivedAt && t('cal.archived'),
  ].filter(Boolean);

  const body = (
    <div className="cdv">
      {/* #381 (C2): the course name is the page title above, so it is not
          repeated here. Back to Plan (the same step as Android Back, #380) and
          Edit in the ⋯ sit at the top of the page. */}
      <div className="cdv-head" style={{ borderInlineStartColor: course.color }}>
        <button type="button" className="kit-ic-btn cdv-back" aria-label={t('pf.backToPlan')} title={t('pf.backToPlan')} onClick={() => dispatch(COURSE_BACK)}>
          <Icon name="back" className="kit-flip" />
        </button>
        {/* Each part isolated: in Arabic, "2026–27" laid out bare in an RTL
            line comes out as "27–2026". */}
        <div className="cdv-sub">{sub.map((p, i) => <span key={i}>{i > 0 && ' · '}<bdi>{p}</bdi></span>)}</div>
        <button ref={moreRef} type="button" className="kit-ic-btn" aria-haspopup="menu" aria-expanded={menuOpen}
          aria-label={t('pf.courseActions')} title={t('pf.courseActions')} onClick={() => setMenuOpen((o) => !o)}>
          <Icon name="more" />
        </button>
        {menuOpen && <Menu anchorRef={moreRef} onClose={() => setMenuOpen(false)}
          items={[{ label: t('pf.editCourse'), onSelect: () => onEditCourse({ id: course.id, name: course.name, color: course.color }) }]} />}
      </div>

      <div className={"cdv-stats n" + stats.length}>
        {stats.map(s => (
          <div key={s.label} className="cdv-stat">
            <div className="cdv-stat-value">{s.value}</div>
            <div className="cdv-stat-label">{s.label}</div>
          </div>
        ))}
      </div>

      <SectionHeader label={t('av.pl.assignments')} addLabel={t('pf.add')} onAdd={onAddAsgn} />
      {open.length === 0 && <EmptyState icon="check" text={t('pf.emptyAsgn')} actionLabel={t('pf.addAssignment')} onAction={onAddAsgn} />}
      {open.map(a => <AsgnItem key={a.id} asgn={a} all={state.assignments} courses={state.courses} dispatch={dispatch} attachments={state.attachments} session={session} showFlash={showFlash} />)}
      {done.length > 0 && (
        <details style={{ marginBottom: 16 }}>
          <summary style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--muted)", cursor: "pointer", padding: "8px 0" }}>
            {t('av.pl.completed', { count: done.length })}
          </summary>
          {done.map(a => <AsgnItem key={a.id} asgn={a} all={state.assignments} courses={state.courses} dispatch={dispatch} attachments={state.attachments} session={session} showFlash={showFlash} />)}
        </details>
      )}
      {/* Assignments, exams and Next Up tasks for this course, by the day they
          were ticked; the fold above only ever held assignments. */}
      {doneCount > 0 && (
        <button type="button" className="done-open" onClick={() => setShowDone(true)}>{t('done.open', { count: doneCount })}</button>
      )}
      {showDone && <DoneList state={state} dispatch={dispatch} courseId={ac} showFlash={showFlash} onClose={() => setShowDone(false)} />}

      {/* "Exams", as on Plan: this section never held a calendar. */}
      <SectionHeader label={t('cal.statExams')} addLabel={t('pf.add')} onAdd={onAddExam} />
      {openExams.length === 0 && <EmptyState icon="calendar" text={t('pf.emptyExams')} actionLabel={t('pf.addExam')} onAction={onAddExam} />}
      {openExams.map(e => <ExamCard key={e.id} exam={e} onExamBlocks={onExamBlocks} all={state.exams} courses={state.courses} dispatch={dispatch} onStartFocus={onStartFocus} onPlanStudy={setPlanExam} />)}
      {planExam && <Suspense fallback={null}><ExamPlannerSheet state={state} dispatch={dispatch} session={session} showFlash={showFlash} examId={planExam} onAddExam={onAddExam} onClose={() => setPlanExam(null)} /></Suspense>}
    </div>
  );

  if (tier !== 'desktop') return body;

  // Third pane. Recent sessions only — the full history has its own screen,
  // and a course pane that grows without bound stops being a summary.
  const recent = sessions
    .slice()
    .sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt))
    .slice(0, 8);

  return (
    <div className="cdv-split">
      {body}
      <aside className="cdv-aside">
        <div className="cdv-aside-label">{t('cal.recentSessions')}</div>
        {recent.length === 0 && <div className="cdv-aside-empty">{t('cal.noSessionsYet')}</div>}
        {recent.map(s => (
          <div key={s.id} className="cdv-session">
            <div className="cdv-session-when">{fmtDateFull(toLocalISO(new Date(s.startedAt)))}</div>
            <div className="cdv-session-len">
              {fmtDuration(s.durationMinutes)}
              {s.focusRating != null && <span className="cdv-session-focus"> · {t('cal.focus', { n: s.focusRating })}</span>}
              {isWork(s) && <>{' '}<WorkTag /></>}
            </div>
          </div>
        ))}
      </aside>
    </div>
  );
}
