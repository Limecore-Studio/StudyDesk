import { useState, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { fmtDateFull } from "../../lib/dates.js";
import { dueText } from "../../lib/dueText.js";
import { RowActions } from "../../lib/kit/Menu.jsx";
import { useConfirm } from "../../lib/useConfirm.js";
import { DIFFICULTY_COLORS, LEVEL_NAME, examLevel } from "../../lib/examDifficulty.js";
import { daysUntil, studyStartDate, urgencyColor } from "../../lib/deadlines.js";
import { enterSubmit } from "../../lib/imeSubmit.js";
// Loaded when an edit opens, so the Plan chunks do not depend on the form kit.
const ExamForm = lazy(() => import("./PlanForms.jsx"));
import { offerUndo } from "../../lib/doneList.js";
import { holdDelete } from "../../lib/heldDelete.js";
import { haptic } from "../../lib/haptic.js";

// ── ExamCard ──────────────────────────────────────────────────────────────────
// #381: `onSelect`/`selected` make it a list row on desktop (the click selects
// it for the detail pane); `detail` is that pane: always open, no chevron.
export default function ExamCard({ exam, courses, dispatch, onStartFocus, onSelect, selected, detail }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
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
  // #381 (B5): Edit and Delete are in the ⋯; Delete always asks first.
  const del = async () => {
    if (!(await confirm(t('pf.deleteExamBody'), { title: t('pf.deleteExamTitle'), confirmLabel: t('common.delete'), danger: true }))) return;
    dispatch({type:"DELETE_EXAM",id:exam.id});
    holdDelete({title:t('done.deleted',{title:exam.title}),ops:[["delete_exam",{id:exam.id}]],restore:{type:"RESTORE_DELETED",list:"exams",row:exam}});
  };
  const saveEdit = (data) => { dispatch({ type: "EDIT_EXAM", id: exam.id, ...data }); setEditing(false); };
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
    courses={Object.values(courses).filter((c) => c && !c.deletedAt && (!c.archivedAt || c.id === exam.courseId))}
    onSave={saveEdit} onClose={() => setEditing(false)} /></Suspense>;
  return <div className={"exam-card"+(exam.done?" done":"")+(selected?" is-selected":"")+(detail?" exam-card--detail":"")} style={{borderInlineStartColor:course?.color||"var(--border2)"}}>
    <div className="exam-card-header" onClick={()=>{ if(detail) return; if(onSelect) onSelect(); else setOpen(o=>!o); }} aria-current={selected||undefined}>
      <div className={"asgn-check"+(exam.done?" checked":"")} style={{marginTop:5,flexShrink:0}} onClick={e=>{e.stopPropagation();const toggle={type:"TOGGLE_EXAM",id:exam.id};dispatch(toggle);if(!exam.done){haptic.light();offerUndo(exam.title,toggle);}}}/>
      <div className="exam-card-header-info">
        <div className={"exam-card-title"+(exam.done?" done":"")}>{exam.title}</div>
        <div className="exam-card-meta">
          {/* #381 (C1): date · course, as on assignment rows. The section is
              already headed Exams, so the row no longer says "Exam". */}
          {exam.dueDate&&<span style={{fontFamily:"var(--font-mono)",fontSize:11,fontWeight:500,color:exam.done?"var(--muted2)":urgencyColor(days)}}>{dueText(exam.dueDate,t)}{exam.examTime&&` ${exam.examTime}`}</span>}
          {course&&<span className="asgn-course plan-row-course"><span className="plan-row-dot" style={{background:course.color}} aria-hidden="true"/>{course.name}</span>}
        </div>
        {topics.length>0&&<div className="exam-header-progress"><div className="exam-header-progress-track"><div className="exam-header-progress-fill" style={{width:pct+"%",background:progressColor}}/></div><span className="exam-header-progress-txt">{t('av.ec.topicsCount',{done:doneCnt,total:topics.length})}{pct===100?" ✓":""}</span></div>}
      </div>
      {/* StudyDesk#272: Start focus on this exam, one tap. The expand caret is
          the course cards' chevron, decorative and mirrored in RTL. */}
      {!exam.done&&onStartFocus&&<button className="btn btn-sm" style={{flexShrink:0}} onClick={e=>{e.stopPropagation();onStartFocus({subjectId:exam.courseId,label:exam.title});}}>{t('pr.start')}</button>}
      {!detail&&!onSelect&&<span className={"course-card-chevron"+(open?" open":"")} aria-hidden="true">▶</span>}
      <span onClick={e=>e.stopPropagation()} style={{display:"contents"}}><RowActions label={exam.title} onEdit={startEdit} onDelete={del}/></span>
    </div>
    {open&&<div className="exam-card-body">
      {exam.notes&&<div className="exam-card-notes">{exam.notes}</div>}
      {!exam.done&&<div className="study-plan-bar">
        <span className="study-plan-label">{t('av.ec.difficulty')}</span>
        {["easy","medium","hard","brutal"].map(d=><span key={d} className="difficulty-pill" style={{background:diff===d?DIFFICULTY_COLORS[d]+"18":"transparent",color:diff===d?DIFFICULTY_COLORS[d]:"var(--muted2)",borderColor:diff===d?DIFFICULTY_COLORS[d]:"var(--border2)"}} onClick={()=>dispatch({type:"UPDATE_EXAM_DIFFICULTY",id:exam.id,difficulty:d})}>{t(`av.difficulty.${d}`)}</span>)}
      </div>}
      {!exam.done&&exam.dueDate&&<div className="study-plan-bar"><span className="study-plan-label">{t('av.ec.startStudying')}</span><span className="study-plan-date">{fmtDateFull(studyStart)}</span><span style={{fontFamily:"var(--font-mono)",fontSize:11,color:studyDays<=0?"var(--danger)":studyDays<=3?"var(--warning)":"var(--muted)"}}>({studyDays<=0?t('av.ec.now'):t('av.ec.inDays',{n:studyDays})})</span></div>}
      <div className="topics-section">
        <div className="topics-section-header">
          <span className="topics-section-label">{t('av.ec.topics')}</span>
          {topics.length>0&&<><div className="topics-big-progress-wrap"><div className="topics-big-progress-bar" style={{width:pct+"%",background:progressColor}}/></div><span className="topics-big-progress-txt">{pct}%</span></>}
        </div>
        {topics.length===0&&<div className="topics-empty">{t('av.ec.noTopics')}</div>}
        {topics.map(tp=><div key={tp.id} className="topic-item" onClick={()=>dispatch({type:"TOGGLE_EXAM_TOPIC",examId:exam.id,topicId:tp.id})}>
          <div className={"topic-check"+(tp.done?" checked":"")}/>
          <span className={"topic-title"+(tp.done?" done":"")}>{tp.title}</span>
          <button className="topic-del" onClick={e=>{e.stopPropagation();dispatch({type:"DELETE_EXAM_TOPIC",examId:exam.id,topicId:tp.id});}}>×</button>
        </div>)}
        <div className="topic-add-row">
          <input type="text" placeholder={t('av.ec.addTopic')} value={topicInput} onChange={e=>setTopicInput(e.target.value)} {...enterSubmit(addTopic)}/>
          <button className="topic-add-btn" onClick={addTopic}>{t('av.ec.add')}</button>
        </div>
      </div>
    </div>}
    {editForm}
  </div>;
}
