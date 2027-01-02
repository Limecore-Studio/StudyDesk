// What Next Up shows around its list (StudyDesk#569), in one lazy chunk,
// because ActionsView is startup code:
//   part="course"    no course at all: the course form, in the page
//   part="deadline"  a course, nothing due: the deadline form, in the page
//   part="top"       first on the page: the welcome back (StudyDesk#598)
//   part="after"     under the list: whatever else Next Up asks
//   part="tour"      the tour line alone (desktop puts it under the last bucket)
// Only one of the last three asks at a time (lib/nextUpAsk.js).
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { orderedCourses } from '../../lib/courseOrder.js';
import { formatLocale } from '../../lib/dates.js';
import { answerFirstDay } from '../../lib/firstDay.js';
import { ensureNotificationPermission } from '../../lib/focusMode.js';
import { isGuestMode, setGuestMode } from '../../lib/guestMode.js';
import { endIosHint } from '../../lib/iosHint.js';
import { askAnswered, useNextUpAsk } from '../../lib/nextUpAsk.js';
import { declineTour } from '../../lib/tour.js';
import { endWidgetOffer } from '../../lib/widgetOffer.js';
import { EARLY_ACCESS_URL, endEarlyAccess } from '../../lib/earlyAccess.js';
import { PickerField } from '../../lib/kit/Pickers.jsx';
import { Icon } from '../../lib/kit/icons.jsx';
import FirstSteps from '../onboarding/FirstSteps.jsx';
import CourseForm from './CourseForm.jsx';
import DeadlineForm, { CourseLine } from './DeadlineForm.jsx';
import PastDeadlines from './PastDeadlines.jsx';
import { BLANK_COURSE, BLANK_DEADLINE } from './draft.js';
import '../../i18n/firstDayStrings.js'; // fd.*
import '../../i18n/helpStrings.js'; // help.offerYes
import '../../i18n/planFormStrings.js'; // pf.nameNeeded
import '../../i18n/signinStrings.js'; // si.create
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

function DeadlineFor({ state, dispatch, showFlash }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(BLANK_DEADLINE);
  const [picked, setPicked] = useState(null);
  const courses = orderedCourses(state.courses).filter((c) => !c.archivedAt);
  const course = courses.find((c) => c.id === picked) || courses[0];
  const save = (action) => {
    dispatch({ ...action, courseId: course.id });
    showFlash(t(action.type === 'ADD_EXAM' ? 'av.flash.examAdded' : 'av.flash.assignmentAdded'));
    setDraft(BLANK_DEADLINE);
  };
  return (
    <>
      {courses.length === 1 ? <CourseLine course={course} /> : (
        <div className="fd-form fd-pick">
          <PickerField label={t('av.md.course')} value={course.id} onChange={setPicked}
            options={courses.map((c) => ({ value: c.id, label: c.name, mark: c.color }))} />
        </div>
      )}
      <DeadlineForm value={draft} onChange={setDraft} onSubmit={save} />
    </>
  );
}

function AskDeadline(props) {
  const { t } = useTranslation();
  return (
    <div className="nextup-unlock fd-ask">
      <h2 className="nextup-unlock-title">{t('fd.dueTitle')}</h2>
      <p className="nextup-unlock-sub">{t('fd.emptyBody')}</p>
      <DeadlineFor {...props} />
    </div>
  );
}

/** StudyDesk#596: one line under the list until they open the form. */
function MoreDeadlines(props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const title = useRef(null);
  useEffect(() => { if (open) title.current?.focus(); }, [open]);
  const no = () => { answerFirstDay('more'); askAnswered(); };
  if (open) return (
    <div className="nextup-unlock fd-ask">
      <h2 className="nextup-unlock-title fd-more-title" ref={title} tabIndex={-1}>{t('fd.moreTitle')}</h2>
      <DeadlineFor {...props} />
      <button type="button" className="fd-link fd-more-no" onClick={no}>{t('fd.moreNo')}</button>
    </div>
  );
  return <OfferCard title={t('fd.moreTitle')} yes={t('fd.moreYes')} no={t('fd.moreNo')} onYes={() => setOpen(true)} onNo={no} />;
}

/** StudyDesk#597. Either answer is the last: it is offered once per device. */
function WidgetCard({ state }) {
  const { t } = useTranslation();
  const end = () => { endWidgetOffer(); askAnswered(); };
  const add = async () => {
    try {
      const { addNextUpWidget } = await import('../../lib/widgetBridge.js');
      await addNextUpWidget({ ...state, t, locale: formatLocale() });
    } finally { end(); }
  };
  return <OfferCard title={t('fd.widgetTitle')} body={t('fd.widgetBody')} yes={t('fd.widgetYes')} no={t('fd.remindNo')} onYes={add} onNo={end} />;
}

/** StudyDesk#591. "Tell me more" opens the website; either answer is the last. */
function EarlyCard() {
  const { t } = useTranslation();
  const end = () => { endEarlyAccess(); askAnswered(); };
  const more = () => { window.open(EARLY_ACCESS_URL, '_blank', 'noopener,noreferrer'); end(); };
  return <OfferCard title={t('fd.earlyTitle')} body={t('fd.earlyBody')} yes={t('fd.earlyMore')} no={t('fd.remindNo')} onYes={more} onNo={end} />;
}

/** StudyDesk#592. A guest is offered the account first: the added app starts
 *  with empty storage, and signing in is how the courses get there. The button
 *  leads to the sign-in screens, as the one in Settings does. */
function IosCard() {
  const { t } = useTranslation();
  const guest = isGuestMode();
  const end = () => { endIosHint(); askAnswered(); };
  const account = () => {
    setGuestMode(false);
    window.dispatchEvent(new CustomEvent('studydesk:guest-mode-changed'));
  };
  return <OfferCard title={t('fd.iosTitle')} body={t(guest ? 'fd.iosBodyGuest' : 'fd.iosBody')}
    yes={guest ? t('si.create') : null} no={t('computer.dismiss')} onYes={account} onNo={end} />;
}

function TourLine({ onGo }) {
  const { t } = useTranslation();
  const start = async () => {
    const { startTour } = await import('../help/startTour.js');
    answerFirstDay('tour');
    askAnswered();
    startTour(onGo);
  };
  const close = () => { declineTour(); answerFirstDay('tour'); askAnswered(); };
  return (
    <div className="fd-quiet">
      <span>{t('fd.newHere')}</span>
      <button type="button" className="fd-link" onClick={() => void start()}>{t('help.offerYes')}</button>
      <button type="button" className="kit-ic-btn" aria-label={t('common.close')} onClick={close}><Icon name="close" size={16} /></button>
    </div>
  );
}

function OfferCard({ title, body, yes, no, onYes, onNo }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="fs-strip">
      <div className="fs-card">
        <div className="fs-card-body">
          <div className="fs-card-title">{title}</div>
          {body && <div className="fs-card-sub">{body}</div>}
        </div>
        <div className="fs-card-actions">
          {yes && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => { setBusy(true); void onYes(); }}>{yes}</button>}
          <button type="button" className="fs-skip" disabled={busy} onClick={onNo}>{no}</button>
        </div>
      </div>
    </div>
  );
}

function After({ state, dispatch, showFlash, onGo, onExamBlocks, tour }) {
  const { t } = useTranslation();
  const ask = useNextUpAsk(state);
  const [asked, setAsked] = useState(false);
  const [said, setSaid] = useState(null); // 'on' | 'blocked': what became of the reminders
  if (ask === 'remind' && !asked) setAsked(true);
  const yes = async () => {
    const ok = await ensureNotificationPermission();
    answerFirstDay('remind');
    if (ok) dispatch({ type: 'SET_NOTIF_ENABLED', on: true });
    setSaid(ok ? 'on' : 'blocked');
    askAnswered();
  };
  const no = () => { answerFirstDay('remind'); askAnswered(); };
  return (
    <>
      {ask === 'remind' && <OfferCard title={t('fd.remindTitle')} body={t('fd.remindBody')} yes={t('fd.remindYes')} no={t('fd.remindNo')} onYes={yes} onNo={no} />}
      {asked && <div role="status" className={said ? 'fd-quiet' : 'kit-sr'}>
        {said && <><Icon name={said === 'on' ? 'check' : 'alert'} size={16} /><span>{t(said === 'on' ? 'fd.remindOn' : 'fd.remindBlocked')}</span></>}
      </div>}
      {ask === 'past' && <PastDeadlines state={state} onGo={onGo} onExamBlocks={onExamBlocks} />}
      {ask === 'ios' && <IosCard />}
      {ask === 'early' && <EarlyCard />}
      {ask === 'tour' && tour && <TourLine onGo={onGo} />}
      {ask === 'steps' && <FirstSteps state={state} onGo={onGo} onDismiss={askAnswered} />}
      {ask === 'more' && <MoreDeadlines state={state} dispatch={dispatch} showFlash={showFlash} />}
      {ask === 'widget' && <WidgetCard state={state} />}
    </>
  );
}

function Only({ what, state, onGo, onExamBlocks }) {
  if (useNextUpAsk(state) !== what) return null;
  return what === 'tour' ? <TourLine onGo={onGo} /> : <PastDeadlines back state={state} onGo={onGo} onExamBlocks={onExamBlocks} />;
}

export default function FirstDay({ part, tour = true, ...props }) {
  if (part === 'tour') return <Only {...props} what="tour" />;
  if (part === 'top') return <Only {...props} what="back" />;
  if (part === 'after') return <After {...props} tour={tour} />;
  return part === 'course' ? <AskCourse {...props} /> : <AskDeadline {...props} />;
}
