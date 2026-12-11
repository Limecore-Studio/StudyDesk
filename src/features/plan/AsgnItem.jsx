import { useState, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { Paperclip } from "lucide-react";
import { fmtDate } from "../../lib/dates.js";
import { daysUntil, urgencyColor, urgencyLabel } from "../../lib/deadlines.js";
import AttachmentList from "./Attachments.jsx";
import { useAttachmentDrop } from "./useAttachmentDrop.js";
// Loaded when an edit opens, so the Plan chunks do not depend on the form kit.
const AssignmentForm = lazy(() => import("./PlanForms.jsx").then((m) => ({ default: m.AssignmentForm })));
import { offerUndo } from "../../lib/doneList.js";
import { holdDelete } from "../../lib/heldDelete.js";
import { assignmentAttachmentOps } from "../../lib/childDeletes.js";
import { haptic } from "../../lib/haptic.js";

export default function AsgnItem({ asgn, courses, dispatch, attachments = [], session, showFlash }) {
  const { t } = useTranslation();
  const course=courses[asgn.courseId]; const days=daysUntil(asgn.dueDate);
  const [editing,setEditing]=useState(false);
  // v1.10 — the row itself is the drop target, which is what "drag-drop file
  // attachment on assignments" actually means: drag the essay onto the essay.
  const [showAt,setShowAt]=useState(false);
  const drop=useAttachmentDrop({assignmentId:asgn.id,dispatch,session,showFlash});
  const mine=attachments.filter(a=>a.assignmentId===asgn.id&&!a.deletedAt);
  // StudyDesk#381: editing opens the shared assignment form (title, due date
  // and time, notes: what EDIT_ASSIGNMENT has always changed). Clearing the
  // date clears the time with it; the form does that.
  const save=({title,dueDate,dueTime,notes})=>{ dispatch({type:"EDIT_ASSIGNMENT",id:asgn.id,title:title||asgn.title,dueDate,dueTime,notes}); setEditing(false); };
  const editForm=editing&&<Suspense fallback={null}><AssignmentForm initial={asgn} courses={[]} onSave={save} onClose={()=>setEditing(false)}/></Suspense>;
  return <div
    className={"asgn-item"+(asgn.done?" done":"")+(drop.isOver?" drop-over":"")+(showAt?" has-panel":"")}
    {...drop.dropProps}
    onDrop={(e)=>{ drop.dropProps.onDrop(e); setShowAt(true); }}
  >
    <div className={"asgn-check"+(asgn.done?" checked":"")} onClick={()=>{ const toggle={type:"TOGGLE_ASSIGNMENT",id:asgn.id}; dispatch(toggle); if(!asgn.done){ haptic.light(); offerUndo(asgn.title,toggle); } }}/>
    <div className="asgn-body">
      <div className={"asgn-title"+(asgn.done?" done":"")}>{asgn.title}</div>
      <div className="asgn-meta">
        {course&&<span className="asgn-course" style={{background:course.color+"18",color:course.color}}>{course.name}</span>}
        {asgn.type&&<span className="asgn-type">{t(`av.assignType.${asgn.type}`,{defaultValue:asgn.type})}</span>}
        {asgn.dueDate&&<span className="asgn-due" style={{color:asgn.done?"var(--muted2)":urgencyColor(days)}}>{fmtDate(asgn.dueDate,t)}{asgn.dueTime&&` ${asgn.dueTime}`} · {urgencyLabel(days,t)}</span>}
      </div>
      {asgn.notes&&<div className="asgn-notes">{asgn.notes}</div>}
    </div>
    <button
      className={"asgn-clip"+(mine.length?" has":"")}
      onClick={()=>setShowAt(v=>!v)}
      aria-expanded={showAt}
      title={mine.length?t('at.countTitle',{n:mine.length}):t('at.title')}
    >
      <Paperclip size={13} strokeWidth={1.75}/>
      {mine.length>0&&<span className="asgn-clip-n">{mine.length}</span>}
    </button>
    <button className="btn-danger-text" style={{fontSize:13,color:"var(--muted2)"}} onClick={()=>setEditing(true)} title={t('av.pl.edit')} aria-label={t('av.pl.edit')}>✎</button>
    <button className="btn-danger-text" onClick={()=>{dispatch({type:"DELETE_ASSIGNMENT",id:asgn.id});holdDelete({title:t('done.deleted',{title:asgn.title}),ops:[["delete_assignment",{id:asgn.id}],...assignmentAttachmentOps(mine,[asgn.id])],restore:{type:"RESTORE_DELETED",list:"assignments",row:asgn}});}} aria-label={t('common.delete')} title={t('common.delete')}>×</button>
    {showAt&&<AttachmentList
      attachments={mine}
      dispatch={dispatch}
      session={session}
      showFlash={showFlash}
      uploadFiles={drop.uploadFiles}
      busy={drop.busy}
    />}
    {editForm}
  </div>;
}
