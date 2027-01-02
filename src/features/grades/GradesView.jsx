// StudyDesk#377 (v1.24 polish) — Grades on the shared kit (design pass 2,
// "Grades & Trends", and the large-screen list-detail):
//  - the average leads (Playfair 64), with a sparkline and "0.12 better than
//    <term>" against the newest archived term, hidden when there is none;
//  - the scale and the report rule collapse into one line, "term · scale ·
//    rule", that opens Settings → Grades (the controls left this page);
//  - courses are one-line rows (dot · name · Ø points · grade). On a phone a
//    row opens in place; on tablet and desktop the course opens in the
//    detail pane, the first course selected on arrival;
//  - "Add grade" is the page's only primary; Add past course and Archive
//    term… sit in the term header's ⋯, the one archive entry point;
//  - grade rows open edit on tap, delete by swipe or ⋯, and ask first.

import { keepUnknown } from '../../lib/gradeWeight.js';
import { orderedCourses } from '../../lib/courseOrder.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { overallAverage, subjectsWithEffectiveGrades } from '../../lib/gpa.js';
import { scaleFor } from '../../lib/gradeScale.js';
import { courseFigure, scaleOf } from '../../lib/courseScale.js';
import { activeReport, reportBasis, reportText, stepLabel } from '../../lib/reportGrade.js';
import * as outbox from '../../lib/outbox.js';
import { holdDelete } from '../../lib/heldDelete.js';
import { stampNow } from '../../lib/serverClock.js';
import { haptic } from '../../lib/haptic.js';
import WeightBlocks from '../../lib/WeightBlocks.jsx';
import PastCourseModal from './PastCourseModal.jsx';
import ArchiveTermModal from './ArchiveTermModal.jsx';
import PeriodHistory from './PeriodHistory.jsx';
import GradeForm from './GradeForm.jsx';
import KindWeights from './KindWeights.jsx';
import TermWeights from './TermWeights.jsx';
import CourseScale from './CourseScale.jsx';
import DiplomaSheet from '../systems/DiplomaSheet.jsx';
import SchoolSystemAsk from '../firstday/SchoolSystemAsk.jsx';
import { answerFirstDay, askSchoolSystem, readFirstDay, schoolSystemSettled } from '../../lib/firstDay.js';
import '../../i18n/systemsStrings.js'; // sys.* (kinds, StudyDesk#412)
import { getSystem } from '../../systems/index.js';
import { engineFor } from '../../systems/diploma/index.js';
import { KIND_IDS, effectiveWeights } from '../../lib/courseAverage.js';
import '../../i18n/archiveStrings.js'; // archive.* (loaded on demand)
import '../../i18n/gradesStrings.js'; // gv2.* (loaded on demand)
import { archiveTags, archivedGroups, archivedGroupLabel, archiveOptions, openWork, openWorkText } from '../../lib/termArchive.js';
import { restoreCourses } from '../../lib/restoreCourses.js';
import ArchivedNotice from '../plan/ArchivedNotice.jsx';
import { gpaHistory } from '../../lib/gpaOfficial.js';
import { archivedTermAverages, deltaVsLastTerm, sparkPoints, creditsDiffer, currentTerm, betterDirection } from '../../lib/gradesSummary.js';
import { toLocalISO, fmtDate } from '../../lib/dates.js';
import { fmtNum } from '../../lib/units.js';
import { useShellTier } from '../../lib/useShell.js';
import { useConfirm } from '../../lib/useConfirm.js';
import { ListDetail } from '../../lib/kit/Layout.jsx';
import { ListRow, Menu } from '../../lib/kit/Menu.jsx';
import { Sheet } from '../../lib/kit/Overlay.jsx';
import { Icon } from '../../lib/kit/icons.jsx';
import './grades.css';
// Names and scale labels mix scripts; isolate each so "·" stays between them in RTL.
import { iso } from '../../lib/bidi.js';

function uid() { return crypto.randomUUID(); }
const norm = (s) => String(s ?? '').trim().toLocaleLowerCase();
// The older strings carry a leading "+ "; kit buttons draw the plus as an icon.
const plain = (s) => String(s).replace(/^\+\s*/, '');
// StudyDesk#377: the summary line opens Settings at its Grades part. The page
// travels in sessionStorage (SettingsView reads and clears 'sd-settings-page')
// rather than a shared module, which would add a chunk to the startup preload map.
function openSettingsPage(dispatch, page) {
  try { sessionStorage.setItem('sd-settings-page', page); } catch { /* private mode */ }
  dispatch({ type: 'SET_VIEW', view: 'settings' });
}

/** The ⋯ button and its menu. */
function MoreMenu({ items, label }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  return (
    <>
      <button ref={ref} type="button" className="kit-ic-btn" aria-haspopup="menu" aria-expanded={open}
        aria-label={label || t('kit.more')} title={label || t('kit.more')} onClick={() => setOpen((o) => !o)}>
        <Icon name="more" />
      </button>
      {open && <Menu anchorRef={ref} items={items} onClose={() => setOpen(false)} />}
    </>
  );
}

function Spark({ points }) {
  if (!points) return null;
  const d = points.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ');
  const [lx, ly] = points[points.length - 1];
  return (
    <svg width="72" height="28" viewBox="0 0 72 28" aria-hidden="true">
      <path d={d} fill="none" stroke="var(--muted)" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx} cy={ly} r="2.5" fill="var(--text)" />
    </svg>
  );
}

// StudyDesk#569: a new user's first visit opens on the school-system question.
// Decided when the page opens, so it never appears under someone's finger.
export default function GradesPage({ pulled, ...props }) {
  const { state, session, dispatch } = props;
  const settled = schoolSystemSettled(state);
  const [ask, setAsk] = useState(() => askSchoolSystem(readFirstDay(), state, !session || pulled));
  useEffect(() => { if (settled) answerFirstDay('system'); }, [settled]);
  return ask && !settled ? <SchoolSystemAsk dispatch={dispatch} onDone={() => setAsk(false)} /> : <GradesView {...props} />;
}

function GradesView({ state, dispatch, showFlash, session, onGo, addTick, onAddCourse, onShowArchived }) {
  const { t } = useTranslation();
  const tier = useShellTier();
  const wide = tier !== 'phone';
  const confirm = useConfirm();
  const mode = state.gradeMode || 'ib';
  const scale = scaleFor(mode, state.customScale);
  const allSubjects = orderedCourses(state.courses);
  const activeSubjects = allSubjects.filter((s) => !s.archivedAt);
  const archivedSubjects = allSubjects.filter((s) => !!s.archivedAt);
  const subjects = activeSubjects; // the Add-grade form's active list
  const grades = (state.grades || []).filter((g) => !g.deletedAt);

  const [showArchived, setShowArchived] = useState(false);

  const activeCoursesMap = useMemo(() => {
    const map = {};
    for (const s of activeSubjects) map[s.id] = s;
    return map;
  }, [activeSubjects]);
  const report = mode === 'custom' ? activeReport(scale) : null;
  const overall = useMemo(
    () => overallAverage(activeCoursesMap, state.grades || [], mode, scale),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeCoursesMap, state.grades, mode, state.customScale],
  );
  const gpa = overall.value;

  // Against the newest archived term, by GPA history's own averages.
  const archivedAvgs = useMemo(
    () => archivedTermAverages(gpaHistory(state.courses, grades, mode, scale)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.courses, state.grades, mode, state.customScale],
  );
  const direction = betterDirection(mode, scale, report);
  const hasGrades = grades.some((g) => activeCoursesMap[g.subjectId]);
  const hasAverage = hasGrades && gpa !== null; // StudyDesk#442
  const delta = hasAverage ? deltaVsLastTerm(gpa, archivedAvgs, direction) : null;
  const spark = delta ? sparkPoints([...archivedAvgs.map((a) => a.value), gpa], direction) : null;
  const term = currentTerm(state.academicTerms, toLocalISO(new Date()));

  const [expandedId, setExpandedId] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [editing, setEditing] = useState(null); // grade row being edited
  const [showAdd, setShowAdd] = useState(false);
  const [showPastCourse, setShowPastCourse] = useState(false);
  const [showArchiveTerm, setShowArchiveTerm] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showDiploma, setShowDiploma] = useState(false);

  function onAddClick(subjectId) {
    if (allSubjects.length === 0) {
      showFlash(t('gv.addCourseFirst'));
      return;
    }
    setEditing(null);
    setShowAdd({ subjectId: subjectId || subjects[0]?.id || allSubjects[0].id });
  }  // The header's Add grade (tablet/desktop) bumps addTick.
  const addTickSeen = useRef(addTick);
  useEffect(() => {
    if (addTick && addTick !== addTickSeen.current) { addTickSeen.current = addTick; onAddClick(); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addTick]);


  // v1.14 Item 8a — a course that is archived from the moment it exists, so a
  // finished term can be entered without appearing in the live GPA first. The
  // grade modal opens straight afterwards: nobody creates a past course in
  // order to look at it.
  function createPastCourse(data) {
    const id = uid();
    // Server time, like the restore that may follow it (StudyDesk#481).
    const stamp = stampNow();
    dispatch({ type: 'ADD_COURSE', id, ...data, archivedAt: stamp });
    if (session) {
      outbox.enqueue('upsert_subject', {
        id, name: data.name, color: data.color, credits: data.credits,
        semester: data.semester, schoolYear: data.schoolYear, archivedAt: stamp,
        // StudyDesk#470: the archive keeps its own time, so a restore made
        // before this is pushed still counts as the newer change.
        archivedEditedAt: stamp,
      });
    }
    setShowPastCourse(false);
    setShowArchived(true);
    showFlash(t('gv.pcCreated', { name: data.name }));
    setEditing(null);
    setShowAdd({ subjectId: id });
  }

  function saveGrade(payload) {
    const id = editing?.id || uid();
    if (editing) {
      dispatch({ type: 'EDIT_GRADE', id, ...payload });
    } else {
      dispatch({ type: 'ADD_GRADE', id, ...payload });
    }
    setShowAdd(false);
    setEditing(null);
    // limecore#130: success feedback for a saved grade.
    haptic.success();
    showFlash(editing ? t('gv.gradeUpdated') : t('gv.gradeAdded'));
    if (session) {
      outbox.enqueue('upsert_grade', {
        id, subjectId: payload.subjectId, grade: payload.grade, weight: payload.weight, kind: payload.kind, date: payload.date,
      });
    }
  }

  // StudyDesk#267: deleted here at once, pushed after the undo window.
  function delGrade(id) {
    const row = (state.grades || []).find((g) => g.id === id);
    dispatch({ type: 'DELETE_GRADE', id });
    if (!row) return;
    holdDelete({ title: t('gv.gradeDeleted'), ops: [['delete_grade', { id }]], restore: { type: 'RESTORE_DELETED', list: 'grades', row } });
  }

  // v1.2 — semester archive/restore. Dispatch first for instant UI feedback,
  // then push to Supabase. Per-row sync failures don't roll back the local
  // change (LWW will reconcile on next pull). Untagged courses archive
  // through a term (archiveTerm, StudyDesk#351), and a restore goes by
  // archived group (restoreGroup); the `restore_semester` op stays only for
  // items an older build queued.
  // v1.18.1 (StudyDesk#144): stamps in server time; see serverClock.js.
  function archiveSem(semester) {
    if (!semester) return;
    const stamp = stampNow();
    dispatch({ type: 'ARCHIVE_SEMESTER', semester, stamp });
    showFlash(t('gv.archived', { name: semester }));
    // Snapshot the courses map at enqueue time so a queued retry doesn't
    // miss courses added later — the batch is what the user intended now.
    if (session) outbox.enqueue('archive_semester', { courses: state.courses, semester, stamp });
  }

  // StudyDesk#351 — archive the courses of a term picked from the term tree,
  // at any level. An empty Period / School year tag takes the term's, so
  // Period history files the course under it; those courses are pushed whole
  // first (a content edit), then every course's archive goes up on its own
  // stamp, like a semester archive.
  function archiveTerm(option, list) {
    if (!option || !list.length) return;
    const stamp = stampNow();
    const tags = {};
    for (const c of list) {
      const tag = archiveTags(option, c);
      if (tag) tags[c.id] = tag;
    }
    // The per-course reducer cases: a tag is a content edit (EDIT_COURSE moves
    // updatedAt), the archive keeps its own stamp (ARCHIVE_COURSE).
    for (const c of list) {
      if (tags[c.id]) dispatch({ type: 'EDIT_COURSE', id: c.id, name: c.name, color: c.color, ...tags[c.id] });
      dispatch({ type: 'ARCHIVE_COURSE', id: c.id, stamp });
    }
    setShowArchiveTerm(false);
    showFlash(t('gv.archived', { name: option.name }));
    if (!session) return;
    const snapshot = {};
    for (const c of list) {
      const next = tags[c.id] ? { ...c, ...tags[c.id] } : c;
      snapshot[c.id] = next;
      if (tags[c.id]) {
        outbox.enqueue('upsert_subject', {
          id: c.id, name: c.name, credits: c.credits, color: c.color,
          semester: next.semester, schoolYear: next.schoolYear,
        });
      }
    }
    outbox.enqueue('archive_courses', { courses: snapshot, at: stamp, stamp });
  }
  // One archived group (a School year + Period pair) back to active.
  function restoreGroup(group, label) {
    restoreCourses(group.courses, { dispatch, session });
    showFlash(t('gv.restored', { name: label }));
  }

  // Group subjects by semester for the archive controls. Subjects with no
  // semester land in a sentinel "(no semester)" bucket that doesn't get a
  // semester-archive button.
  function groupBySemester(list) {
    const groups = new Map();
    for (const s of list) {
      const key = s.semester || '__nosem__';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
    return Array.from(groups.entries());
  }
  const activeGroups = useMemo(() => groupBySemester(activeSubjects), [activeSubjects]);
  const archivedList = useMemo(() => archivedGroups(state.courses), [state.courses]);
  const groupLabel = (g) => archivedGroupLabel(g, t);
  const showCredits = creditsDiffer(activeSubjects);

  // Wide screens: the first course is selected on arrival, and a selection
  // that disappears (archived, deleted) falls back to the first.
  const firstId = activeGroups[0]?.[1]?.[0]?.id || null;
  const selected = wide ? (allSubjects.find((c) => c.id === selectedId) || allSubjects.find((c) => c.id === firstId) || null) : null;

  // StudyDesk#351: a group whose name matches a timetable term archives
  // through Archive term… (which also catches its untagged courses); a
  // tag-only group archives by its tag, after asking.
  const options = useMemo(() => archiveOptions(state.academicTerms, state.courses), [state.academicTerms, state.courses]);
  async function archiveGroup(sem) {
    if (sem === '__nosem__' || options.some((o) => norm(o.name) === norm(sem))) { setShowArchiveTerm(true); return; }
    // StudyDesk#605: how much is still open is said before it leaves.
    const ids = activeSubjects.filter((c) => c.semester === sem).map((c) => c.id);
    const work = openWorkText(t, openWork(ids, state.assignments, state.exams));
    const ok = await confirm([t('gv2.archiveTagBody', { name: sem }), work].filter(Boolean).join(' '), {
      title: t('archive.archiveTerm'), confirmLabel: t('archive.archiveTerm'), danger: false,
    });
    if (ok) archiveSem(sem);
  }

  function courseFigures(s) {
    const own = grades.filter((g) => g.subjectId === s.id);
    const on = scaleOf(s, scale); // its own scale (StudyDesk#225), else the account's
    const fig = courseFigure(own, s, scale);
    const rep = fig?.report;
    const basis = rep ? reportBasis(rep, activeReport(on)) : null;
    return {
      own,
      grade: rep ? reportText(rep) : (fig == null ? '–' : fmtNum(fig.value, 2)),
      // Ø: the course mean in scale points, shown when the grade is a report
      // grade (on IB/US the grade already is the mean).
      mean: basis ? fmtNum(basis.value, basis.kind === 'whole' ? 2 : 1) : null,
      range: s.gradeScale ? iso(`${on.min}–${on.max}`) : null,
    };
  }

  function gradeRows(s, own) {
    const sorted = [...own].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    if (!sorted.length) return <div className="gv2-none">{t('gv.noGradesCourse')}</div>;
    const weighed = effectiveWeights(own, s.kindWeights, s.termWeights);
    const { steps } = scaleOf(s, scale);
    return (
      <div className="gv2-grows">
        {sorted.map((g) => {
          const label = stepLabel(g.grade, steps);
          const date = g.date ? fmtDate(g.date) : '–';
          return (
            <ListRow key={g.id} label={t('gv2.gradeLabel', { grade: label ?? g.grade, date })}
              onEdit={() => { setEditing(g); setShowAdd({ subjectId: g.subjectId }); }}
              onDelete={() => delGrade(g.id)}
              editLabel={t('common.edit')} deleteLabel={t('common.delete')}>
              <span className="gv2-g">{label ?? fmtNum(g.grade, 2)}{label && <small>{fmtNum(g.grade, 2)}</small>}</span>
              <span className="gv2-w" title={t('gv.weightTitle', { w: g.weight })}>
                {(weighed.find((w) => w.id === g.id)?.weight ?? 0) > 0
                  ? <WeightBlocks items={weighed} activeId={g.id} compact />
                  : ((Number(g.weight) === 0 || s.kindWeights?.[g.kind] === 0 || s.termWeights) && <span className="gv2-nc">{t('gv2.notCounted')}</span>)}
              </span>
              <span className="gv2-kind">{g.kind ? t(`sys.kind.${g.kind}`, { defaultValue: g.kind }) : ''}</span>
              <span className="gv2-date">{date}</span>
            </ListRow>
          );
        })}
      </div>
    );
  }

  // StudyDesk#412 — the kinds on offer: the school system's, else the shared
  // vocabulary.
  const chosenSystem = getSystem(state.schoolSystem?.id);
  const diplomaSystem = engineFor(chosenSystem) ? chosenSystem : null;
  const kindIds = chosenSystem?.kinds?.ids ?? KIND_IDS;
  /** `field`: kindWeights, termWeights (StudyDesk#261) or gradeScale (#225). */
  function saveGrading(course, field, chosen) {
    // Nothing set on a course whose value has not been pulled yet: saving
    // that would clear the one on the server.
    const grading = { [field]: keepUnknown(chosen, course[field]) };
    if (grading[field] === undefined) return;
    dispatch({ type: 'SET_COURSE_GRADING', id: course.id, grading });
    if (session) {
      outbox.enqueue('upsert_subject', {
        id: course.id, name: course.name, credits: course.credits, color: course.color,
        semester: course.semester, schoolYear: course.schoolYear, ...grading,
      });
    }
  }
  const gradingOf = (s, own) => (
    <>
      <KindWeights course={s} grades={own} kindIds={kindIds} onSave={(w) => saveGrading(s, 'kindWeights', w)} />
      <TermWeights course={s} grades={own} terms={state.academicTerms} onGo={onGo} onSave={(w) => saveGrading(s, 'termWeights', w)} />
      <CourseScale course={s} grades={own} accountLabel={scaleShort} accountScale={scale} onSave={(x) => saveGrading(s, 'gradeScale', x)} />
    </>
  );

  function courseDetail(s) {
    const f = courseFigures(s);
    const termName = s.semester || (s.archivedAt ? groupLabel(s) : null);
    return (
      <div className="gv2-detail">
        <div className="gv2-detail-eyebrow">{[t('gv.fCourse'), termName].filter(Boolean).join(' · ')}</div>
        <h2 className="gv2-detail-name">{s.name}</h2>
        <div className="gv2-detail-fig">
          <span className="gv2-detail-grade">{f.grade}</span>
          {f.mean && <span className="gv2-mean">{`Ø ${f.mean}`}</span>}
          {f.range && <span className="gv2-mean">{f.range}</span>}
        </div>
        <div className="gv2-ghead">
          <span className="gv2-ghead-label">{t('gv.grades', { count: f.own.length })}</span>
          <button type="button" className="kit-btn" onClick={() => onAddClick(s.id)}><Icon name="plus" size={16} />{plain(t('gv.addGradeTo', { name: s.name }))}</button>
        </div>
        {gradeRows(s, f.own)}
        {gradingOf(s, f.own)}
      </div>
    );
  }

  function courseRow(s) {
    const f = courseFigures(s);
    const isOpen = wide ? selected?.id === s.id : expandedId === s.id;
    return (
      <div key={s.id} className="gv2-course">
        <button type="button" className="gv2-crow" style={{ '--gv2-dot': s.color || 'var(--muted2)' }}
          aria-current={wide ? (isOpen ? 'true' : undefined) : undefined}
          aria-expanded={wide ? undefined : isOpen}
          onClick={() => (wide ? setSelectedId(s.id) : setExpandedId(isOpen ? null : s.id))}>
          <span className="gv2-dot" style={{ background: s.color || 'var(--muted2)' }} />
          <span className="gv2-cname">{s.name}</span>
          {/* #400: one group, so a narrow row can move it below the name. */}
          <span className="gv2-figs">
            {showCredits && <span className="gv2-cr">{t('gv.cr', { count: s.credits != null ? s.credits : 1 })}</span>}
            {f.mean && <span className="gv2-mean">{`Ø ${f.mean}`}</span>}
            {f.range && <span className="gv2-mean">{f.range}</span>}
            <span className="gv2-cgrade">{f.grade}</span>
          </span>
        </button>
        {!wide && isOpen && (
          <div className="gv2-open">
            {gradeRows(s, f.own)}
            <button type="button" className="kit-btn" onClick={() => onAddClick(s.id)}><Icon name="plus" size={16} />{plain(t('gv.addGradeTo', { name: s.name }))}</button>
            {gradingOf(s, f.own)}
          </div>
        )}
      </div>
    );
  }

  const scaleShort = mode === 'us' ? t('gv2.scaleUs') : mode === 'custom'
    ? t('gv2.scaleCustom', { min: scale.min, max: scale.max }) : t('gv2.scaleIb');
  const rule = report ? t(report.method === 'averageThenConvert' ? 'gv2.ruleAverage' : 'gv2.ruleConvert') : t('gv2.ruleWeighted');
  const summary = [term?.name || t('gv2.noTerm'), scaleShort, rule].map(iso).join(' · ');

  const list = (
    <div className="gv2">
      <section className="gv2-avg" aria-label={t('gv2.average')}>
        <div className="gv2-avg-label">{t('gv2.average')}</div>
        <div className="gv2-avg-row">
          <div className={'gv2-avg-val' + (hasAverage ? '' : ' is-empty')} title={overall.projection ? t('gv.reportProjection') : undefined}>
            {/* StudyDesk#276: 0.00 is not an average. */}
            {hasAverage ? <>{overall.projection ? '≈' : ''}{fmtNum(gpa, 2)}</> : '–'}
          </div>
          {delta && (
            <div className="gv2-delta">
              <Spark points={spark} />
              <span>
                {delta.better === null ? t('gv2.same', { term: iso(delta.term) }) : (
                  <>
                    <span aria-hidden="true">{delta.better ? '↑ ' : '↓ '}</span>
                    {t(delta.better ? 'gv2.better' : 'gv2.worse', { delta: iso(fmtNum(delta.delta, 2)), term: iso(delta.term) })}
                  </>
                )}
              </span>
            </div>
          )}
        </div>
        {hasAverage && <p className="gv2-estimate">{t('dip.estimate')}{subjects.some((s) => s.gradeScale) && ` ${t('cg.converted')}`}</p>}
        <div className="gv2-summary-row">
          <button type="button" className="gv2-summary" aria-label={t('gv2.summaryAria', { summary })}
            onClick={() => openSettingsPage(dispatch, 'grades')}>
            <span>{summary}</span><Icon name="chevRight" size={18} className="kit-flip" />
          </button>
          {/* Tablet/desktop: the page header carries Add grade (App.jsx). */}
          {allSubjects.length > 0 && hasGrades && tier === 'phone' && (
            <button type="button" className="kit-btn kit-btn--primary" onClick={() => onAddClick()}>
              <Icon name="plus" size={16} />{plain(t('gv.addGrade'))}
            </button>
          )}
        </div>
      </section>

      {!term && onGo && (
        <div className="gv2-card">
          <div className="gv2-card-title">{t('gv2.setupTitle')}</div>
          <div className="gv2-card-body">{t('gv2.setupBody')}</div>
          <button type="button" className="kit-btn" onClick={() => onGo('timetable')}>{t('gv2.setupBtn')}</button>
        </div>
      )}

      {subjects.length === 0 && archivedSubjects.length > 0 && (
        <ArchivedNotice onShow={onShowArchived}>
          <button type="button" className="kit-btn" onClick={onAddCourse}>{t('av.chrome.addCourse')}</button>
          <button type="button" className="kit-btn" onClick={() => setShowPastCourse(true)}>{t('gv.addPastCourse')}</button>
        </ArchivedNotice>
      )}
      {subjects.length === 0 && archivedSubjects.length === 0 && (
        <div className="gv2-card">
          <div className="gv2-card-title">{t('gv.noCoursesTitle')}</div>
          <div className="gv2-card-body">{t('gv.noCoursesBody')}</div>
          {/* StudyDesk#465: a phone has no sidebar to add it from. */}
          <button type="button" className="kit-btn" onClick={onAddCourse}>{t('av.chrome.addCourse')}</button>
          {/* Someone whose courses are all in the past still has a way forward. */}
          <button type="button" className="kit-btn" onClick={() => setShowPastCourse(true)}>{t('gv.addPastCourse')}</button>
        </div>
      )}
      {subjects.length > 0 && !hasGrades && (
        <div className="gv2-card">
          <div className="gv2-card-title">{t('gv.noGradesTitle')}</div>
          <div className="gv2-card-body">{t('gv.noGradesBody')}</div>
          <button type="button" className="kit-btn kit-btn--primary" onClick={() => onAddClick()}>
            <Icon name="plus" size={16} />{plain(t('gv.addFirstGrade'))}
          </button>
        </div>
      )}

      {activeGroups.map(([sem, rows]) => (
        <div key={sem}>
          <div className="gv2-term">
            <bdi className="gv2-term-label">{sem === '__nosem__' ? (term ? t('gv.noSemester') : t('gv2.noTerm')) : sem}</bdi>
            <span className="gv2-term-count">{t('gv.courses', { count: rows.length })}</span>
            <MoreMenu items={[
              { label: t('gv.addPastCourse'), onSelect: () => setShowPastCourse(true) },
              { label: t('archive.archiveTerm'), onSelect: () => archiveGroup(sem) },
            ]} />
          </div>
          <div className="gv2-list">{rows.map(courseRow)}</div>
        </div>
      ))}

      {(archivedSubjects.length > 0 || diplomaSystem) && (
        <div className="gv2-foot">
          {diplomaSystem && <button type="button" className="kit-btn kit-btn--text" onClick={() => setShowDiploma(true)}>{t('dip.title')}</button>}
          {archivedSubjects.length > 0 && <button type="button" className="kit-btn kit-btn--text" onClick={() => setShowHistory(true)}>{t('archive.gpaHistory')}</button>}
          {archivedSubjects.length > 0 && <button type="button" className="kit-btn kit-btn--text" aria-expanded={showArchived} onClick={() => setShowArchived((x) => !x)}>
            {showArchived ? t('gv.hideArchived', { count: archivedSubjects.length }) : t('gv.showArchived', { count: archivedSubjects.length })}
          </button>}
        </div>
      )}

      {showArchived && archivedList.map((g) => (
        <div key={`arch-${g.key}`} className="gv2-archived">
          <div className="gv2-term">
            <bdi className="gv2-term-label">{groupLabel(g)}</bdi>
            <span className="gv2-term-count">{t('gv.courses', { count: g.courses.length })}</span>
            <MoreMenu items={[{ label: t('gv.restore'), onSelect: () => restoreGroup(g, groupLabel(g)) }]} />
          </div>
          <div className="gv2-list">{g.courses.map(courseRow)}</div>
        </div>
      ))}
    </div>
  );

  return (
    <>
      {wide && allSubjects.length > 0
        ? <div className="gv2-ld"><ListDetail tier={tier} listWidth={tier === 'desktop' ? 380 : 340} list={list}
            detail={selected ? courseDetail(selected) : null}
            empty={<p className="gv2-none">{t('gv2.pickCourseDetail')}</p>} /></div>
        : list}

      {showArchiveTerm && (
        <ArchiveTermModal
          courses={state.courses}
          terms={state.academicTerms}
          entries={state.timetableEntries}
          assignments={state.assignments}
          exams={state.exams}
          onArchive={archiveTerm}
          onClose={() => setShowArchiveTerm(false)}
        />
      )}

      {showHistory && (
        <Sheet title={t('archive.gpaHistory')} onClose={() => setShowHistory(false)}
          actions={<button type="button" className="kit-btn kit-btn--text" onClick={() => setShowHistory(false)}>{t('common.close')}</button>}>
          <PeriodHistory courses={state.courses} grades={grades} mode={mode} scale={scale} />
        </Sheet>
      )}

      {showDiploma && diplomaSystem && (
        <DiplomaSheet system={diplomaSystem} courses={mode === 'us' ? subjectsWithEffectiveGrades(state.courses, grades, scale) : []} onClose={() => setShowDiploma(false)} />
      )}

      {showPastCourse && (
        <PastCourseModal courses={state.courses} onCreate={createPastCourse} onClose={() => setShowPastCourse(false)} />
      )}

      {showAdd && (
        <GradeForm
          mode={mode}
          scale={scale}
          kindIds={kindIds}
          // v1.14 Item 8a — all courses, archived ones marked, so a grade
          // added from an archived course files against that course.
          subjects={activeSubjects}
          archivedSubjects={archivedSubjects}
          allGrades={grades}
          initial={editing ? {
            id: editing.id,
            subjectId: editing.subjectId, grade: editing.grade, weight: editing.weight, kind: editing.kind, date: editing.date,
          } : { subjectId: showAdd.subjectId }}
          isEdit={!!editing}
          onSave={saveGrade}
          onDelete={editing ? () => { delGrade(editing.id); setShowAdd(false); setEditing(null); } : null}
          onClose={() => { setShowAdd(false); setEditing(null); }}
        />
      )}
    </>
  );
}
