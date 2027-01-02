import { lazy, Suspense, useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { readCollapsed, writeCollapsed } from "../../lib/planSections.js";
import { preferredDueWindow, countsAsDue } from "../../lib/dueWindow.js";
import { byDueAsc, byDueDesc } from "../../lib/dueAt.js";
import { daysUntil, urgencyColor, urgencyLabel, examUrgencyLabel } from "../../lib/deadlines.js";
import { SectionHeader, EmptyState, ListDetail } from "../../lib/kit/Layout.jsx";
import { Icon } from "../../lib/kit/icons.jsx";
import { useShellTier } from "../../lib/useShell.js";
import "../../i18n/planFormStrings.js";
import { activeCourses } from "../../lib/courseOrder.js";
import AsgnItem from "./AsgnItem.jsx";
import ArchivedNotice from "./ArchivedNotice.jsx";
import ExamCard from "./ExamCard.jsx";

// #154: the exam planner, loaded when it opens.
const ExamPlannerSheet = lazy(() => import("./ExamPlannerSheet.jsx"));

// StudyDesk#381 (v1.24 polish, C1): the three sections use the kit's B7
// header (label, rule, quiet "+ Add", fold chevron) and B6 empty states, in
// place of v1.14's own foldable heading (#51) and a one-line "No …". The
// fold state still lives in planSections.js.
function Section({ id, label, onAdd, extra, collapsed, onToggle, children }) {
  const { t } = useTranslation();
  return <section className="plan-sec">
    <SectionHeader id={`plan-${id}`} label={label} addLabel={t('pf.add')} onAdd={onAdd} extra={extra} collapsed={!!collapsed[id]} onToggle={() => onToggle(id)}/>
    <div id={`plan-${id}`}>{!collapsed[id] && children}</div>
  </section>;
}

export default function PlanView({ state, dispatch, session, showFlash, onAddAsgn, onAddExam, onAddCourse, onOrderCourses, onEditCourse, onStartFocus, onExamBlocks, onShowArchived }) {
  const { t } = useTranslation();
  const courses = activeCourses(state.courses);
  // StudyDesk#605: archived ones are left out, and the page says where they are.
  const archived = Object.values(state.courses).filter((c) => c && !c.deletedAt && c.archivedAt).length;
  const allArchived = archived > 0 && courses.length === 0;
  const [expandedCourse, setExpandedCourse] = useState({});
  // Read once at mount, not on every render: the value only ever changes
  // through the toggle below, and reading localStorage per render would make
  // scrolling this tab hit storage.
  const [collapsed, setCollapsed] = useState(readCollapsed);
  // Read at render, like `resolveWeekStart` and `preferredDayStart` elsewhere:
  // a localStorage write is invisible to React, and this view remounts when the
  // user comes back from Settings, which is the only place it can change.
  const dueWindow = preferredDueWindow();
  const toggleSection = useCallback((id) => {
    setCollapsed((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      writeCollapsed(next);
      return next;
    });
  }, []);
  const openAsgns=state.assignments.filter(a=>!a.done).sort(byDueAsc);
  const openExams=state.exams.filter(e=>!e.done).sort(byDueAsc); // v1.18.1 (#148): undated exams last
  // #381: on desktop the assignments and exams are a list beside the selected
  // one's detail (B3). The first open item is selected until the user picks.
  const tier = useShellTier();
  const wide = tier === 'desktop';
  const [picked, setPicked] = useState(null);
  const [planner, setPlanner] = useState(null); // { examId } while the exam planner is open
  const planStudy = (examId) => setPlanner({ examId });
  const pickedItem = picked && (picked.kind === 'a' ? state.assignments : state.exams).find((x) => x.id === picked.id && !x.deletedAt);
  const sel = wide ? (pickedItem ? picked : openAsgns[0] ? { kind: 'a', id: openAsgns[0].id } : openExams[0] ? { kind: 'e', id: openExams[0].id } : null) : null;
  const selectA = wide ? (id) => () => setPicked({ kind: 'a', id }) : () => undefined;
  const selectE = wide ? (id) => () => setPicked({ kind: 'e', id }) : () => undefined;
  const isSel = (kind, id) => !!sel && sel.kind === kind && sel.id === id;
  // The root is NOT a tiling grid: this view also holds the course cards,
  // and tiling those would break them.
  // Only the flat lists tile, which is where the vertical length comes from.
  const sections = <>
    <Section id="assignments" label={t('av.pl.assignments')} onAdd={onAddAsgn} collapsed={collapsed} onToggle={toggleSection}>
    {openAsgns.length===0&&<EmptyState icon="check" text={t('pf.emptyAsgn')} actionLabel={t('pf.addAssignment')} onAction={onAddAsgn}/>}
    <div className="sd-list-tile">{openAsgns.map(a=><AsgnItem key={a.id} asgn={a} all={state.assignments} courses={state.courses} dispatch={dispatch} attachments={state.attachments} session={session} showFlash={showFlash} onSelect={selectA(a.id)} selected={isSel('a',a.id)}/>)}</div>
    {state.assignments.filter(a=>a.done).length>0&&<details style={{marginBottom:16}}><summary style={{fontFamily:"var(--font-mono)",fontSize:11,color:"var(--muted)",cursor:"pointer",padding:"8px 0"}}>{t('av.pl.completed',{count:state.assignments.filter(a=>a.done).length})}</summary>{state.assignments.filter(a=>a.done).sort(byDueDesc).map(a=><AsgnItem key={a.id} asgn={a} all={state.assignments} courses={state.courses} dispatch={dispatch} attachments={state.attachments} session={session} showFlash={showFlash} onSelect={selectA(a.id)} selected={isSel('a',a.id)}/>)}</details>}
    </Section>
    {/* v1.15 Item 1 removed this section's own calendar; #381 (C1) drops the
        "Calendar →" button that replaced it: the List / Calendar / Timetable
        switcher right above is the one way there. */}
    <Section id="exams" label={t('cal.statExams')} onAdd={onAddExam} extra={openExams.some(e=>daysUntil(e.dueDate)>0)&&<button type="button" className="kit-sec-add" onClick={()=>planStudy(null)}>{t('pf.planStudy')}</button>} collapsed={collapsed} onToggle={toggleSection}>
    {openExams.map(e=><ExamCard key={e.id} exam={e} onExamBlocks={onExamBlocks} all={state.exams} courses={state.courses} dispatch={dispatch} onStartFocus={onStartFocus} onPlanStudy={planStudy} onSelect={selectE(e.id)} selected={isSel('e',e.id)}/>)}
    {openExams.length===0&&<EmptyState icon="calendar" text={t('pf.emptyExams')} actionLabel={t('pf.addExam')} onAction={onAddExam}/>}
    {state.exams.filter(e=>e.done).length>0&&<details style={{marginBottom:16}}><summary style={{fontFamily:"var(--font-mono)",fontSize:11,color:"var(--muted)",cursor:"pointer",padding:"8px 0"}}>{t('av.pl.completedExams',{count:state.exams.filter(e=>e.done).length})}</summary>{state.exams.filter(e=>e.done).map(e=><ExamCard key={e.id} exam={e} onExamBlocks={onExamBlocks} all={state.exams} courses={state.courses} dispatch={dispatch}/>)}</details>}
    </Section>
  </>;
  return <div className="sd-page-plan">
    {allArchived && <ArchivedNotice onShow={onShowArchived}><button type="button" className="kit-btn" onClick={onAddCourse}>{t('pf.addCourse')}</button></ArchivedNotice>}
    {planner && <Suspense fallback={null}><ExamPlannerSheet state={state} dispatch={dispatch} session={session} showFlash={showFlash} examId={planner.examId} onAddExam={onAddExam} onClose={()=>setPlanner(null)}/></Suspense>}
    {wide ? <ListDetail tier={tier} listWidth={420} list={<>
      {sections}
    </>} detail={sel && (sel.kind === 'a'
      ? (() => { const a = state.assignments.find((x) => x.id === sel.id); return a && <AsgnItem key={a.id} asgn={a} all={state.assignments} courses={state.courses} dispatch={dispatch} attachments={state.attachments} session={session} showFlash={showFlash} detail/>; })()
      : (() => { const e = state.exams.find((x) => x.id === sel.id); return e && <ExamCard key={e.id} exam={e} onExamBlocks={onExamBlocks} all={state.exams} courses={state.courses} dispatch={dispatch} onStartFocus={onStartFocus} onPlanStudy={planStudy} detail/>; })())}
      empty={null}/> : <>
      {sections}
    </>}
    {/* Hidden on phones by CSS: the course chip strip at the top of Plan
        already lists every course (plus Add course), and course detail has
        the Edit button, so a second list at the bottom only repeated it.
        Tablet and desktop keep it — they have no chip strip. */}
    <div className="plan-courses">
    <Section id="courses" label={t('av.pl.courses')} onAdd={onAddCourse} extra={courses.length>1&&<button type="button" className="kit-sec-add" onClick={onOrderCourses}>{t('av.chrome.courseOrder')}</button>} collapsed={collapsed} onToggle={toggleSection}>
    {courses.length===0&&!allArchived&&<EmptyState text={t('pf.emptyCourses')} actionLabel={t('pf.addCourse')} onAction={onAddCourse}/>}
    <div className="home-grid">
      {courses.map(c=>{const openA=state.assignments.filter(a=>a.courseId===c.id&&!a.done);const openE=state.exams.filter(e=>e.courseId===c.id&&!e.done);const isOpen=!!expandedCourse[c.id];const dueA=openA.filter(a=>countsAsDue(daysUntil(a.dueDate),a.type,dueWindow));const nextA=openA.filter(a=>a.dueDate).sort((a,b)=>new Date(a.dueDate)-new Date(b.dueDate))[0];const nextE=openE.filter(e=>e.dueDate).sort(byDueAsc)[0];const hasUrgent=openA.some(a=>{const d=daysUntil(a.dueDate);return d!==null&&d<=2;})||openE.some(e=>{const d=daysUntil(e.dueDate);return d!==null&&d<=5;});return <div key={c.id} className="course-card" style={{borderInlineStartColor:c.color}}><div role="button" tabIndex={0} className="course-card-compact" onClick={()=>setExpandedCourse(x=>({...x,[c.id]:!x[c.id]}))} onKeyDown={e=>(e.key==="Enter"||e.key===" ")&&setExpandedCourse(x=>({...x,[c.id]:!x[c.id]}))}><div className="course-card-left"><div className="course-card-name">{c.name}</div><div className="course-card-pills">{dueA.length>0&&<span className={"course-card-pill"+(hasUrgent?" urgent":"")} title={t('av.pl.dueTitle',{due:dueA.length,open:openA.length})}>{t('av.pl.due',{count:dueA.length})}</span>}{dueA.length===0&&openA.length>0&&<span className="course-card-pill" title={t('av.pl.openTitle',{count:openA.length})}>{t('av.pl.open',{count:openA.length})}</span>}{openE.length>0&&<span className="course-card-pill" style={{background:"rgba(109,63,160,0.08)",color:"#6d3fa0",borderColor:"rgba(109,63,160,0.18)"}}>{t('av.pl.exam',{count:openE.length})}</span>}{openA.length===0&&openE.length===0&&<span className="course-card-pill" style={{color:"#2e7d52",borderColor:"rgba(46,125,82,0.2)"}}>{t('av.pl.clear')}</span>}</div></div><span className={"course-card-chevron"+(isOpen?" open":"")}>▶</span></div>{isOpen&&<div className="course-card-detail"><div className="course-card-next">{nextE&&<div style={{color:"#6d3fa0",marginBottom:5,fontFamily:"var(--font-mono)",fontSize:11}}>📝 <strong>{nextE.title}</strong> — {examUrgencyLabel(daysUntil(nextE.dueDate),t)}</div>}{nextA&&<div style={{marginBottom:5}}>{t('av.pl.next')} <strong>{nextA.title}</strong><span style={{color:urgencyColor(daysUntil(nextA.dueDate)),marginLeft:6,fontFamily:"var(--font-mono)",fontSize:11}}>{urgencyLabel(daysUntil(nextA.dueDate),t)}</span></div>}{!nextA&&!nextE&&<span style={{color:"var(--muted2)",fontFamily:"var(--font-mono)",fontSize:11}}>{t('av.pl.nothingDue')}</span>}</div><div className="course-card-actions"><button className="btn-outline btn-sm" onClick={()=>onEditCourse({id:c.id,name:c.name,color:c.color})}>{t('av.pl.edit')}</button></div></div>}</div>;})}
    </div>
    {archived>0&&<button type="button" className="arc-row" aria-haspopup="dialog" onClick={onShowArchived}>
      <span>{t('gv.archivedCount',{n:archived})}</span><Icon name="chevRight" size={18} className="kit-flip"/>
    </button>}
    </Section>
    </div>
  </div>;
}
