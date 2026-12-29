// What Next Up shows around its list (StudyDesk#569), in one lazy chunk,
// because ActionsView is startup code:
//   part="course"    no course at all: the course form, in the page
//   part="deadline"  a course, nothing due: the deadline form, in the page
//   part="after"     under the list: reminder question, tour line, next steps
//   part="tour"      the tour line alone (desktop puts it under the last bucket)
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Capacitor } from '@capacitor/core';
import { orderedCourses } from '../../lib/courseOrder.js';
import { answerFirstDay, readFirstDay, stepsWait, tourLineDue } from '../../lib/firstDay.js';
import { ensureNotificationPermission } from '../../lib/focusMode.js';
import { declineTour, readTourStatus } from '../../lib/tour.js';
import { PickerField } from '../../lib/kit/Pickers.jsx';
import { Icon } from '../../lib/kit/icons.jsx';
import FirstSteps from '../onboarding/FirstSteps.jsx';
import CourseForm from './CourseForm.jsx';
import DeadlineForm, { CourseLine } from './DeadlineForm.jsx';
import { BLANK_COURSE, BLANK_DEADLINE } from './draft.js';
import '../../i18n/firstDayStrings.js'; // fd.*
import '../../i18n/helpStrings.js'; // help.offerYes
import '../../i18n/planFormStrings.js'; // pf.nameNeeded
import './firstday.css';

function AskCourse({ onSaveCourse }) {
  const { t } = useTranslation();
  const [course, setCourse] = useState(BLANK_COURSE);
  return (
    <div className="nextup-unlock fd-ask">
      <h2 className="nextup-unlock-title">{t('sdob.courseTitle')}</h2>
      <p className="nextup-unlock-sub">{t('sdob.courseBody')}</p>
      <CourseForm value={course} onChange={setCourse} onSubmit={onSaveCourse} submitLabel={t('nextup.addCourse')} errorText={t('pf.nameNeeded')} />
    </div>
  );
}

function AskDeadline({ state, dispatch, showFlash }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(BLANK_DEADLINE);
  const [picked, setPicked] = useState(null);
  const courses = orderedCourses(state.courses).filter((c) => !c.archivedAt);
  const course = courses.find((c) => c.id === picked) || courses[0];
  const save = (action) => {
    dispatch({ ...action, courseId: course.id });
    showFlash(t(action.type === 'ADD_EXAM' ? 'av.flash.examAdded' : 'av.flash.assignmentAdded'));
  };
  return (
    <div className="nextup-unlock fd-ask">
      <h2 className="nextup-unlock-title">{t('fd.dueTitle')}</h2>
      <p className="nextup-unlock-sub">{t('fd.emptyBody')}</p>
      {courses.length === 1 ? <CourseLine course={course} /> : (
        <div className="fd-form fd-pick">
          <PickerField label={t('av.md.course')} value={course.id} onChange={setPicked}
            options={courses.map((c) => ({ value: c.id, label: c.name, mark: c.color }))} />
        </div>
      )}
      <DeadlineForm value={draft} onChange={setDraft} onSubmit={save} />
    </div>
  );
}

function TourLine({ onGo }) {
  const { t } = useTranslation();
  // Taken from Settings → Help meanwhile: that is an answer too.
  const [show, setShow] = useState(() => tourLineDue(readFirstDay()) && readTourStatus() === null);
  if (!show) return null;
  const start = async () => {
    const { startTour } = await import('../help/startTour.js');
    answerFirstDay('tour');
    setShow(false);
    startTour(onGo);
  };
  const close = () => { declineTour(); answerFirstDay('tour'); setShow(false); };
  return (
    <div className="fd-quiet">
      <span>{t('fd.newHere')}</span>
      <button type="button" className="fd-link" onClick={() => void start()}>{t('help.offerYes')}</button>
      <button type="button" className="kit-ic-btn" aria-label={t('common.close')} onClick={close}><Icon name="close" size={16} /></button>
    </div>
  );
}

function After({ state, dispatch, onGo, tour }) {
  const { t } = useTranslation();
  const [marker] = useState(readFirstDay);
  // ask | on | blocked | null. Asked on Android only: elsewhere a deadline
  // gives no reminder, so the question would promise what does not happen.
  const [remind, setRemind] = useState(() => (marker?.remind && !state.notifEnabled && Capacitor.isNativePlatform() ? 'ask' : null));
  const [busy, setBusy] = useState(false);
  const yes = async () => {
    setBusy(true);
    const ok = await ensureNotificationPermission();
    answerFirstDay('remind');
    if (ok) dispatch({ type: 'SET_NOTIF_ENABLED', on: true });
    setRemind(ok ? 'on' : 'blocked');
  };
  const no = () => { answerFirstDay('remind'); setRemind(null); };
  const line = remind === 'on' || remind === 'blocked';
  return (
    <>
      {remind === 'ask' && (
        <div className="fs-strip">
          <div className="fs-card">
            <div className="fs-card-body">
              <div className="fs-card-title">{t('fd.remindTitle')}</div>
              <div className="fs-card-sub">{t('fd.remindBody')}</div>
            </div>
            <div className="fs-card-actions">
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void yes()}>{t('fd.remindYes')}</button>
              <button type="button" className="fs-skip" disabled={busy} onClick={no}>{t('fd.remindNo')}</button>
            </div>
          </div>
        </div>
      )}
      {marker?.remind && <div role="status" className={line ? 'fd-quiet' : 'kit-sr'}>
        {line && <><Icon name={remind === 'on' ? 'check' : 'alert'} size={16} /><span>{t(remind === 'on' ? 'fd.remindOn' : 'fd.remindBlocked')}</span></>}
      </div>}
      {tour && <TourLine onGo={onGo} />}
      {!(remind === 'ask' && stepsWait(marker)) && <FirstSteps state={state} onGo={onGo} />}
    </>
  );
}

export default function FirstDay({ part, tour = true, ...props }) {
  if (part === 'tour') return <TourLine onGo={props.onGo} />;
  if (part === 'after') return <After {...props} tour={tour} />;
  return (
    <>
      {part === 'course' ? <AskCourse {...props} /> : <AskDeadline {...props} />}
      <TourLine onGo={props.onGo} />
    </>
  );
}
