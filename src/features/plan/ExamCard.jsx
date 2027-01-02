import { useState, lazy, Suspense } from "react";
import { orderedCourses } from '../../lib/courseOrder.js';
import { useTranslation } from "react-i18next";
import { fmtDateFull } from "../../lib/dates.js";
import { dueText } from "../../lib/dueText.js";
import { RowActions } from "../../lib/kit/Menu.jsx";
import { LEVEL_NAME, examLevel } from "../../lib/examDifficulty.js";
import { ChipGroup } from "../../lib/kit/Fields.jsx";
import { Tick } from "../../lib/Tick.jsx";
import { Icon } from "../../lib/kit/icons.jsx";
import "../../i18n/askStrings.js";
import "../../i18n/planFormStrings.js";
import { daysUntil, studyStartDate, urgencyColor } from "../../lib/deadlines.js";
import { enterSubmit } from "../../lib/imeSubmit.js";
// Loaded when an edit opens, so the Plan chunks do not depend on the form kit.
const ExamForm = lazy(() => import("./PlanForms.jsx"));
import { offerUndo } from "../../lib/doneList.js";
import { holdDelete, putBack } from "../../lib/heldDelete.js";
import { haptic } from "../../lib/haptic.js";

// ── ExamCard ──────────────────────────────────────────────────────────────────
// #381: `onSelect`/`selected` make it a list row on desktop (the click selects
// it for the detail pane); `detail` is that pane: always open, no chevron.
// #154: `onPlanStudy(examId)` opens the exam planner on this exam.
// `onExamBlocks` asks about the blocks it planned (examBlocks.js).
export default function ExamCard({ exam, courses, dispatch, all, onStartFocus, onPlanStudy, onExamBlocks, onSelect, selected, detail }) {
  const { t } = useTranslation();
  const [topicInput, setTopicInput] = useState("");
  const [openState, setOpen] = useState(false);
  const open = detail || (!onSelect && openState);
  // v1.13 (#45). Same shape as AsgnItem's inline editor rather than a modal:
  // an exam card is already an expandable panel, and a modal over it would be
  // a second layer for a three-field form.
  const [editing, setEditing] = useState(false);
  // StudyDesk#381: editing opens the shared exam form, re-seeded from the
  // stored exam on every open. A blank title cannot be saved (the form says
  // so), so an exam never loses its name.
  const startEdit = () => setEditing(true);
  // #381 (B5): Edit and Delete are in the ⋯. StudyDesk#528: Delete goes at
  // once and can be undone, topics and all.
  const remove = () => {
    const restore = putBack("exams", all, exam);
    dispatch({type:"DELETE_EXAM",id:exam.id});
    holdDelete({title:t('done.deleted',{title:exam.title}),name:exam.title,ops:[["delete_exam",{id:exam.id}]],restore});
  };
  const del = () => (onExamBlocks ? onExamBlocks("deleteExam", { exam }).catch(remove) : remove());
  const offerRemoval = (change) => onExamBlocks?.("offerRemoval", { ids: [exam.id], name: exam.title, ...change }).catch(() => {});
  const saveEdit = (data) => {
    dispatch({ type: "EDIT_EXAM", id: exam.id, ...data }); setEditing(false);
    // The move comes first: a removal asked after it puts back moved blocks.
    const moved = data.courseId && data.courseId !== exam.courseId
      ? onExamBlocks?.("moveBlocks", { examId: exam.id, courseId: data.courseId }).catch(() => {}) : null;
    if (!(data.dueDate && exam.dueDate && data.dueDate < exam.dueDate)) return;
    const ask = () => offerRemoval({ name: data.title, from: data.dueDate, until: exam.dueDate });
    if (moved) moved.then(ask); else ask();
  };
  const course=courses[exam.courseId]; const days=daysUntil(exam.dueDate);
  const studyStart=studyStartDate(exam); const studyDays=daysUntil(studyStart);
  // #389: a 1–5 level lights the pill of its nearest name.
  const diff=LEVEL_NAME[examLevel(exam)]; const topics=exam.topics||[];
  const doneCnt=topics.filter(t=>t.done).length;
  const pct=topics.length>0?Math.round((doneCnt/topics.length)*100):0;
  const progressColor=pct===100?"var(--success)":pct>50?"var(--warning)":"var(--danger)";
  const addTopic=()=>{ if(!topicInput.trim()) return; dispatch({type:"ADD_EXAM_TOPIC",examId:exam.id,title:topicInput.trim()}); setTopicInput(""); };
  // v1.19 — `display:flex`: without it the gap below did nothing and the
  // fields sat flush against each other and the buttons.
  const editForm = editing && <Suspense fallback={null}><ExamForm initial={exam}
    courses={orderedCourses(courses).filter((c) => !c.archivedAt || c.id === exam.courseId)}
    onSave={saveEdit} onClose={() => setEditing(false)} /></Suspense>;
  // StudyDesk#528 (SD-6): a topic goes at once and can be put back where it was.
  const delTopic=(tp,index,e)=>{
    const row=e?.currentTarget?.closest('.topic-item');
    const after=row?.nextElementSibling?.matches('.topic-item')?row.nextElementSibling:row?.previousElementSibling?.matches('.topic-item')?row.previousElementSibling:null;
    const add=row?.parentElement?.querySelector('.topic-add-btn');
    setTimeout(()=>(after?.querySelector('.tick')||add)?.focus(),0);
    dispatch({type:"DELETE_EXAM_TOPIC",examId:exam.id,topicId:tp.id});
    holdDelete({title:t('done.deleted',{title:tp.title}),name:tp.title,restore:{type:"RESTORE_EXAM_TOPIC",examId:exam.id,topic:tp,index}});
  };
  const toggleExam=()=>{const toggle={type:"TOGGLE_EXAM",id:exam.id};dispatch(toggle);if(!exam.done){haptic.light();offerUndo(exam.title,toggle);offerRemoval();}};
  // The header's button opens the card (on a wide list it selects it); in the
  // detail pane the card is always open and the header is text.
  const Head=detail?"div":"button";
  const headProps=detail?{}:{type:"button",onClick:()=>{ if(onSelect) onSelect(); else setOpen(o=>!o); },
    "aria-expanded":onSelect?undefined:open,"aria-controls":onSelect||!open?undefined:`exam-body-${exam.id}`,"aria-current":selected||undefined};
  return <div className={"exam-card"+(exam.done?" done":"")+(selected?" is-selected":"")+(detail?" exam-card--detail":"")} style={{borderInlineStartColor:course?.color||"var(--border2)"}}>
    <div className="exam-card-header">
      <Tick checked={exam.done} label={exam.title} onChange={toggleExam}/>
      <Head className="exam-open" {...headProps}>
        <span className="exam-card-header-info">
          <span className={"exam-card-title"+(exam.done?" done":"")}>{exam.title}</span>
          <span className="exam-card-meta">
            {/* #381 (C1): date · course, as on assignment rows. The section is
                already headed Exams, so the row no longer says "Exam". */}
            {exam.dueDate&&<span style={{fontFamily:"var(--font-mono)",fontSize:11,fontWeight:500,color:exam.done?"var(--muted2)":urgencyColor(days)}}>{dueText(exam.dueDate,t)}{exam.examTime&&` ${exam.examTime}`}</span>}
            {course&&<span className="asgn-course plan-row-course"><span className="plan-row-dot" style={{background:course.color}} aria-hidden="true"/>{course.name}</span>}
          </span>
          {topics.length>0&&<span className="exam-header-progress"><span className="exam-header-progress-track"><span className="exam-header-progress-fill" style={{width:pct+"%",background:progressColor}}/></span><span className="exam-header-progress-txt">{t('av.ec.topicsCount',{done:doneCnt,total:topics.length})}{pct===100?" ✓":""}</span></span>}
        </span>
        {!detail&&!onSelect&&<span className={"course-card-chevron"+(open?" open":"")} aria-hidden="true">▶</span>}
      </Head>
      {/* StudyDesk#272: Start focus on this exam, one tap. */}
      {!exam.done&&onStartFocus&&<button className="btn btn-sm" style={{flexShrink:0}} onClick={()=>onStartFocus({subjectId:exam.courseId,label:exam.title})}>{t('pr.start')}</button>}
      <RowActions label={exam.title} onEdit={startEdit} onDelete={del}/>
    </div>
    {open&&<div className="exam-card-body" id={`exam-body-${exam.id}`}>
      {exam.notes&&<div className="exam-card-notes">{exam.notes}</div>}
      {!exam.done&&<ChipGroup label={t('av.ec.difficulty')} value={diff}
        options={["easy","medium","hard","brutal"].map(d=>({value:d,label:t(`av.difficulty.${d}`)}))}
        onChange={d=>dispatch({type:"UPDATE_EXAM_DIFFICULTY",id:exam.id,difficulty:d})}/>}
      {!exam.done&&exam.dueDate&&<div className="study-plan-bar"><span className="study-plan-label">{t('av.ec.startStudying')}</span><span className="study-plan-date">{fmtDateFull(studyStart)}</span><span style={{fontFamily:"var(--font-mono)",fontSize:11,color:studyDays<=0?"var(--danger)":studyDays<=3?"var(--warning)":"var(--muted)"}}>({studyDays<=0?t('av.ec.now'):t('av.ec.inDays',{n:studyDays})})</span></div>}
      {!exam.done&&onPlanStudy&&days>0&&<button type="button" className="kit-btn" style={{alignSelf:"flex-start"}} onClick={()=>onPlanStudy(exam.id)}>{t('pf.planStudy')}</button>}
      <div className="topics-section">
        <div className="topics-section-header">
          <span className="topics-section-label">{t('av.ec.topics')}</span>
          {topics.length>0&&<><div className="topics-big-progress-wrap"><div className="topics-big-progress-bar" style={{width:pct+"%",background:progressColor}}/></div><span className="topics-big-progress-txt">{pct}%</span></>}
        </div>
        {topics.length===0&&<div className="topics-empty">{t('av.ec.noTopics')}</div>}
        {topics.map((tp,i)=>{
          const toggle=()=>dispatch({type:"TOGGLE_EXAM_TOPIC",examId:exam.id,topicId:tp.id});
          return <div key={tp.id} className="topic-item" onClick={toggle}>
            <Tick checked={tp.done} label={tp.title} onChange={toggle}/>
            <span className={"topic-title"+(tp.done?" done":"")}>{tp.title}</span>
            <button type="button" className="topic-del" aria-label={t('ask.topicDelete',{title:tp.title})} onClick={e=>{e.stopPropagation();delTopic(tp,i,e);}}><Icon name="close" size={18}/></button>
          </div>;
        })}
        <div className="topic-add-row">
          <input type="text" placeholder={t('av.ec.addTopic')} value={topicInput} onChange={e=>setTopicInput(e.target.value)} {...enterSubmit(addTopic)}/>
          <button className="topic-add-btn" onClick={addTopic}>{t('av.ec.add')}</button>
        </div>
      </div>
    </div>}
    {editForm}
  </div>;
}
