import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { setLanguage, SUPPORTED_LANGS, LANGUAGE_NAMES } from "../../i18n/index.js";
import { useScrollSelectedIntoView } from "../../lib/useScrollSelectedIntoView.js";
import { daysUntil, examStudyPlan } from "../../lib/deadlines.js";
import { fieldDate, fmtDate, fmtTime, formatLocale } from "../../lib/dates.js";
import { useShellTier } from "../../lib/useShell.js";
import { openPlansBetween } from "../../lib/planRun.js";
import { doneItems, isExpiredDoneAction, offerUndo } from "../../lib/doneList.js";
import { holdDelete, putBack } from "../../lib/heldDelete.js";
import { haptic } from "../../lib/haptic.js";
import { Tick } from '../../lib/Tick.jsx';

const BUCKETS = ["today", "this_week", "later"];
const BUCKET_COLORS = {
  today:     { bg: "#c0392b", text: "#fff" },
  this_week: { bg: "#d4860a", text: "#fff" },
  later:     { bg: "#2e7d52", text: "#fff" },
};

// ── ActionsView — Next Up ─────────────────────────────────────────────────────
// v1.20 (StudyDesk#156) — progress counters, loaded when the panel renders.
// The progress counters, and the rest of today when nothing is due (E2b).
const NextUpExtras = lazy(() => import('./NextUpExtras.jsx'));
const QuickAdd = lazy(() => import('./QuickAdd.jsx'));
// StudyDesk#569: the course and deadline forms for an empty page, and the
// reminder question, tour line and next steps under a full one.
const FirstDay = lazy(() => import('../firstday/FirstDay.jsx'));
// StudyDesk#605 — said when every course is archived.
const ArchivedNotice = lazy(() => import('../plan/ArchivedNotice.jsx'));
// v1.22 (limecore#126): the done sheet opens on a tap, never on first paint.
const DoneList = lazy(() => import('./DoneList.jsx'));

export default function ActionsView({ state, dispatch, showFlash, onAddCourse, onSaveCourse, onFirstStep, onStartPlan, onStartFocus, onExamBlocks, onShowArchived }) {
  const { t, i18n } = useTranslation();
  const currentLang = (i18n.language || "en").split("-")[0];
  const langRef = useScrollSelectedIntoView();
  const desktop = useShellTier() === "desktop";
  // v1.19 (#87) — the Done list sheet.
  const [showDone, setShowDone] = useState(false);
  const doneCount = doneItems(state).length;
  const doneLink = doneCount>0&&<button type="button" className="done-open" onClick={()=>setShowDone(true)}>{t('done.open',{count:doneCount})}</button>;
  const doneSheet = showDone&&<Suspense fallback={null}><DoneList state={state} dispatch={dispatch} showFlash={showFlash} onClose={()=>setShowDone(false)}/></Suspense>;
  const courses = Object.values(state.courses).filter(c => !c.deletedAt);
  // v1.5 (5D) — active = non-archived.
  const activeCourses = courses.filter(c => !c.archivedAt);
  // StudyDesk#598: one deadline ahead is what fills this page. Open ones that
  // have passed are not listed, so they don't stand in for it.
  const due = [...state.assignments, ...state.exams].filter(x=>x.dueDate&&!x.done);
  const ahead = due.some(x=>daysUntil(x.dueDate)>=0);
  const suggestedActions = (() => {
    const actions = [];
    // Only surface assignments that are incomplete and not overdue by more than 1 day
    state.assignments.filter(a=>!a.done&&a.dueDate&&daysUntil(a.dueDate)>-1).sort((a,b)=>new Date(a.dueDate)-new Date(b.dueDate)).slice(0,3).forEach(a=>{
      const d=daysUntil(a.dueDate); const c=state.courses[a.courseId];
      const bucket=d<=0?"today":d<=3?"today":d<=7?"this_week":"later";
      actions.push({id:"sugg-a-"+a.id,text:(c?c.name+": ":"")+a.title,due:t('nextup.dueOn',{d:fieldDate(a.dueDate,formatLocale())}),bucket,sourceId:a.id,sourceType:"assignment",suggested:true,courseId:a.courseId||null,done:false});
    });
    // Only surface exams that are incomplete and not past their date
    // v1.19 (#154) — ordered by when to START studying, and saying so: with
    // exams close together, the exam day alone did not say which one to open.
    examStudyPlan(state.exams).forEach(({exam:e,start,startIn,dueIn,bucket})=>{
      const c=state.courses[e.courseId];
      const incompTopics=(e.topics||[]).filter(t=>!t.done);
      const exLabel=(c?c.name+": ":"")+e.title;
      const when=dueIn===0?t('av.ec.examToday'):dueIn===1?t('av.ec.examTomorrow'):t('av.ec.examInDays',{n:dueIn});
      const difficulty=t(`av.difficulty.${e.difficulty||"medium"}`);
      const text=startIn>0
        ? t('av.ec.startStudyingOn',{label:exLabel,date:fmtDate(start),difficulty})
        : incompTopics.length>0
          ? t('av.ec.studyFor',{label:exLabel})+" — "+incompTopics[0].title+(incompTopics.length>1?t('av.ec.topicMore',{n:incompTopics.length-1}):"")+" · "+when
          : t('av.ec.startStudyingNow',{label:exLabel,difficulty,when});
      actions.push({id:"sugg-e-"+e.id,text,due:t('nextup.examOn',{d:fieldDate(e.dueDate,formatLocale())}),bucket,sourceId:e.id,sourceType:"exam",suggested:true,courseId:e.courseId||null,done:false});
    });
    return actions;
  })();
  // Auto-purge manual actions: done items cleared at 3am the following day
  const now = Date.now();
  // Item is visible if: not done, OR done but next 3am hasn't passed since it was completed
  const visibleManual = state.actions.filter(a => {
    if (!a.done) return true;
    if (!a.doneAt) return false;
    // Compute 3am of the day after doneAt
    const purgeAt = (() => {
      const d = new Date(a.doneAt); d.setHours(3, 0, 0, 0); d.setDate(d.getDate() + 1);
      return d.getTime();
    })();
    return now < purgeAt;
  });
  // Purge old done actions from state on mount. v1.19 (#87): they used to go
  // the morning after being ticked, which is what made a misclicked task
  // unrecoverable. They now stay in the Done list for DONE_ACTION_KEEP_DAYS;
  // Next Up still stops SHOWING them after 3am, as above.
  useEffect(() => {
    const stale = state.actions.filter(a => isExpiredDoneAction(a, now));
    stale.forEach(a => dispatch({type:"DELETE_ACTION", id:a.id}));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // StudyDesk#528: the × can be taken back.
  const remove = (a) => {
    const restore = putBack("actions", state.actions, state.actions.find((x) => x.id === a.id) || a);
    dispatch({type:"DELETE_ACTION", id:a.id});
    holdDelete({ title: t('done.deleted', { title: a.text }), name: a.text, ops: [["delete_action", { id: a.id }]], restore });
  };
  const todayPlans = (() => {
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    const end = new Date(start); end.setDate(end.getDate() + 1);
    return openPlansBetween(state.plannedSessions, start.getTime(), end.getTime());
  })();
  const allActions = [...visibleManual, ...suggestedActions.filter(s=>!visibleManual.some(a=>a.sourceId===s.sourceId&&a.suggested))];
  const addAction = ({text,bucket,courseId}) => { dispatch({type:"ADD_ACTION",text,bucket,courseId}); showFlash(t('av.act.addedToNextUp')); };
  const firstDay = (part, tour) => <Suspense fallback={null}><FirstDay part={part} tour={tour} state={state} dispatch={dispatch} showFlash={showFlash} onGo={onFirstStep} onSaveCourse={onSaveCourse} onExamBlocks={onExamBlocks}/></Suspense>;
  // StudyDesk#569: what is missing is asked for right here, not in another tab.
  if(courses.length === 0) return <div>{firstDay("course")}{firstDay("after")}</div>;
  // StudyDesk#605: every course archived is said, with the way back. Work that
  // is still due stays listed under it, and no form asks for a course it
  // has nowhere to put.
  const allArchived = activeCourses.length === 0;
  const archivedNotice = allArchived && <Suspense fallback={null}><ArchivedNotice onShow={onShowArchived}>
    <button type="button" className="kit-btn" onClick={()=>onAddCourse?.()}>{t('nextup.addCourse')}</button>
  </ArchivedNotice></Suspense>;
  // v1.5 (5D) — empty period: every course is archived, nothing to plan around.
  if(allArchived && !allActions.length && !todayPlans.length) return <div>
    {archivedNotice}
    {doneLink}
    {doneSheet}
    <div style={{marginTop:18}}>
      <div style={{fontFamily:"var(--font-mono)",fontSize:10,letterSpacing:"0.18em",color:"var(--muted2)",textTransform:"uppercase",marginBottom:8}}>{t('settings.language')}</div>
      <div ref={langRef} style={{display:"flex",gap:6,flexWrap:"wrap",maxHeight:184,overflowY:"auto",overscrollBehavior:"contain"}}>
        {SUPPORTED_LANGS.map((code)=>(
          <button
            key={code}
            className={currentLang===code?"btn btn-sm":"btn-outline btn-sm"}
            onClick={()=>setLanguage(code)}
            aria-pressed={currentLang===code}
          >{LANGUAGE_NAMES[code]}</button>
        ))}
      </div>
    </div>
  </div>;

  if(!allArchived && !due.length && !allActions.length && !todayPlans.length) return <div>
    {firstDay("deadline")}
    {firstDay("after")}
    {/* Ticking off the last deadline lands here, so the way back to what
        was just ticked has to be here too (#87). */}
    {doneLink}
    <Suspense fallback={null}><NextUpExtras state={state} today/></Suspense>
    {doneSheet}
  </div>;
  // On a wide screen the tour line sits in the last bucket's column.
  const tourIn = desktop && BUCKETS.filter(b=>allActions.some(a=>a.bucket===b)).at(-1);
  // Three buckets side by side on a wide screen rather than stacked: Today /
  // This week / Later are a natural three-column read, and stacking them is
  // what made this screen a long thin ribbon in a 1600px window.
  return <div className="sd-page-actions sd-bucket-tile">
    {archivedNotice}
    {firstDay("top")}
    {!ahead&&!allArchived&&firstDay("deadline")}
    {/* v1.19 (#185) — today's scheduled blocks that are still owed, each
        startable in the timer. A block run that way saves as the block's one
        session, so nothing here can make a duplicate. */}
    {todayPlans.length>0&&<div className="bucket-section">
      <div className="bucket-header"><div className="bucket-dot" style={{background:BUCKET_COLORS.today.bg}}/>{t('pr.todayBlocks')}</div>
      {todayPlans.map(p=>{
        const c=p.subjectId?state.courses[p.subjectId]:null;
        return <div key={p.id} className="action-item" style={{alignItems:"center"}}>
          <span aria-hidden="true" style={{width:8,height:8,borderRadius:"50%",flexShrink:0,background:c?.color||"var(--border2)"}}/>
          <div className="action-text">
            <span style={{fontFamily:"var(--font-mono)",fontSize:12,color:"var(--muted)",marginInlineEnd:8}}>{fmtTime(p.startsAt)}</span>
            {p.title||c?.name||t('notif.planFallback')}
            <span style={{fontFamily:"var(--font-mono)",fontSize:11,color:"var(--muted2)",marginInlineStart:8}}>{t('pr.minutes',{n:p.durationMinutes})}</span>
          </div>
          <button className="btn btn-sm" onClick={()=>onStartPlan?.(p.id)}>{t('pr.start')}</button>
        </div>;
      })}
    </div>}
    {BUCKETS.map(bucket=>{
      const items=allActions.filter(a=>a.bucket===bucket);
      if(items.length===0) return null;
      const col=BUCKET_COLORS[bucket];
      return <div key={bucket} className="bucket-section">
        <div className="bucket-header"><div className="bucket-dot" style={{background:col.bg}}/>{t(`av.bucket.${bucket}`)}</div>
        {items.map(a=><div key={a.id} className={"action-item"+(a.done?" done":"")+(a.suggested?" suggested":"")}>
          <Tick checked={a.done} label={a.text} onChange={()=>{
            const toggle = a.suggested
              ? (a.sourceType==="assignment" ? {type:"TOGGLE_ASSIGNMENT",id:a.sourceId} : a.sourceType==="exam" ? {type:"TOGGLE_EXAM",id:a.sourceId} : null)
              : {type:"TOGGLE_ACTION",id:a.id};
            if(!toggle) return;
            dispatch(toggle);
            // v1.19 (#87) — a tick can be taken back for a few seconds.
            // limecore#130: light feedback on checking it off.
            if(!a.done){ haptic.light(); offerUndo(a.text, toggle); }
            // StudyDesk#154: the exam's planned blocks are not needed any more.
            if(toggle.type==="TOGGLE_EXAM") onExamBlocks?.("offerRemoval",{ids:[toggle.id],name:state.exams.find(e=>e.id===toggle.id)?.title}).catch(()=>{});
          }}/>
          <div className={"action-text"+(a.done?" done":"")}>{a.text}{a.due&&<span className="action-due">{a.due}</span>}</div>
          {!a.suggested&&<button className="btn-danger-text" aria-label={t('common.delete')} onClick={()=>remove(a)}>×</button>}
          {/* StudyDesk#272: the planned-block Start, where the app already knows the moment. */}
          {a.suggested&&!a.done&&a.courseId&&onStartFocus&&<button className="btn btn-sm" style={{flexShrink:0}} onClick={()=>onStartFocus({subjectId:a.courseId,label:a.text})}>{t('pr.start')}</button>}
          {a.suggested&&<span style={{fontFamily:"var(--font-mono)",fontSize:9,color:"#1a5c9e",letterSpacing:"0.06em",flexShrink:0}}>{t('av.act.auto')}</span>}
        </div>)}
        {tourIn===bucket&&firstDay("tour")}
      </div>;
    })}
    {doneLink}
    {doneSheet}
    {/* Under the list since StudyDesk#569: the work comes first. */}
    {firstDay("after", !tourIn)}
    <Suspense fallback={null}><NextUpExtras state={state} today={!ahead&&!todayPlans.length}/></Suspense>
    <div className="divider"/>
    <div className="section-label">{t('av.act.addManually')}</div>
    <Suspense fallback={null}><QuickAdd courses={courses} onAdd={addAction}/></Suspense>
  </div>;
}
