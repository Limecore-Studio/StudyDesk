import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Globe } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { setLanguage, SUPPORTED_LANGS, LANGUAGE_NAMES } from "../../i18n/index.js";
import { pushBackLayer } from "../../lib/backNav.js";
import { startFirstDay } from "../../lib/firstDay.js";
import { Sheet } from "../../lib/kit/Overlay.jsx";
import { Icon } from "../../lib/kit/icons.jsx";
import CourseForm from "../firstday/CourseForm.jsx";
import DeadlineForm, { CourseLine } from "../firstday/DeadlineForm.jsx";
import { BLANK_COURSE, BLANK_DEADLINE } from "../firstday/draft.js";
import "../../i18n/firstDayStrings.js"; // fd.*
import "../../i18n/kitStrings.js"; // kit.back

// ── OnboardingView — first run in three steps (StudyDesk#569) ─────────────────
// 0 start, with the language in the corner · 1 the first course · 2 its first
// deadline. It ends on Next Up with that deadline on it. Reminders, the tour
// and the school system are asked later, where they matter: features/firstday/
// and lib/firstDay.js.
//
// Nothing is saved before the end, so going back and forth cannot make
// duplicates; closing the app midway starts over, with only the language kept.
//
// The shell is at module scope, not nested inside OnboardingView. Declared in
// the render body it was a fresh component type every render, so React
// replaced the focused <input> on every character typed: the kind of churn
// that upsets IME composition, and zh / hi / ar users compose every character.
function OnboardingShell({ step, onBack, children }) {
  const { t } = useTranslation();
  const ticks = (
    <div className="ob-steps">
      {[0,1,2].map(i => <div key={i} className={"ob-step-dot"+(i===step?" active":i<step?" done":"")}/>)}
    </div>
  );
  return (
    <div className="ob-wrap">
      <div className="ob-card">
        <div className="ob-pad">
          {onBack ? (
            <div className="ob-top">
              <button type="button" className="kit-ic-btn" aria-label={t('kit.back')} onClick={onBack}><Icon name="back" className="kit-flip"/></button>
              {ticks}
              <span/>
            </div>
          ) : (
            <>
              <LanguageButton/>
              <div className="ob-wordmark">StudyDesk</div>
              <div className="ob-tagline">{t('sdob.brand')}</div>
              {ticks}
            </>
          )}
          <div className="ob-step-body" key={step}>{children}</div>
        </div>
      </div>
    </div>
  );
}

function LanguageButton() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const current = (i18n.language || "en").split("-")[0];
  return (
    <div className="ob-langrow">
      <button type="button" className="ob-langbtn" aria-haspopup="dialog" aria-label={`${t('fd.changeLang')}: ${LANGUAGE_NAMES[current]}`} onClick={()=>setOpen(true)}>
        <Globe size={18} strokeWidth={1.75} aria-hidden/>{LANGUAGE_NAMES[current]}<Icon name="chevDown" size={16}/>
      </button>
      {open && (
        <Sheet title={t('sdob.langTitle')} onClose={()=>setOpen(false)}>
          <div className="ob-langlist" role="listbox" aria-label={t('sdob.langTitle')}>
            {SUPPORTED_LANGS.map((code)=>(
              <button key={code} type="button" role="option" aria-selected={current===code} lang={code} className="kit-menu-item"
                style={{minHeight:52,padding:"0 24px"}} onClick={()=>{ setLanguage(code); setOpen(false); }}>
                <span style={{flex:1}}>{LANGUAGE_NAMES[code]}</span>{current===code && <Icon name="check" size={18}/>}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}

export default function OnboardingView({ onComplete }) {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);
  const [course, setCourse] = useState(BLANK_COURSE);
  const [deadline, setDeadline] = useState(BLANK_DEADLINE);

  // Android's Back goes one step back too; an open sheet is above this layer.
  useEffect(() => step > 0 ? pushBackLayer(()=>setStep(step-1)) : undefined, [step]);

  // A new step is read out from its title. The course step puts the cursor in
  // its field instead; the deadline step leaves the keyboard down, so all of
  // it is visible.
  const title = useRef(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current !== step && step !== 1) title.current?.focus();
    shown.current = step;
  }, [step]);

  // Reminders start off on Android, where Next Up asks about them: with them
  // on, useReminders raises the system's permission prompt by itself.
  const finish = (withCourse, action) => {
    const native = Capacitor.isNativePlatform();
    startFirstDay({ remind: native });
    onComplete(withCourse ? { name: course.name.trim(), color: course.color } : null, { notifications: !native, deadline: action });
  };

  if (step === 0) return (
    <OnboardingShell step={step}>
      <h1 className="ob-step-title" ref={title} tabIndex={-1}>{t('sdob.welcomeTitle')}</h1>
      <p className="ob-step-desc">{t('sdob.welcomeBody')}</p>
      <button type="button" className="btn fd-main" onClick={()=>setStep(1)}>
        {t('sdob.getStarted')} <span className="rtl-mirror" aria-hidden>→</span>
      </button>
    </OnboardingShell>
  );

  if (step === 1) return (
    <OnboardingShell step={step} onBack={()=>setStep(0)}>
      <h1 className="ob-step-title">{t('sdob.courseTitle')}</h1>
      <p className="ob-step-desc">{t('sdob.courseBody')}</p>
      <CourseForm value={course} onChange={setCourse} onSubmit={()=>setStep(2)} errorText={t('fd.courseErr')} autoFocus
        submitLabel={<>{t('sdob.continue')} <span className="rtl-mirror" aria-hidden>→</span></>}/>
      {/* A deadline needs a course (StudyDesk#496), so this skips both. */}
      <button type="button" className="ob-skip" onClick={()=>finish(false)}>{t('sdob.skip')}</button>
    </OnboardingShell>
  );

  return (
    <OnboardingShell step={step} onBack={()=>setStep(1)}>
      <h1 className="ob-step-title" ref={title} tabIndex={-1}>{t('fd.dueTitle')}</h1>
      <p className="ob-step-desc">{t('fd.dueBody')}</p>
      <CourseLine course={course}/>
      <DeadlineForm value={deadline} onChange={setDeadline} onSubmit={(action)=>finish(true, action)}/>
      <button type="button" className="ob-skip" onClick={()=>finish(true)}>{t('fd.nothing')}</button>
    </OnboardingShell>
  );
}
