import { useState, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { Paperclip } from "lucide-react";
import { daysUntil, urgencyColor } from "../../lib/deadlines.js";
import { dueText } from "../../lib/dueText.js";
import { RowActions } from "../../lib/kit/Menu.jsx";
import { rowKeyHandler } from "../../lib/kit/hooks.js";
import { useConfirm } from "../../lib/useConfirm.js";
import AttachmentList from "./Attachments.jsx";
import { useAttachmentDrop } from "./useAttachmentDrop.js";
// Loaded when an edit opens, so the Plan chunks do not depend on the form kit.
const AssignmentForm = lazy(() => import("./PlanForms.jsx").then((m) => ({ default: m.AssignmentForm })));
import { offerUndo } from "../../lib/doneList.js";
import { holdDelete, commitHeldDelete, putBack } from "../../lib/heldDelete.js";
import * as outbox from "../../lib/outbox.js";
import { iso } from "../../lib/bidi.js";
import { assignmentAttachmentOps } from "../../lib/childDeletes.js";
import { rememberDeleted, forgetDeleted } from "../../lib/feedRevive.js";
import { serverNow } from "../../lib/serverClock.js";
import { haptic } from "../../lib/haptic.js";
import { Tick } from "../../lib/Tick.jsx";

// #381: `onSelect`/`selected` make it a list row on desktop (the click selects
// it for the detail pane); `detail` is that pane: attachments open, notes whole.
export default function AsgnItem({ asgn, courses, dispatch, attachments = [], all, session, showFlash, onSelect, selected, detail }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const course=courses[asgn.courseId]; const days=daysUntil(asgn.dueDate);
  const [editing,setEditing]=useState(false);
  // v1.10 — the row itself is the drop target, which is what "drag-drop file
  // attachment on assignments" actually means: drag the essay onto the essay.
  const [showAtState,setShowAt]=useState(false);
  const showAt=detail||showAtState;
  const drop=useAttachmentDrop({assignmentId:asgn.id,dispatch,session,showFlash});
  const mine=attachments.filter(a=>a.assignmentId===asgn.id&&!a.deletedAt);
  // StudyDesk#381: editing opens the shared assignment form (title, due date
  // and time, notes: what EDIT_ASSIGNMENT has always changed). Clearing the
  // date clears the time with it; the form does that.
  const save=({title,dueDate,dueTime,notes})=>{ dispatch({type:"EDIT_ASSIGNMENT",id:asgn.id,title:title||asgn.title,dueDate,dueTime,notes}); setEditing(false); };
  // #381 (B5): no pencil and × on the row. Tapping the row edits; Delete is
  // in the ⋯. StudyDesk#528: with no files it goes at once and can be undone;
  // with files it asks first, because those cannot come back.
  const del=async()=>{
    if(mine.length&&!(await confirm(t('pf.deleteAsgnFiles',{count:mine.length}),{title:t('pf.deleteAsgnTitle',{name:iso(asgn.title)}),confirmLabel:t('common.delete'),danger:true}))) return;
    const restore=putBack("assignments",all,asgn);
    dispatch({type:"DELETE_ASSIGNMENT",id:asgn.id});
    // StudyDesk#510: a feed must not bring back what was deleted by hand.
    const at=serverNow();
    const imported=asgn.type==="imported";
    if(imported) rememberDeleted([asgn.id],"user",at);
    const ops=[["delete_assignment",{id:asgn.id,at}],...assignmentAttachmentOps(mine,[asgn.id])];
    if(mine.length){
      commitHeldDelete();
      if(session) for(const [kind,payload] of ops) outbox.enqueue(kind,payload);
      return;
    }
    holdDelete({title:t('done.deleted',{title:asgn.title}),name:asgn.title,ops,restore,onUndo:imported?()=>forgetDeleted([asgn.id]):undefined});
  };
  const edit=()=>setEditing(true);
  const editForm=editing&&<Suspense fallback={null}><AssignmentForm initial={asgn} courses={[]} onSave={save} onClose={()=>setEditing(false)}/></Suspense>;
  return <div
    className={"asgn-item"+(asgn.done?" done":"")+(drop.isOver?" drop-over":"")+(showAt?" has-panel":"")+(selected?" is-selected":"")+(detail?" asgn-item--detail":"")}
    {...drop.dropProps}
    onDrop={(e)=>{ drop.dropProps.onDrop(e); setShowAt(true); }}
  >
    <Tick checked={asgn.done} label={asgn.title} onChange={()=>{ const toggle={type:"TOGGLE_ASSIGNMENT",id:asgn.id}; dispatch(toggle); if(!asgn.done){ haptic.light(); offerUndo(asgn.title,toggle); } }}/>
    <div className="asgn-body" role="button" tabIndex={0} aria-current={selected||undefined} onClick={onSelect||edit} onKeyDown={rowKeyHandler({onEdit:onSelect||edit,onDelete:del})}>
      <div className={"asgn-title"+(asgn.done?" done":"")}>{asgn.title}</div>
      <div className="asgn-meta">
        {/* #381 (C1): due · course · type, the due date read as people say it. */}
        {asgn.dueDate&&<span className="asgn-due" style={{color:asgn.done?"var(--muted2)":urgencyColor(days)}}>{dueText(asgn.dueDate,t)}{asgn.dueTime&&` ${asgn.dueTime}`}</span>}
        {course&&<span className="asgn-course plan-row-course"><span className="plan-row-dot" style={{background:course.color}} aria-hidden="true"/>{course.name}</span>}
        {asgn.type&&<span className="asgn-type">{t(`av.assignType.${asgn.type}`,{defaultValue:asgn.type})}</span>}
      </div>
      {asgn.notes&&<div className="asgn-notes">{asgn.notes}</div>}
    </div>
    {!detail&&<button
      className={"asgn-clip"+(mine.length?" has":"")}
      onClick={()=>setShowAt(v=>!v)}
      aria-expanded={showAt}
      title={mine.length?t('at.countTitle',{n:mine.length}):t('at.title')}
    >
      <Paperclip size={13} strokeWidth={1.75}/>
      {mine.length>0&&<span className="asgn-clip-n">{mine.length}</span>}
    </button>}
    <RowActions label={asgn.title} onEdit={edit} onDelete={del}/>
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
