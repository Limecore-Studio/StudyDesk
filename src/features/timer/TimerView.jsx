// The Pomodoro timer — SD-6.
//
// Extracted from App.jsx verbatim. At 347 lines it was the single largest
// component in a 2,216-line file, and it is self-contained: it takes `state`
// and an `onTimerComplete` callback, and reaches nothing else in App's closure.
//
// fmtMMSS came with it — it was declared at module scope in App.jsx but only
// ever called from here. So did the three duration constants, which sat
// directly above the component for the reason the original comment gives.

import { useState, useEffect, useRef, useCallback } from 'react';
import { orderedCourses } from '../../lib/courseOrder.js';
import { useTranslation } from 'react-i18next';
import { Capacitor } from '@capacitor/core';
import { fmtTime } from '../../lib/dates.js';
import { startFocus, stopFocus } from '../../lib/focusMode.js';
import { PickerField } from '../../lib/kit/Pickers.jsx';
import { enterSubmit } from '../../lib/imeSubmit.js';
import { TIMER_CHANGE_EVENT, finishedWhileAway } from '../../lib/timerSnapshot.js';
import { FOCUS_REMOTE_EVENT, focusDeviceId, savesCompletion, breakSettings, afterFocus } from '../../lib/focusTimer.js';
import { loggableSecs, stoppedSession } from '../../lib/timerFinish.js';
import { useConfirm } from '../../lib/useConfirm.js';
import { isPageStale } from '../../lib/deviceOwner.js';
import { pastSessionDraft } from '../../lib/pastSession.js';
import { WORK, isWork } from '../../lib/sessionActivity.js';
import WorkChoice, { WorkTag } from './WorkChoice.jsx';
import { preferredDayStart, studyDayKey, todayStudyDayKey } from '../../lib/studyDay.js';
import '../../styles/timer.css';
import { haptic } from '../../lib/haptic.js';
import { fmtMins } from '../../lib/units.js';
import NumberInput from '../../lib/NumberInput.jsx';
import { parseWhole } from '../../lib/numberText.js';
import BreakSettingsSheet from './BreakSettingsSheet.jsx';

function fmtMMSS(sec){ return String(Math.floor(sec/60)).padStart(2,"0")+":"+String(sec%60).padStart(2,"0"); }

// StudyDesk#383 — the clock in fixed-width cells. Playfair Display's figures
// are proportional (a 1 is far narrower than a 0) and Google's subset has no
// `tnum` feature, so a running countdown shifted sideways every second. Each
// digit gets a 0.62 em cell (the widest, 0) and the colon 0.3 em (design pass 2,
// E1, tuned to the font); the cells
// are hidden from screen readers, which read the time once as plain text.
function Clock({ text }) {
  return (
    <>
      <span className="pomo-cells" aria-hidden="true">
        {[...text].map((ch, i) => <span key={i} className={ch === ":" ? "pomo-c" : "pomo-d"}>{ch}</span>)}
      </span>
      <span className="pomo-sr">{text}</span>
    </>
  );
}

// ── Pomodoro Timer ────────────────────────────────────────────────────────────
// Module scope so the hooks below can close over them without the exhaustive-deps
// rule flagging them — they are literal constants, but declared inside the
// component the rule cannot prove they are stable across renders.
const FOCUS_SECS = 25*60;
// 2a — the engine has always accepted an arbitrary customFocus; only the UI
// was hard-capped at 60 (Pomodoro) and 90 (Lock In), so a user who studies in
// two-hour blocks had no way to say so. These are the real bounds now.
const MIN_FOCUS_MIN = 5, MAX_FOCUS_MIN = 240;
const FOCUS_PRESETS = [15, 20, 25, 30, 45, 60];
const clampFocus = (v) => Math.max(MIN_FOCUS_MIN, Math.min(MAX_FOCUS_MIN, Math.round(v)));

// The presets stay as one-tap defaults; this is the escape hatch for anyone
// whose block is not on the list. Two separate feedback rows asked for 2-3
// hours, and the engine has always supported it - only the UI said no.
//
// Module scope, not declared inside TimerView's body: a component defined in a
// render body is a fresh type every render, so React remounts the subtree on
// every keystroke. App.jsx:1757 records that exact bug being found and fixed in
// the onboarding course field, where it upset IME composition. This is a text
// field too.
function FocusMinutesInput({ text, setText, commit, disabled, className, label, autoFocus }) {
  return (
    <NumberInput
      autoFocus={autoFocus}
      inputMode="numeric"
      className={className}
      min={MIN_FOCUS_MIN}
      max={MAX_FOCUS_MIN}
      value={text}
      disabled={disabled}
      aria-label={label}
      title={label}
      onChange={(e) => setText(e.target.value)}
      // Commit on blur and on Enter rather than per keystroke: clamping as you
      // type makes 120 unreachable, because the first digit clamps to 5.
      onBlur={() => commit(text)}
      {...enterSubmit((e) => { commit(text); e.currentTarget.blur(); })}
    />
  );
}

// v1.18.1 (StudyDesk#149): the run whose away-completion has been handled,
// by its start time. Module-level so React's StrictMode double effect, or a
// quick remount, cannot complete the same block twice.
let completedAwayRun = null;

export default function TimerView({ state, onTimerComplete, startRequest, onStartHandled }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  // #54 — the user's day boundary, read once. Declared up here with the rest
  // of this component's stable values rather than beside the session panel
  // that uses it: this file is where the TDZ blanking bug lived, and the rule
  // that came out of it is that nothing is declared below a reader.
  const dayStart = preferredDayStart();

  // Restore persisted timer state from localStorage so tab-switching doesn't reset
  const _saved = (() => { try { return JSON.parse(localStorage.getItem('sd-timer')||'{}'); } catch { return {}; } })();
  // One clock reading for the restore and the away check below, so they
  // cannot disagree at a second boundary (v1.18.1, StudyDesk#149).
  const _now = Date.now();

  const [customFocus, setCustomFocus] = useState(_saved.customFocus||25);
  const [phase, setPhase] = useState(_saved.phase||"focus"); // focus | short | long
  // If timer was running when user left, compute corrected secsLeft
  const _initSecs = (() => {
    if (_saved.running && _saved.startedAt && _saved.secsAtStart != null) {
      const elapsed = Math.floor((_now - _saved.startedAt) / 1000);
      if (_saved.mode === 'stopwatch') return _saved.secsAtStart + elapsed;
      const corrected = _saved.secsAtStart - elapsed;
      return corrected > 0 ? corrected : 0;
    }
    // 2.0.1: a stopwatch at 0 is a stopwatch at 0. `||` alone read it as
    // "nothing saved" and brought it back at 25:00.
    if (_saved.mode === 'stopwatch') return _saved.secsLeft || 0;
    return _saved.secsLeft || (_saved.customFocus ? _saved.customFocus * 60 : FOCUS_SECS);
  })();
  const [secsLeft, setSecsLeft] = useState(_initSecs);
  // If timer ran out while away, don't auto-resume
  const [running, setRunning] = useState(Boolean(_saved.running) && (_initSecs > 0 || _saved.mode === 'stopwatch'));
  // v1.18.1 (StudyDesk#149): ...but do finish it (see the effect below
  // handlePhaseEnd). Read once, from the state this mount restored.
  const [endedAway] = useState(() => (finishedWhileAway(_saved, _now) ? _saved.startedAt : null));
  const [session, setSession] = useState(_saved.session||0); // 0-based position in the cycle
  // StudyDesk#246: "today" means today. The count is stored with the study
  // day it counts, and a different day starts it again from zero.
  const [focusDone, setFocusDone] = useState(() => (_saved.focusDay === todayStudyDayKey(preferredDayStart()) ? (_saved.focusDone||0) : 0)); // focus sessions today
  // StudyDesk#416: { shortMin, longMin, rounds }, kept in `sd-timer` and shared
  // with the run, as the focus length is.
  const [breaks, setBreaks] = useState(() => breakSettings(_saved));
  const [breaksOpen, setBreaksOpen] = useState(false);
  const [task, setTask] = useState(_saved.task||"");
  // 2a — the free-form minutes box holds its own text while being typed and
  // commits on blur or Enter. Binding it straight to customFocus would clamp
  // each keystroke, so typing "120" would collapse to 5 at the first digit.
  const [customText, setCustomText] = useState(String(_saved.customFocus||25));
  // #381 (E1): Custom is open when the length on the clock is not a preset.
  // `customAsked` focuses the field only when the user taps Custom.
  const [customOpen, setCustomOpenRaw] = useState(() => !FOCUS_PRESETS.includes(customFocus));
  const [customAsked, setCustomAsked] = useState(false);
  const setCustomOpen = (v) => { setCustomOpenRaw(v); setCustomAsked(v); };
  // 2c - 'pomodoro' counts down to a target; 'stopwatch' counts up with no
  // target and no break cycling. secsLeft carries the display value in both,
  // so the tick, the persistence and the resume correction stay single-path
  // rather than forking into a parallel timer with its own bugs.
  const [mode, setMode] = useState(_saved.mode === 'stopwatch' ? 'stopwatch' : 'pomodoro');
  const isStopwatch = mode === 'stopwatch';
  const [timerDone, setTimerDone] = useState(false);
  // Lock In: a no-break, no-nav, no-distraction focus mode. Persists
  // across tab switches so coming back to Timer keeps you in flow.
  const [lockedIn, setLockedIn] = useState(_saved.lockedIn || false);
  // Track when the current focus phase started, so SaveSessionSheet
  // can write an accurate `started_at` timestamp to Supabase.
  const phaseStartedAtRef = useRef(_saved.phaseStartedAt || null);
  const intervalRef = useRef(null);
  const phaseRef = useRef(phase);
  const sessionRef = useRef(session);
  const focusDoneRef = useRef(focusDone);
  const taskRef = useRef(task);
  const customFocusRef = useRef(customFocus);
  const breaksRef = useRef(breaks);
  const modeRef = useRef(mode);
  useEffect(()=>{ phaseRef.current=phase; },[phase]);
  useEffect(()=>{ sessionRef.current=session; },[session]);
  useEffect(()=>{ focusDoneRef.current=focusDone; },[focusDone]);
  useEffect(()=>{ taskRef.current=task; },[task]);
  useEffect(()=>{ customFocusRef.current=customFocus; },[customFocus]);
  useEffect(()=>{ breaksRef.current=breaks; },[breaks]);
  useEffect(()=>{ modeRef.current=mode; },[mode]);

  // ── Declared HERE, above the persist effect that lists it ────────────────
  //
  // v1.13 review. `courseId` is in the dependency array of the "persist timer
  // state" effect below, and a dependency array is evaluated DURING RENDER. It
  // used to be declared ~110 lines further down, next to the UI that sets it,
  // so every render of this component read the binding inside its temporal
  // dead zone and threw:
  //
  //     ReferenceError: Cannot access 'courseId' before initialization
  //
  // React unwound and committed nothing, so opening the Timer tab blanked the
  // whole app — `#root` with zero children, the same signature as the v1.13
  // cold-launch blocker (item G) and the same root cause, in a second file.
  // The v1.13 notebook work added `courseId` to that effect for session
  // scoping without moving the declaration above it.
  //
  // Keep every value a dependency array names declared above the effect that
  // names it. `scripts/check-dep-tdz.mjs` fails the build if that stops being
  // true anywhere in the app.
  // v1.13 Item 1b — WHICH COURSE this block is for, chosen before it starts
  // rather than after it ends.
  //
  // Until now the course was picked at SAVE time only, and the dropdown below
  // set the free-text `task` from a course NAME — a label, not a link. That
  // was enough when the only consumer was the saved row. It is not enough for
  // the notebook, whose §3 says the tree "auto-scopes to the course selected
  // in the timer": there was no such thing to read.
  //
  // Two things fall out of naming it. The notebook can scope, and
  // SaveSessionSheet can arrive pre-filled instead of asking again for
  // something the user already said — which is one less field on the sheet
  // whose two silent `return`s were the 1.12.1 H1 defect.
  const [courseId, setCourseId] = useState(() => _saved.courseId || '');
  // Mirrored into a ref for the same reason `taskRef` exists: the completion
  // callbacks are memoised and reading state directly would either capture a
  // stale value or force the callback to rebuild on every keystroke.
  const courseIdRef = useRef(courseId);
  useEffect(()=>{ courseIdRef.current = courseId; },[courseId]);
  // StudyDesk#415 — null for study, 'work' for time that is recorded but not
  // counted as study. It stays for the day's next rounds, as the course does; a
  // new day starts as study unless a block is still on the clock.
  const [activity, setActivity] = useState(() => (_saved.work === true
    && (_saved.runId || _saved.focusDay === todayStudyDayKey(preferredDayStart())) ? WORK : null));
  const activityRef = useRef(activity);
  useEffect(()=>{ activityRef.current = activity; },[activity]);
  // v1.19 (#185) — the scheduled block this run belongs to, or null for a
  // free run. Persisted with the rest of the timer so a reload or a killed
  // process keeps the link, and handed to App with every round so the save
  // makes the block's one session instead of an unlinked one (lib/planRun.js).
  // The run ends on reset, a mode switch, a course change, or the next block.
  const [planId, setPlanId] = useState(() => (typeof _saved.planId === 'string' && _saved.planId) || null);
  const planIdRef = useRef(planId);
  useEffect(()=>{ planIdRef.current = planId; },[planId]);
  const runPlan = planId ? (state.plannedSessions || []).find((p) => p.id === planId && !p.deletedAt) : null;

  // v1.20 (#202) — Focus Sync. `runId` names the focus block in progress and
  // becomes its study session's id, so a second save of the block (from
  // another device) is the same row. `origin` is the device that started it:
  // only that device raises the save sheet when the block runs out. Both are
  // minted at a fresh focus start (the running effect) and arrive with a
  // remote state otherwise (lib/focusSync.js).
  const runIdRef = useRef(typeof _saved.runId === 'string' ? _saved.runId : null);
  const [origin, setOrigin] = useState(() => (typeof _saved.origin === 'string' ? _saved.origin : null));
  const originRef = useRef(origin);
  useEffect(()=>{ originRef.current = origin; },[origin]);
  // The run the last remote state brought, so the running effect does not
  // mistake another device's block (just started, so at full time) for a
  // fresh start of this one and stamp it with a new run.
  const remoteRunRef = useRef(null);

  // Background-safe elapsed tracking refs
  const startedAtRef = useRef(null);
  const secsAtStartRef = useRef(null);

  // Vibration + beep on phase end
  const fireCompletionAlert = useCallback(() => {
    // limecore#130: the native haptic. navigator.vibrate did nothing on
    // Android (the app never held VIBRATE). Only the timer running out gets
    // here; a block finished while away completes quietly (quiet below).
    haptic.success();
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const beep = (freq, start, dur) => {
        const osc = ctx.createOscillator(); const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.frequency.value = freq; osc.type = 'sine';
        gain.gain.setValueAtTime(0.35, ctx.currentTime + start);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur);
        osc.start(ctx.currentTime + start); osc.stop(ctx.currentTime + start + dur + 0.05);
      };
      beep(880, 0, 0.18); beep(880, 0.25, 0.18); beep(1100, 0.5, 0.35);
    } catch {}
  }, []);

  const lockedInRef = useRef(lockedIn);
  useEffect(()=>{ lockedInRef.current = lockedIn; }, [lockedIn]);

  const handlePhaseEnd = useCallback(({ quiet = false } = {}) => {
    clearInterval(intervalRef.current);
    startedAtRef.current = null;
    setRunning(false);
    setTimerDone(true);
    setTimeout(()=>setTimerDone(false), 1500);
    // A block finished while away (v1.18.1, StudyDesk#149) is completed
    // without the beep: it ended minutes or hours ago, and the save sheet says
    // so.
    if (!quiet) fireCompletionAlert();
    const p=phaseRef.current, sess=sessionRef.current, fd=focusDoneRef.current, cf=customFocusRef.current;
    if (p==='focus') {
      setFocusDone(fd+1);
      // Raise the SaveSessionSheet — user explicitly opts in to logging.
      const startedAtIso = phaseStartedAtRef.current
        ? new Date(phaseStartedAtRef.current).toISOString()
        : new Date(Date.now() - cf*60*1000).toISOString();
      // v1.20 (#202): every device mirroring the block reaches zero, but only
      // the one that started it asks to save it.
      if (savesCompletion({ origin: originRef.current }, focusDeviceId())) {
        onTimerComplete?.({
          durationMinutes: cf,
          task: taskRef.current,
          subjectId: courseIdRef.current || null,
          activity: activityRef.current,
          startedAt: startedAtIso,
          planId: planIdRef.current,
          runId: runIdRef.current,
          // v1.21 (#205): the timer ran out, rather than Stop or Skip. Only
          // such a round may be saved without the sheet.
          completed: true,
        });
      }
      phaseStartedAtRef.current = null;
      runIdRef.current = null;
      // Lock In skips break cycling — stays on focus, ready for the next block.
      // Regular Pomodoro cycles short / long breaks (afterFocus).
      if (lockedInRef.current) {
        setPhase('focus');
        setSecsLeft(cf*60);
      } else {
        const { shortMin, longMin, rounds } = breaksRef.current;
        const next = afterFocus(sess, rounds);
        setSession(next.session);
        setPhase(next.phase);
        setSecsLeft((next.phase==='long'?longMin:shortMin)*60);
      }
    } else {
      setPhase('focus');
      setSecsLeft(cf*60);
    }
  }, [fireCompletionAlert, onTimerComplete]);

  // v1.18.1 (StudyDesk#149): a block that reached zero while this view was
  // not mounted (another tab, or Android killed the process) was lost: the
  // restore above starts it at 0 and paused, so handlePhaseEnd never ran. No
  // alert, no save sheet, no focusDone count, no break. Finish it now, once
  // per run, as the tick would have.
  useEffect(() => {
    if (endedAway == null || completedAwayRun === endedAway) return;
    completedAwayRun = endedAway;
    handlePhaseEnd({ quiet: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // v1.20 (#202) — another device changed the shared timer. lib/focusSync.js
  // has already written its state into `sd-timer`; load it the way a mount
  // does, with the same arithmetic as the restore above.
  useEffect(() => {
    const onRemote = (e) => {
      const rec = e.detail;
      if (!rec || typeof rec !== 'object') return;
      const now = Date.now();
      const sw = rec.mode === 'stopwatch';
      const cf = rec.customFocus || 25;
      const br = breakSettings(rec);
      const timed = rec.running && rec.startedAt != null && rec.secsAtStart != null;
      const elapsed = timed ? Math.floor((now - rec.startedAt) / 1000) : 0;
      const secs = !timed ? (Number.isFinite(rec.secsLeft) ? rec.secsLeft : cf * 60)
        : sw ? rec.secsAtStart + elapsed : Math.max(0, rec.secsAtStart - elapsed);
      // A block that ran out before this device heard of it finishes here as
      // it would have on the tick (quietly, and only its origin saves it).
      const ended = timed && !sw && secs <= 0;

      // The completion path reads refs, so they are set now rather than by the
      // effects that mirror state into them after the next render.
      phaseRef.current = rec.phase || 'focus';
      sessionRef.current = rec.session || 0;
      customFocusRef.current = cf;
      breaksRef.current = br;
      taskRef.current = rec.task || '';
      courseIdRef.current = rec.courseId || '';
      activityRef.current = rec.work === true ? WORK : null;
      planIdRef.current = rec.planId || null;
      originRef.current = rec.origin || null;
      modeRef.current = sw ? 'stopwatch' : 'pomodoro';
      runIdRef.current = rec.runId || null;
      remoteRunRef.current = rec.runId || null;
      phaseStartedAtRef.current = rec.phaseStartedAt ?? null;

      setMode(sw ? 'stopwatch' : 'pomodoro');
      setPhase(rec.phase || 'focus');
      setCustomFocus(cf);
      setCustomText(String(cf));
      setBreaks(br);
      setSession(rec.session || 0);
      setTask(rec.task || '');
      setCourseId(rec.courseId || '');
      setActivity(rec.work === true ? WORK : null);
      setPlanId(rec.planId || null);
      setOrigin(rec.origin || null);
      setSecsLeft(ended ? 0 : secs);
      if (timed && !ended) {
        // Re-anchor to now, as a resume does; the running effect does the
        // same if `running` flips, so either way the two agree.
        startedAtRef.current = now;
        secsAtStartRef.current = secs;
      }
      setRunning(Boolean(timed) && !ended);
      if (ended) handlePhaseEnd({ quiet: true });
    };
    window.addEventListener(FOCUS_REMOTE_EVENT, onRemote);
    return () => window.removeEventListener(FOCUS_REMOTE_EVENT, onRemote);
  }, [handlePhaseEnd]);

  const tick = useCallback(() => {
    // A stopwatch has no zero to reach, so it never calls handlePhaseEnd - no
    // completion alert, no break cycling, no auto-logged block. It runs until
    // the user stops it, which is the entire point of the mode.
    if (modeRef.current === 'stopwatch') { setSecsLeft(s => s + 1); return; }
    setSecsLeft(s => { if (s <= 1) { handlePhaseEnd(); return 0; } return s - 1; });
  }, [handlePhaseEnd]);

  // Background correction: recalculate elapsed on app resume
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && running && startedAtRef.current !== null) {
        const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
        if (modeRef.current === 'stopwatch') {
          // Wall clock, so a stopwatch backgrounded for an hour comes back an
          // hour further on rather than however many ticks the OS allowed.
          const total = (secsAtStartRef.current || 0) + elapsed;
          setSecsLeft(total);
          startedAtRef.current = Date.now();
          secsAtStartRef.current = total;
          return;
        }
        const corrected = (secsAtStartRef.current || 0) - elapsed;
        if (corrected <= 0) { handlePhaseEnd(); }
        else {
          setSecsLeft(corrected);
          startedAtRef.current = Date.now();
          secsAtStartRef.current = corrected;
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [running, handlePhaseEnd]);

  const courses = orderedCourses(state.courses);
  const totalSecs = (phase==="focus" ? customFocus : phase==="short" ? breaks.shortMin : breaks.longMin)*60;
  // A count-up has no portion-complete, so the ring cannot honestly show one.
  // It sweeps the current minute instead - true information, and it keeps the
  // clock visibly alive rather than showing a frozen or fake-full arc.
  // Capped: a break shortened while it runs has more left than the new length.
  const pct = isStopwatch ? (secsLeft % 60) / 60 : Math.min(1, secsLeft / totalSecs);
  const toSave = loggableSecs({ mode, phase, secsLeft, customFocus });
  const R = 100, CIRC = 2*Math.PI*R;
  const phaseColor = phase==="focus" ? "var(--phase-focus)"
                   : phase==="short" ? "var(--phase-short)"
                   : "var(--phase-long)";

  useEffect(() => {
    if (running) {
      startedAtRef.current = Date.now();
      secsAtStartRef.current = secsLeft;
      // The actual 1s tick — without this the timer doesn't advance.
      intervalRef.current = setInterval(tick, 1000);
      // Capture the phase start so onTimerComplete can report an accurate started_at.
      // For focus phases, only set this if we're actually beginning a fresh phase
      // (not resuming from a pause mid-phase). Approximation: if secsLeft equals
      // the full duration, treat as a fresh start.
      // A remote state (v1.20, #202) brings its own start, run and origin.
      const remoteRun = runIdRef.current !== null && runIdRef.current === remoteRunRef.current;
      if (phaseRef.current === 'focus' && secsLeft === customFocusRef.current*60 && !remoteRun) {
        phaseStartedAtRef.current = Date.now();
        runIdRef.current = crypto.randomUUID();
        setOrigin(focusDeviceId());
      } else if (phaseRef.current === 'focus' && phaseStartedAtRef.current == null) {
        // Resuming a paused focus that never had a start recorded — back-compute.
        phaseStartedAtRef.current = Date.now() - (customFocusRef.current*60 - secsLeft) * 1000;
      }
      // A block from before Focus Sync, a break or a stopwatch may have no run
      // yet. Whoever starts it is its origin.
      if (!runIdRef.current) {
        runIdRef.current = crypto.randomUUID();
        setOrigin(focusDeviceId());
      }
    } else {
      clearInterval(intervalRef.current);
      startedAtRef.current = null;
    }
    return () => clearInterval(intervalRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, tick]);

  // Persist timer state to localStorage so tab-switching preserves it.
  // v1.18.1 (StudyDesk#149): declared AFTER the running effect above, so it
  // runs after it in the same commit and saves the start time that effect
  // just set. Before it, every Start (and every resume on mount) was saved as
  // running with startedAt null until the first tick: leave within that
  // second and the pill hid, the away check could not tell the block had
  // ended, and the block resumed as if no time had passed.
  useEffect(() => {
    // v1.18.1 (StudyDesk#169): the timer is the previous account's once
    // another tab has wiped the local data; do not write it back.
    if (isPageStale()) return;
    try {
      localStorage.setItem('sd-timer', JSON.stringify({
        customFocus, phase, secsLeft, running, session, focusDone, task, lockedIn, mode, ...breaks,
        focusDay: todayStudyDayKey(preferredDayStart()),
        // v1.13 — read by timerSnapshot for the notebook's session scoping.
        courseId: courseId || null,
        work: activity === WORK,
        startedAt: startedAtRef.current,
        secsAtStart: secsAtStartRef.current,
        phaseStartedAt: phaseStartedAtRef.current,
        planId,
        // v1.20 (#202) — shared by Focus Sync (lib/focusTimer.js).
        runId: runIdRef.current,
        origin,
      }));
      // v1.12 Item 8e — tell the app-level pill. localStorage does not raise
      // `storage` for same-document writes, so without this the pill would only
      // notice a start or stop on its next one-second tick.
      window.dispatchEvent(new CustomEvent(TIMER_CHANGE_EVENT));
    } catch {}
  }, [customFocus, phase, secsLeft, running, session, focusDone, task, lockedIn, mode, courseId, activity, planId, origin, breaks]);


  // limecore#130: light feedback for starting or pausing the timer.
  const toggle = () => { haptic.light(); setRunning(r=>!r); };
  // StudyDesk#594: "Finish and save". The clock goes back to its start and the
  // save sheet opens. Under a minute, or on a break, there is nothing to save
  // and the round arrow does the same without a sheet.
  const finish = () => {
    setRunning(false);
    harvestFocus();
    setPlanId(null);
    setSecsLeft(isStopwatch ? 0 : totalSecs);
  };
  // The round arrow with time on the clock: it throws that time away, so it
  // asks. The clock keeps going meanwhile; a block that ended or was finished
  // elsewhere before the answer is left alone.
  const startOver = async () => {
    if (!toSave) { finish(); return; }
    const run = runIdRef.current;
    const ok = await confirm(t('tmb.startOverBody', { time: fmtMins(Math.floor(toSave/60)) }), {
      title: t('tmb.startOverTitle'), confirmLabel: t('tmb.startOver'),
    });
    if (!ok || runIdRef.current !== run) return;
    setRunning(false);
    runIdRef.current = null;
    phaseStartedAtRef.current = null;
    setPlanId(null);
    setSecsLeft(isStopwatch ? 0 : customFocusRef.current*60);
  };

  // Switching modes stops the clock and clears it. Carrying a half-finished
  // countdown into a stopwatch would silently reinterpret "17 minutes left" as
  // "17 minutes done", which is the sort of quiet data corruption Item 2 exists
  // to remove. Any elapsed focus time is offered up first rather than dropped.
  // 2d - issue #33: "register study time that wasn't counted with the app".
  // It reuses the same sheet and the same write path a timer-completed block
  // takes, so a manually entered session is indistinguishable downstream - which
  // is the point: NCC's Life Score must not be able to treat it as lesser.
  //
  // The draft itself lives in lib/pastSession.js, shared with the Log list.
  const logPastSession = () => {
    onTimerComplete?.(pastSessionDraft(courseIdRef.current));
  };

  const switchMode = (next) => {
    if (next === mode) return;
    setRunning(false);
    harvestFocus();
    setPlanId(null);
    setMode(next);
    setPhase('focus');
    setSecsLeft(next === 'stopwatch' ? 0 : customFocus*60);
  };
  const skip = () => {
    setRunning(false);
    harvestFocus();
    if (phase==="focus") { const next=afterFocus(session, breaks.rounds); setPhase(next.phase); setSecsLeft((next.phase==="long"?breaks.longMin:breaks.shortMin)*60); setSession(next.session); }
    else { setPhase("focus"); setSecsLeft(customFocus*60); }
  };
  const changeCustom = (v) => {
    if (running) return;
    const raw = typeof v === 'string' ? v.trim() : v;
    // An empty box is "I am mid-edit", not "zero minutes". Number('') is 0,
    // which is finite and would clamp to the 5-minute floor — so selecting all,
    // clearing, then tapping away used to silently drop a 120-minute block to 5.
    // Revert the text to the value still in force instead.
    // "8,5" is not a number of minutes either (StudyDesk#515).
    const typed = parseWhole(raw);
    if (Number.isNaN(typed)) {
      setCustomText(String(customFocus));
      return;
    }
    const m = clampFocus(typed);
    // 2.0.1: the length already in force changes nothing. Tapping the lit chip,
    // or leaving the minutes field, reset a paused block with nothing offered.
    if (m === customFocus) { setCustomText(String(m)); return; }
    // StudyDesk#246: a paused, part-done block is offered for saving first,
    // as Stop, Skip and a mode switch do; resetting the clock used to drop it.
    if (phase === "focus" && secsLeft < customFocus*60) harvestFocus();
    setCustomFocus(m);
    setCustomText(String(m));
    if (phase === "focus") setSecsLeft(m*60);
  };

  // StudyDesk#416. A break already begun keeps its length; one still waiting
  // to start takes the new one.
  const saveBreaks = (next) => {
    if (phase!=="focus" && !running && secsLeft === totalSecs) setSecsLeft((phase==="short"?next.shortMin:next.longMin)*60);
    setSession(s=>Math.min(s, next.rounds-1));
    setBreaks(next);
    setBreaksOpen(false);
  };

  // ── 2b — stopping a focus block must not throw the work away ─────────
  //
  // onTimerComplete used to be reachable from exactly one place: the countdown
  // hitting zero. Stop a 45-minute block at 40 and StudyDesk recorded nothing,
  // which is issue #33 and, for a study tracker, a failure at the only job it
  // has. Stop and Skip now offer the same save sheet a completed block does.
  //
  // Duration is `total - remaining`, NOT wall-clock since the phase started:
  // the two differ by however long the user had it paused, and paused time is
  // not study time. started_at still comes from the real timestamp.
  //
  // The opt-in contract is unchanged — the sheet still asks, and declining
  // still discards. What changed is that we no longer discard before asking.
  const harvestFocus = () => {
    // Read through the refs, not the closure: harvestFocus is called from
    // handlers that may have been created in an earlier render.
    const sw = modeRef.current === 'stopwatch';
    if (!sw && phaseRef.current !== 'focus') return;
    // Stopping is a person acting on THIS device, so this device saves the
    // block, whichever device started it.
    const stopped = stoppedSession(
      { mode: modeRef.current, phase: phaseRef.current, secsLeft, customFocus: customFocusRef.current },
      { runId: runIdRef.current, phaseStartedAt: phaseStartedAtRef.current, planId: planIdRef.current, task: taskRef.current, courseId: courseIdRef.current, activity: activityRef.current },
    );
    // v1.20 (#202): the block is over either way, so its run is too.
    runIdRef.current = null;
    phaseStartedAtRef.current = null;
    if (stopped) onTimerComplete?.(stopped);
  };

  // v1.19 (#185) — "Start focus" on a scheduled block's start sheet. App
  // hands the request down; a fresh `nonce` per tap makes each one apply
  // once. Any focus time already on the clock is offered for saving first,
  // under the run it belonged to, before the block's run replaces it.
  const handledStart = useRef(null);
  useEffect(() => {
    if (!startRequest || handledStart.current === startRequest.nonce) return;
    handledStart.current = startRequest.nonce;
    // StudyDesk#596: "Next steps" opens the timer ready to start, not running.
    // A block already on the clock keeps what it has.
    if (startRequest.ready) {
      const open = Object.values(state.courses).filter((c) => !c.deletedAt && !c.archivedAt);
      if (open.length === 1 && !courseId && !activity && !phaseStartedAtRef.current) setCourseId(open[0].id);
      onStartHandled?.();
      return;
    }
    harvestFocus();
    const m = clampFocus(startRequest.minutes || customFocusRef.current);
    setMode('pomodoro');
    setPhase('focus');
    setCustomFocus(m);
    setCustomText(String(m));
    setSecsLeft(m * 60);
    setCourseId(startRequest.subjectId || '');
    setActivity(null);
    if (startRequest.label) setTask(startRequest.label);
    setPlanId(startRequest.planId);
    phaseStartedAtRef.current = null;
    if (running) {
      // 2.0.1: with a block already on the clock `running` does not change, so
      // the running effect does not run again and the new block kept the old
      // one's deadline and had no run of its own.
      const now = Date.now();
      startedAtRef.current = now;
      secsAtStartRef.current = m * 60;
      phaseStartedAtRef.current = now;
      runIdRef.current = crypto.randomUUID();
      setOrigin(focusDeviceId());
    }
    setRunning(true);
    onStartHandled?.();
  // harvestFocus reads this render's clock, which is the point; listing it
  // would re-run the effect every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startRequest]);

  // Toggle Lock In: force a clean focus phase, hide nav, no breaks.
  // Exiting Lock In stops the timer cleanly so the user explicitly chooses
  // whether to keep going in regular mode.
  const toggleLockIn = () => {
    const next = !lockedIn;
    if (next) {
      // v1.18.1 (StudyDesk#149): a run in progress stops first, and the focus
      // time so far (running or paused) is offered for saving, as Stop, Skip
      // and a mode switch do. The display was reset to a full block while the
      // run's start time and seconds stayed behind, so a resume jumped back to
      // the old run's countdown, or finished a "25-minute" block that was a
      // break. harvestFocus ignores a break, a full block and under a minute.
      setRunning(false);
      harvestFocus();
      // Entering Lock In — reset to a fresh focus block at current custom duration.
      // Lock In counts down by definition, so it always runs in Pomodoro mode;
      // changing that is out of scope for this milestone.
      setMode('pomodoro');
      setPhase("focus");
      setSecsLeft(customFocus * 60);
      setSession(0);
    } else {
      // Exiting Lock In — stop and let the user reorient.
      setRunning(false);
    }
    setLockedIn(next);
  };

  // v1.20 (#202) — a run another device started, joined here without
  // touching its clock: Lock In's entry (above) resets to a fresh block,
  // which would end the shared run on every device.
  const joinLockIn = () => setLockedIn(true);
  const runElsewhere = Boolean(origin) && origin !== focusDeviceId()
    && (running || secsLeft < totalSecs);

  // While locked in we add a body class so the bottom mobile tab bar and
  // desktop sidebar can hide via CSS. Cleans up on unmount / toggle-off.
  useEffect(() => {
    if (lockedIn) document.body.classList.add('locked-in');
    else document.body.classList.remove('locked-in');
    return () => document.body.classList.remove('locked-in');
  }, [lockedIn]);

  // ── v1.10 (Item 12) — the native half of Lock In ──────────────────────
  //
  // The status chip and screen pinning are driven from here rather than from
  // toggleLockIn, because Lock In can also be restored from persisted state on
  // a cold start — driving it from the toggle alone would leave a resumed
  // session with no chip and no pin.
  //
  // `secsLeft` is read through a ref on purpose. It changes every second, and
  // listing it as a dependency would re-post the notification on every tick,
  // fighting the system chronometer that is already counting down from the
  // deadline we handed it. The deadline only needs recomputing when the timer
  // starts or stops, which is exactly what this effect depends on.
  const secsRef = useRef(secsLeft);
  useEffect(() => { secsRef.current = secsLeft; }, [secsLeft]);

  // StudyDesk#259: outside Lock In the chip belongs to useFocusChip (App),
  // which shows it for every running focus timer. Here only Lock In's own
  // chip is posted, and cleared once when Lock In ends.
  const lockInChipRef = useRef(false);
  useEffect(() => {
    if (!lockedIn) {
      if (lockInChipRef.current) {
        lockInChipRef.current = false;
        stopFocus();
        // Hand the chip back: the app-level owner re-reads the timer.
        window.dispatchEvent(new CustomEvent(TIMER_CHANGE_EVENT));
      }
      return;
    }
    lockInChipRef.current = true;
    startFocus({
      title: t('timer.focusChipTitle'),
      text: running ? t('timer.focusChipRunning') : t('timer.focusChipPaused'),
      // A paused block has no deadline, so it gets no countdown rather than a
      // frozen one — a clock that has stopped is worse than no clock.
      endsAt: running ? Date.now() + secsRef.current * 1000 : 0,
      chip: state.focusChip !== false,
      // v1.20 (#202): pinned only while focus time is running. A pause or a
      // break gives the phone back; starting the next block pins it again.
      pin: state.focusPin === true && running && phase === 'focus',
      // Not a setting: fullscreen is what Lock In is, on every platform.
      immersive: true,
    });
  }, [lockedIn, running, phase, state.focusChip, state.focusPin, t]);

  // Leaving the screen — or the app going away entirely — must not strand a
  // pinned screen or a chip that outlives the session it describes.
  // A plain timer's chip outlives this screen on purpose (#259).
  useEffect(() => () => { if (lockInChipRef.current) stopFocus(); }, []);

  // v1.9 Item 14a follow-up — Lock In takes the whole screen, not just the
  // app's own chrome. On desktop the browser's tab strip and address bar are
  // exactly the distraction this mode exists to remove.
  //
  // Failures are swallowed on purpose and are NOT edge cases: requestFullscreen
  // is gated on a user gesture, and browsers reject it outright when the page
  // is not focused or the user has denied it. Lock In must still work as a
  // focus mode when the request is refused — losing fullscreen is a smaller
  // loss than the timer not starting.
  //
  // Not on Android (#68). There the WebView accepts the request and sets
  // `document.fullscreenElement`, but the status and navigation bars stay on
  // screen, so it changed nothing a user could see. FocusMode hides the bars
  // natively instead (`immersive` in the startFocus call above).
  useEffect(() => {
    if (typeof document === 'undefined' || Capacitor.isNativePlatform()) return undefined;
    const el = document.documentElement;
    if (lockedIn) {
      if (!document.fullscreenElement && el.requestFullscreen) {
        Promise.resolve(el.requestFullscreen()).catch(() => { /* denied — carry on */ });
      }
    } else if (document.fullscreenElement && document.exitFullscreen) {
      Promise.resolve(document.exitFullscreen()).catch(() => {});
    }
    // Leaving fullscreen by pressing Escape must not strand the app in a
    // locked-in state whose exit affordance the user just bypassed.
    const onFsChange = () => {
      if (!document.fullscreenElement && lockedIn) setLockedIn(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [lockedIn]);

  // ── Lock In takeover view ───────────────────────────────────────────────
  if (lockedIn) {
    return <div className="lockin-wrap">
      <div className="lockin-top">
        <span className="lockin-badge">{t('av.tm.lockIn')}</span>
        <span className="lockin-task">{task || t('av.tm.deepFocus')}</span>
      </div>
      <div className={"pomo-ring-wrap lockin-ring"+(timerDone?" pomo-ring-done":"")}>
        <svg className="pomo-ring-svg" viewBox="0 0 220 220" xmlns="http://www.w3.org/2000/svg">
          <circle cx="110" cy="110" r={R} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="6"/>
          <circle cx="110" cy="110" r={R} fill="none"
            stroke="#faf8f4" strokeWidth="6" strokeLinecap="round"
            strokeDasharray={CIRC}
            strokeDashoffset={CIRC*(1-pct)}
            transform="rotate(-90 110 110)"/>
        </svg>
        <div className="pomo-ring-label">
          <div className={"pomo-time"+(timerDone?" pomo-time-flash":"")} style={{color:"#faf8f4"}}><Clock text={fmtMMSS(secsLeft)} /></div>
          <div className="pomo-phase" style={{color:"rgba(250,248,244,0.5)"}}>{t('av.tm.focusDone',{n:focusDone})}</div>
        </div>
      </div>
      <input
        type="text"
        className="lockin-task-input"
        placeholder={t('av.tm.lockPlaceholder')}
        value={task}
        onChange={e=>setTask(e.target.value)}
      />
      <div className="lockin-controls">
        <button className="lockin-btn-main" onClick={toggle} aria-label={running?t('av.tm.pause'):t('av.tm.start')}>
          {running
            ? <svg viewBox="0 0 24 24" fill="currentColor" width="24" height="24"><rect x="5" y="4" width="4" height="16" rx="1"/><rect x="15" y="4" width="4" height="16" rx="1"/></svg>
            : <svg viewBox="0 0 24 24" fill="currentColor" width="24" height="24"><polygon points="6,3 20,12 6,21"/></svg>
          }
        </button>
      </div>
      <div className="lockin-presets">
        {[25,45,60,90].map(m=><button key={m} className={"lockin-preset"+(customFocus===m?" active":"")} onClick={()=>changeCustom(m)} disabled={running}>{fmtMins(m)}</button>)}
        <FocusMinutesInput
          className="lockin-preset lockin-preset-input" text={customText} setText={setCustomText}
          commit={changeCustom} disabled={running} label={t('av.tm.customMinutes')}/>
      </div>
      <button className="lockin-exit" onClick={toggleLockIn}>{t('av.tm.endSession')}</button>
    </div>;
  }

  return <div style={{display:"flex",flexDirection:"column",alignItems:"center",paddingTop:24,paddingBottom:32}}>
    <div className="timer-mode-switch" role="tablist" aria-label={t('av.tm.modeAria')}>
      <span className={"timer-mode-fill"+(isStopwatch?" at-end":"")} aria-hidden="true"/>
      <button role="tab" type="button" aria-selected={!isStopwatch}
        className={"timer-mode-btn"+(!isStopwatch?" active":"")}
        onClick={()=>switchMode('pomodoro')}>{t('av.tm.modeTimer')}</button>
      <button role="tab" type="button" aria-selected={isStopwatch}
        className={"timer-mode-btn"+(isStopwatch?" active":"")}
        onClick={()=>switchMode('stopwatch')}>{t('av.tm.modeStopwatch')}</button>
    </div>
    <div className={"pomo-ring-wrap"+(timerDone?" pomo-ring-done":"")}>
      <svg className="pomo-ring-svg" viewBox="0 0 220 220" xmlns="http://www.w3.org/2000/svg">
        <circle cx="110" cy="110" r={R} fill="none" stroke="var(--border)" strokeWidth="8"/>
        <circle cx="110" cy="110" r={R} fill="none"
          stroke={phaseColor} strokeWidth="8" strokeLinecap="round"
          strokeDasharray={CIRC}
          strokeDashoffset={CIRC*(1-pct)}
          transform="rotate(-90 110 110)"/>
      </svg>
      <div className="pomo-ring-label">
        <div className={"pomo-time"+(timerDone?" pomo-time-flash":"")} style={{color:phaseColor}}><Clock text={fmtMMSS(secsLeft)} /></div>
        <div className="pomo-phase">{isStopwatch?t('av.tm.modeStopwatch'):phase==="focus"?t('av.tm.focus'):phase==="short"?t('av.tm.shortBreak'):t('av.tm.longBreak')}</div>
      </div>
    </div>
    {!isStopwatch&&<div className="pomo-segments">
      {/* #416: the position in the cycle, which is what decides the long break. */}
      {Array.from({length:breaks.rounds},(_,i)=><div key={i} className={"pomo-seg"+(i<session?" done":i===session&&phase==="focus"?" current":"")}/>)}
    </div>}
    <div className="pomo-controls">
      <button className="pomo-btn-sec" onClick={startOver} title={t('tmb.startOver')} aria-label={t('tmb.startOver')}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" width="16" height="16" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3.3-6.7"/><polyline points="3 3 3 8 8 8"/></svg>
      </button>
      <button className={"pomo-btn-main"+(!running && secsLeft < totalSecs?" paused":"")} onClick={toggle} aria-label={running?t('av.tm.pause'):t('av.tm.start')}>
        {running
          ? <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20" aria-hidden="true"><rect x="5" y="4" width="4" height="16" rx="1"/><rect x="15" y="4" width="4" height="16" rx="1"/></svg>
          : <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20" aria-hidden="true"><polygon points="6,3 20,12 6,21"/></svg>
        }
      </button>
      {!isStopwatch&&<button className="pomo-btn-sec" onClick={skip} title={t('av.tm.skip')}>
        <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" aria-hidden="true"><polygon points="5,4 15,12 5,20"/><rect x="17" y="4" width="3" height="16" rx="1"/></svg>
      </button>}
    </div>
    {toSave>0&&<button type="button" className="btn pomo-finish" onClick={finish}>{t('tmb.finish')}</button>}
    {/* #381 (E1): the presets, then a Custom chip. The minutes field only
        shows once Custom is picked (or the length is not a preset). */}
    {phase==="focus"&&!isStopwatch&&<div className="pomo-presets" role="group" aria-label={t('sv.fDuration')}>
      {FOCUS_PRESETS.map(m=><button key={m} type="button" aria-pressed={!customOpen&&customFocus===m} className={"pomo-preset-btn"+(!customOpen&&customFocus===m?" active":"")} onClick={()=>{setCustomOpen(false);changeCustom(m);}}>{fmtMins(m)}</button>)}
      <button type="button" aria-pressed={customOpen} className={"pomo-preset-btn"+(customOpen?" active":"")} disabled={running&&!customOpen} onClick={()=>setCustomOpen(true)}>{t('gv.modeCustom')}</button>
      {customOpen&&<label className="pomo-preset-field"><FocusMinutesInput
        className="pomo-preset-input" text={customText} setText={setCustomText} autoFocus={customAsked}
        commit={changeCustom} disabled={running} label={t('av.tm.customMinutes')}/></label>}
    </div>}
    {!isStopwatch&&<button type="button" className="pomo-breaks-btn" aria-haspopup="dialog" onClick={()=>setBreaksOpen(true)}>
      {t('tmb.button',{short:fmtMins(breaks.shortMin),long:fmtMins(breaks.longMin)})}
    </button>}
    {breaksOpen&&<BreakSettingsSheet value={breaks} onSave={saveBreaks} onClose={()=>setBreaksOpen(false)}
      onClock={phase!=="focus"&&(running||secsLeft!==totalSecs)}/>}
    {!isStopwatch&&<button className="lockin-enter" onClick={toggleLockIn} title={t('av.tm.lockInTitle')}>
      🔒 {t('av.tm.lockInBtn')}
    </button>}
    {/* v1.20 (#202) — the run on the clock was started on another device.
        On the phone it can be joined in Lock In, which pins the screen. */}
    {runElsewhere&&<div className="pomo-plan pomo-sync" role="status">
      <span className="pomo-sync-dot" aria-hidden="true"/>
      <span className="pomo-plan-text">{t('av.tm.syncElsewhere')}</span>
      {Capacitor.isNativePlatform()&&!isStopwatch&&<button type="button" className="pomo-sync-btn" onClick={joinLockIn}>
        {t('av.tm.syncLockInHere')}
      </button>}
    </div>}
    {/* v1.19 (#185) — says which scheduled block these rounds count toward,
        and lets the user cut the link without resetting the clock. */}
    {runPlan&&<div className="pomo-plan" role="status">
      <span className="pomo-plan-dot" style={{background:state.courses?.[runPlan.subjectId]?.color||"var(--border2)"}}/>
      <span className="pomo-plan-text">{t('pr.runLabel',{title:runPlan.title||state.courses?.[runPlan.subjectId]?.name||t('notif.planFallback')})}</span>
      <button type="button" className="btn-danger-text" onClick={()=>setPlanId(null)} title={t('pr.endRun')} aria-label={t('pr.endRun')}>×</button>
    </div>}
    <div className="pomo-task-row">
      <div className="pomo-task-label">{t('av.tm.studying')}</div>
      <input type="text" placeholder={t('av.tm.workingPlaceholder')} value={task} onChange={e=>setTask(e.target.value)} style={{fontSize:14,padding:"10px 12px"}}/>
      {/* Selecting a course now RECORDS the course as well as filling the
          task line. The old control only ever set the task text, so picking
          "Physics" told the app nothing it could act on. Keeping the
          task-fill behaviour means nothing regresses for anyone using it as
          a shortcut for typing. */}
      {courses.length>0&&<div style={{marginTop:6}}><PickerField
        label={t('av.tm.courseAria')}
        value={courseId}
        options={[{value:'',label:t('av.tm.courseNone')},...courses.map(c=>({value:c.id,label:c.name,mark:c.color}))]}
        onChange={id=>{
          setCourseId(id);
          // A different subject is a different piece of study, not more of
          // the block's (#185): the run ends and later rounds save freely.
          if (planId) setPlanId(null);
          const c = courses.find(x=>x.id===id);
          // Only fill an EMPTY task line. Overwriting "chapter 7 problems"
          // with "Physics" because the user then picked the course would
          // destroy the more specific of the two.
          if (c && !task.trim()) setTask(c.name);
        }}/></div>}
      <div style={{marginTop:10}}><WorkChoice value={activity} onChange={setActivity}/></div>
    </div>
    <button className="pomo-log-past" onClick={logPastSession}>
      {t('av.tm.logPast')}
    </button>
    {(()=>{
      const sessions = (state.studySessions||[]).filter(s=>!s.deletedAt);
      if (sessions.length === 0) return null;
      // #54 — study days, not UTC dates. `iso.slice(0,10)` is the UTC date, so
      // "today's sessions" was the wrong set for every evening west of
      // Greenwich and every early morning east of it. See lib/studyDay.js.
      const today = todayStudyDayKey(dayStart);
      const todayList = sessions
        .filter(s => studyDayKey(s.startedAt, dayStart) === today)
        .sort((a,b)=> (b.startedAt||"").localeCompare(a.startedAt||""));
      return <div className="pomo-session-log">
        {/* #381 (E1): Weekly hours moved to Stats → This week, which already
            charts the same weeks. Today's sessions stay with the timer. */}
        {todayList.length>0 && <>
          <div className="section-label">{t('av.tm.todaysSessions')}</div>
          {todayList.map(s=>{
            const c = s.subjectId ? state.courses[s.subjectId] : null;
            const ts = fmtTime(s.startedAt);
            return <div key={s.id} className="pomo-log-entry">
              <span className="pomo-log-badge">{ts}</span>
              <span>{c?.name || s.notes || "—"}</span>
              {isWork(s) && <WorkTag/>}
              <span style={{marginLeft:"auto",fontFamily:"var(--font-mono)",fontSize:10,color:"var(--muted2)"}}>{fmtMins(s.durationMinutes)}</span>
            </div>;
          })}
        </>}
      </div>;
    })()}
  </div>;
}
