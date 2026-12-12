// The three course/assignment/exam modals — SD-6.
//
// Extracted verbatim from App.jsx, which held 12 components and ~380 lines of
// CSS in one 2,216-line file. The audit's complaint was concrete rather than
// aesthetic: the v1.8 assignment-type change and the RTL sweep both had to be
// made as careful edits to that single file because unrelated features were
// interleaved, and any merge touching two of them conflicted.
//
// These three are leaves — they take props and call back, hold no shared state,
// and reach nothing in App's closure — which is why they move without any
// rewiring. Their markup is unchanged. v1.19 (#158): the exam modal moved to
// AddExamModal.jsx so App can load it on demand. v1.24 polish (#381): the
// assignment and exam forms moved to PlanForms.jsx, on the shared kit.

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import CoursePicker from '../../lib/CoursePicker.jsx';
import { enterSubmit } from '../../lib/imeSubmit.js';
import { haptic } from '../../lib/haptic.js';

export function EditCourseModal({ course, courses, onSave, onDelete, onClose }) {
  const { t } = useTranslation();
  const [name,setName]=useState(course.name);
  const [color,setColor]=useState(course.color);
  const [credits,setCredits]=useState(course.credits!=null?String(course.credits):"1");
  const [semester,setSemester]=useState(course.semester||"");
  const [schoolYear,setSchoolYear]=useState(course.schoolYear||"");
  const [confirmDelete,setConfirmDelete]=useState(false);
  // v1.5 — autocomplete options from previously-used period / school-year
  // values so free-text input stays consistent before the history view (5C).
  const allCourses = Object.values(courses||{});
  const periodOptions = [...new Set(allCourses.map(c=>c.semester).filter(Boolean))].sort();
  const yearOptions = [...new Set(allCourses.map(c=>c.schoolYear).filter(Boolean))].sort();
  const doSave = () => {
    if(!name.trim()) return;
    const cr = parseFloat(credits);
    onSave(name.trim(), color, isNaN(cr)||cr<0?1:cr, semester.trim()||null, schoolYear.trim()||null);
  };
  return <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={t('course.edit')} onClick={onClose}><div className="modal" onClick={e=>e.stopPropagation()}>
    <div className="modal-title">{t('course.edit')}</div>
    <div className="input-group"><div className="input-label">{t('course.name')}</div><input type="text" value={name} onChange={e=>setName(e.target.value)} {...enterSubmit(doSave)} autoFocus/></div>
    <div className="modal-grid">
      <div className="input-group"><div className="input-label">{t('course.credits')}</div><input type="number" step="0.5" min="0" value={credits} onChange={e=>setCredits(e.target.value)}/></div>
      <div className="input-group"><div className="input-label">{t('course.period')}</div><input type="text" list="period-options" placeholder={t('course.periodPlaceholder')} value={semester} onChange={e=>setSemester(e.target.value)}/>
        <datalist id="period-options">{periodOptions.map(p=><option key={p} value={p}/>)}</datalist></div>
    </div>
    <div className="input-group"><div className="input-label">{t('course.schoolYear')}</div><input type="text" list="schoolyear-options" placeholder={t('course.yearPlaceholder')} value={schoolYear} onChange={e=>setSchoolYear(e.target.value)}/>
      <datalist id="schoolyear-options">{yearOptions.map(y=><option key={y} value={y}/>)}</datalist></div>
    <div className="input-group"><div className="input-label">{t('course.color')}</div>
      <CoursePicker value={color} onChange={setColor}/>
    </div>
    {/* v1.10 — the confirmation replaces the footer rather than joining it.
        Previously the question and both answers were pushed into the same flex
        row as Save and Cancel, which is why the text "doesnt quite fit in":
        five items competing for one modal width, with the question the only
        one that could shrink. Asking someone to confirm a destructive action
        while still offering Save is also a muddle — one question at a time. */}
    {confirmDelete
      ?<div className="confirm-delete">
        <div className="confirm-delete-q">{t('course.deleteConfirm')}</div>
        {/* Equal width, distinguished by colour rather than size. Weighting the
            destructive button larger is a defensible pattern, but here it was
            an accident of two different classes — .btn-red is 11px/8x16 and
            .btn-outline 10px/7x14 — compounded by "Yes, delete" being five
            times the length of "No". */}
        <div className="confirm-delete-actions">
          {/* limecore#130: warning feedback on confirming a destructive action. */}
          <button className="btn-red" onClick={()=>{ haptic.warning(); onDelete(); }}>{t('course.yesDelete')}</button>
          <button className="btn-outline" onClick={()=>setConfirmDelete(false)}>{t('course.no')}</button>
        </div>
      </div>
      :<div style={{display:"flex",gap:8,marginTop:8,alignItems:"center"}}>
        <button className="btn" onClick={doSave}>{t('common.save')}</button>
        <button className="btn-outline" onClick={onClose}>{t('common.cancel')}</button>
        <span style={{flex:1}}/>
        <button className="btn-outline" style={{color:"#c0392b",borderColor:"#c0392b"}} onClick={()=>setConfirmDelete(true)}>{t('course.delete')}</button>
      </div>}
  </div></div>;
}

// ── PlanView — unified planning surface (assignments + exams + courses) ────────
