import { useState, useEffect, useCallback, useReducer, useRef, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { fmtTodayShort, fmtTime } from "./lib/dates.js";
import { App as CapApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { supabase, readStoredSession } from "./lib/supabase.js";
import { startSessionBoot } from "./lib/sessionBoot.js";
import { otherAccountClearedMessage, requestNoteFlush } from "./lib/noteFlush.js";
import { claimForUser, readOwner, isPageStale, watchPageStale, reloadStalePage, takeStaleReloadNotice, STALE_RELOAD_FALLBACK_MS } from "./lib/deviceOwner.js";
import { isRecoveryPending, subscribeRecovery } from "./lib/passwordRecovery.js";
import { orderedCourses, orderPayload } from "./lib/courseOrder.js";
import { isGuestMode, setGuestMode } from "./lib/guestMode.js";
import { wipeAccountLocalData } from "./lib/accountWipe.js";
import { getAiKey } from "./lib/aiKey.js";
import TimerPill from "./features/timer/TimerPill.jsx";
import { useAccountAvatar } from "./lib/useAccountAvatar.js";
import { setReportScreen } from "./lib/errorReports.js";
import { hydrateOnboardedFromCloud, markOnboardedCloud } from "./lib/onboardingCloud.js";
import * as outbox from "./lib/outbox.js";
import { hold, release, replayHeld } from "./lib/autoSaveHold.js";
import { useConfirm } from "./lib/useConfirm.js";
import SubTabs from "./lib/kit/SubTabs.jsx";
import { stampsFromPull, mergeStamps, shouldPull } from "./lib/syncStamps.js";
import { withoutQueuedDeletes } from "./lib/pushDiff.js";
import { assignmentAttachmentOps } from "./lib/childDeletes.js";
import { setHeldDeleteUser, onHeldDelete, heldDeleteOffer, undoHeldDelete, pauseHeldDelete, resumeHeldDelete, heldDeleteItems, replayHeldDelete } from "./lib/heldDelete.js";
import { pastSessionDraft } from "./lib/pastSession.js";
import { isOpenPlan, nextPlanStartAt, nextPlanSoon, planSaveSteps, planToOffer } from "./lib/planRun.js";
import { timerPlanId } from "./lib/timerSnapshot.js";
import { onUndoOffer, pausableTimeout, UNDO_MS } from "./lib/doneList.js";
import UndoBar, { UndoText } from "./lib/UndoBar.jsx";
import "./styles/notebook.css";
import ActionsView from "./features/actions/ActionsView.jsx";
import { daysUntil } from "./lib/deadlines.js";
import { desktop } from "./lib/desktop.js";
import { INITIAL, reducer, newSyncId } from "./lib/appReducer.js";
// Cascade order preserved from the old css+css2+css3+css4+cssOnboard concat.
import './styles/base.css';
/* Load order is load-bearing. base.css declares the free light palette on
   bare :root; modes.css scopes the two free dark palettes on [data-mode];
   themes.css scopes the two paid palettes on [data-theme]. All three are
   (0,1,0) or looser, so the LAST matching one wins — which is why a paid
   theme applied over a remembered dark preference resolves to the paid theme
   and not a hybrid. See the header comment in modes.css. */
import './styles/modes.css';
import './styles/themes.css';
import './styles/forms.css';
import './styles/cards.css';
import './styles/onboarding.css';
// v1.9 Item 14a — imported at the shell so the print rules apply to every
// screen, not only the ones that offer a print button.
import './styles/print.css';
import './styles/desktop.css';
import { COURSE_COLORS } from "./lib/courseColors.js";
import { NotebookPen, CalendarDays, Award, Timer, PanelLeftClose, PanelLeftOpen, BookOpen, Plus } from "lucide-react";
import { checkForDesktopUpdate, runDesktopUpdateAction, useDesktopUpdate } from "./lib/desktopUpdate.js";
import { AccountAvatar } from "./lib/avatar.jsx";
import { useShellTier, useSidebarRail, readTier } from "./lib/useShell.js";
import { rehydrateState } from "./app/rehydrate.js";
import { useFocusChip, useFocusActions, useFocusTile } from "./app/useFocusChip.js";
import { useTimerTick } from "./app/useTimerTick.js";
import { backStep, runBackLayers } from "./lib/backNav.js";
import { usePersistState } from "./app/usePersistState.js";
import { useGradeScaleSync } from "./app/useGradeScaleSync.js";
import { useReminders } from "./app/useReminders.js";
import { useWidgets } from "./app/useWidgets.js";
import { useOutboxTriggers, useReminderActions, useFocusEndAlarm, useDeepLinks } from "./app/useAppEvents.js";
import { useNoteSync } from "./app/useNoteSync.js";
import { useCloudPushers } from "./app/useCloudPushers.js";
import { quietly, onBackgroundLoadFailed } from "./lib/staleChunkReload.js";

// v1.17 (limecore#13): every feature view is its own chunk, loaded the first
// time its tab is opened. Every launch opens on Today (`rehydrateState` resets
// `view` to "actions"), so ActionsView is the only view imported statically.
//
// v1.21 (StudyDesk#224) — the plan list, the course pane, the course modals and
// the save-session sheet left the startup chunk too: none of them is on first
// paint. The startup bundle was at 705.8 of 706 KiB; the budget went down with
// this change instead of up.
//
// v1.21.1 (limecore#102): `dataRights.js` left the startup chunk too. It is the
// export behind StorageAlert and the crash screen, and an escape hatch must not
// depend on a chunk load succeeding at the moment it is needed, so it is
// fetched with the save sheet once launch settles (below); the module cache
// then holds it.
const loadDataRights = () => import("./lib/dataRights.js");
// StudyDesk#341: StorageAlert left the startup chunk too (its sizes are now
// formatted per language, which pushed startup over budget). It is rendered
// from the first frame, so React requests it right after launch and the module
// cache holds it before any write can fail; it renders nothing until one does.
const StorageAlert = lazy(() => import("./features/settings/StorageAlert.jsx"));
const PlanView = lazy(() => import("./features/plan/PlanView.jsx"));
const CourseOrderSheet = lazy(() => import("./features/plan/CourseOrderSheet.jsx"));
const ArchivedSheet = lazy(() => import("./features/plan/ArchivedSheet.jsx"));
const CourseDetailView = lazy(() => import("./features/plan/CourseDetailView.jsx"));
// One import call for both (a second costs the startup bundle ~90 bytes).
const courseModals = () => import("./features/plan/CourseModals.jsx");
// StudyDesk#381: the assignment and exam forms are one chunk (PlanForms.jsx).
const planForms = () => import("./features/plan/PlanForms.jsx");
const AddAsgnModal = lazy(() => planForms().then((m) => ({ default: m.AssignmentForm })));
const EditCourseModal = lazy(() => courseModals().then((m) => ({ default: m.EditCourseModal })));
const AddCourseModal = lazy(() => courseModals().then((m) => ({ default: m.AddCourseModal })));
// The save sheet is what keeps a finished focus round, so it is fetched when the
// app goes idle after launch rather than at the moment a round ends: a failed
// fetch then (a web deploy mid-session) must not cost the round.
const loadSaveSessionSheet = () => import("./features/sessions/SaveSessionSheet.jsx");
const SaveSessionSheet = lazy(loadSaveSessionSheet);
// v1.21 (StudyDesk#205 paid for its startup bytes here) — the F-Droid note
// renders nothing until a check it runs 4 s after mount finds a newer build,
// so its code, and lib/fdroidUpdate.js behind it, need not be in the startup
// chunk.
// v1.21.1 (limecore#87): it also mounts the one-time opt-in question.
const FdroidUpdateNote = lazy(() => import("./features/update/FdroidUpdateNote.jsx"));
// StudyDesk#260 — "StudyDesk is on your computer too", once per account.
const ComputerAppsNote = lazy(() => import("./features/update/ComputerAppsNote.jsx"));
// limecore#136 (v1.23): the cancel banner for a scheduled account deletion.
const CalendarFeeds = lazy(() => import("./features/settings/CalendarFeeds.jsx"));
const PendingDeletionBanner = lazy(() => import("./features/account/PendingDeletionBanner.jsx"));
const GradesView = lazy(() => import("./features/grades/GradesView.jsx"));
const SessionsView = lazy(() => import("./features/sessions/SessionsView.jsx"));
const NotebookView = lazy(() => import("./features/notebook/NotebookView.jsx"));
const TimerView = lazy(() => import("./features/timer/TimerView.jsx"));
// v1.20 — the sign-in and set-password screens load on demand: a signed-in
// launch (most of them) never shows either, and AuthGate alone was the
// largest file in the startup chunk (StudyDesk#156, #159 made room this way).
const AuthGate = lazy(() => import("./features/auth/AuthGate.jsx"));
const SetPasswordScreen = lazy(() => import("./features/auth/SetPasswordScreen.jsx"));
// v1.19 (#185) — only rendered when a block is offered, so not at launch.
const PlanStartSheet = lazy(() => import("./features/timer/PlanStartSheet.jsx"));
const StatsView = lazy(() => import("./features/stats/StatsView.jsx"));
const CalendarView = lazy(() => import("./features/calendar/CalendarView.jsx"));
const AnalyticsView = lazy(() => import("./features/analytics/AnalyticsView.jsx"));
const TimetableView = lazy(() => import("./features/timetable/TimetableView.jsx"));
const SettingsView = lazy(() => import("./features/settings/SettingsView.jsx"));
// v1.19 (#158) — on demand: its repeat brings planRepeat.js and timetable.js.
const AddExamModal = lazy(planForms);
// v1.17 (limecore#12): only a first run ever shows onboarding.
// Progress counters refresh on demand (two call sites, one import).
const refreshCounters = () => import("./lib/counterStore.js").then((m) => m.refreshCounters());
const OnboardingView = lazy(() => import("./features/onboarding/OnboardingView.jsx"));
// v1.20 (limecore#71): almost every launch never shows it.
const ReportPromptCard = lazy(() => import("./features/settings/ReportPromptCard.jsx"));
// v1.22 (limecore#126): the referral question and the policy-update note are
// one-off cards over a screen that is already up, so they load on demand too.
const ReferralPrompt = lazy(() => import("./features/referral/ReferralPrompt.jsx"));
const PolicyUpdatedNote = lazy(() => import("./features/errors/PolicyUpdatedNote.jsx"));

// ── Root App ──────────────────────────────────────────────────────────────────
export default function App() {
  const [state, dispatch] = useReducer(reducer, INITIAL, rehydrateState);
  const { t } = useTranslation();

  // StudyDesk#224 — warm the save sheet's chunk once launch has settled (see
  // `loadSaveSessionSheet` above). A failure here is harmless: the lazy
  // component retries the import when it is first rendered.
  useEffect(() => {
    const warm = () => { loadSaveSessionSheet().catch(() => {}); loadDataRights().catch(() => {}); };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(warm, { timeout: 5000 });
      return () => window.cancelIdleCallback?.(id);
    }
    const id = setTimeout(warm, 3000);
    return () => clearTimeout(id);
  }, []);

  // ── Auth session — DECLARED FIRST, DELIBERATELY ────────────────────────────
  //
  // `session` is read by dependency arrays scattered through this component,
  // and a dependency array is evaluated DURING RENDER. A `const` is in its
  // temporal dead zone until its own line runs, so any `[..., session]` above
  // this point throws `ReferenceError: Cannot access 'session' before
  // initialization` on the very first render. React unwinds, nothing is
  // committed into `#root`, and the user gets a blank page in the app's cream
  // ground — no crash, no console output in a release build, nothing.
  //
  // THIS HAS NOW SHIPPED TWICE. v1.10 hit it with the account-onboarding
  // effect; the fix then was a comment telling the next author to keep their
  // effect below the declaration. v1.13's notebook work added four more
  // `session` readers above it — the debounced note-push effect, its flush,
  // the note delete, and the export callback — and blanked the app again, this
  // time only discovered by installing a signed APK on a physical phone and
  // dumping the view hierarchy to find `#root` present with zero children.
  //
  // "Remember to declare your effect below this line" is not a fix, because it
  // asks every future author to know about a bug they have never seen. Hoisting
  // the declaration to the top of the component is: there is no longer anywhere
  // above it to put an effect. Keep it here.
  //
  // Why nothing caught it: `npm run build` succeeds (this is valid JS, the
  // error is at runtime), eslint's react-hooks rules do not model TDZ, and
  // `npm run dev` does not reproduce it — the dev server's unbundled ESM
  // evaluates the module differently from the production chunk. Only a
  // production build, actually loaded in a browser, shows it. That is what
  // `npm run check:boot` now does, and it runs in CI.
  //
  // undefined = auth still resolving · null = signed out · object = signed in.
  const [session, setSession] = useState(undefined);
  // StudyDesk#75 — for callbacks memoised with [] (onboarding) that must still
  // know whether a push can be queued. Written in an effect, like stateRef.
  const sessionRef = useRef(session);
  useEffect(() => { sessionRef.current = session; });
  // v1.1 — guest mode flag. When `session === null` AND `guest === true`, the
  // app renders normally with cloud sync disabled (Supabase realtime + outbox
  // are already session-gated, so this is a pure UI bypass — no other code
  // changes needed). When the user signs in or signs out, the flag is cleared.
  const [guest, setGuest] = useState(() => isGuestMode());
  // #52 — a password-recovery session is a session, so without this flag the
  // gate below would open the whole app the moment the user proved they own the
  // mailbox, leaving the password they came to change still unknown: in on this
  // device, locked out on the next. Declared HERE, with the other gate state,
  // because the TDZ incident this app shipped twice came from exactly this kind
  // of binding being read by an effect above its declaration.
  const [recoveryPending, setRecoveryPending] = useState(() => isRecoveryPending());
  useEffect(() => subscribeRecovery(() => setRecoveryPending(isRecoveryPending())), []);

  const [onboarded, setOnboarded] = useState(() => {
    try { return localStorage.getItem("studydesk-onboarded") === "1"; } catch { return false; }
  });
  // v1.10 - ask the ACCOUNT whether onboarding is already done, not just this
  // device. The effect that does the asking lives further down, immediately
  // after `session` is declared -- it reads `session`, and a dependency array
  // is evaluated during render, so up here it referenced the binding before
  // its useState had run.
  const [onboardChecked, setOnboardChecked] = useState(false);
  usePersistState(state);
  // v1.22 (limecore#122): AI runs only on the user's own key. An install that
  // was switched on for the old server path, or whose key is gone, is off.
  const aiOn = state.aiEnabled;
  useEffect(() => {
    if (!aiOn) return;
    let live = true;
    void getAiKey().then((k) => { if (live && !k) dispatch({ type: "SET_AI_ENABLED", on: false }); });
    return () => { live = false; };
  }, [aiOn]);

  useReminders({ onboarded, state, t });

  useWidgets({ state, t, dispatch });

  // ── Sync bookkeeping shared by the effects below (StudyDesk#72) ─────────
  // Declared up here, ahead of the first effect that names them: hook
  // dependency arrays are read during render, so a later `const` would be in
  // its temporal dead zone (scripts/check-dep-tdz.mjs).
  //
  // `pulledOnce` — the first pull of this session has settled, as state, for
  // effects that must RE-RUN when it flips rather than merely read it (the
  // note autosave). `pulledOnceRef` below is the same fact for the reconciler.
  const [pulledOnce, setPulledOnce] = useState(false);
  // What the last pull said about each row the effects below push unprompted.
  // Written BEFORE `MERGE_REMOTE` is dispatched, so the effects that re-run on
  // the merged state already see it. See src/lib/syncStamps.js.
  const remoteStampsRef = useRef(null);
  // A throttled "pull now", set by the sync effect while a session exists
  // and called when the user comes back to the window.
  const requestPullRef = useRef(null);

  useOutboxTriggers(requestPullRef);

  // v1.19 (#185) — a scheduled block's start sheet. Held as an id, so the row
  // is read from state and an edit or a sync shows through. Declared here
  // because a tapped block reminder opens it (useReminderActions below).
  const [planOffer, setPlanOffer] = useState(null);
  const [timerStartReq, setTimerStartReq] = useState(null);
  const openPlanStart = useCallback((planId) => { if (planId) setPlanOffer(planId); }, []);

  useReminderActions(dispatch, openPlanStart);
  useFocusEndAlarm();
  // Notifications are only scheduled after onboarding completes — never on first open
  const handleOnboardingComplete = useCallback((courseData, opts = {}) => {
    if (courseData) {
      // StudyDesk#75 — this was the one course-creation path that never queued
      // its push. Onboarding runs signed in, so the course stayed local-only
      // while the user's first assignments, grades and notes on it failed the
      // server's foreign key and were quarantined. The id is minted here so the
      // local row and the queued push agree on it.
      const id = newSyncId();
      dispatch({type:"ADD_COURSE", id, name:courseData.name, color:courseData.color});
      if (sessionRef.current) outbox.enqueue("upsert_subject", { id, name: courseData.name, color: courseData.color });
      // StudyDesk#569: its first deadline. Pushed by useCloudPushers after
      // this render, so always behind the course in the queue.
      if (opts.deadline) dispatch({ ...opts.deadline, courseId: id });
    }
    // Off on Android, where Next Up asks about reminders (StudyDesk#569).
    dispatch({type:"SET_NOTIF_ENABLED", on: opts.notifications !== false});
    try { localStorage.setItem("studydesk-onboarded","1"); } catch {}
    void markOnboardedCloud();
    setOnboarded(true);
    // Notifications scheduled via useEffect watching onboarded — avoids stale closure (#21)
  }, []);

  const [flash, setFlash] = useState(null);
  // v1.19 (#87) — "Marked done · Undo" for a few seconds after any tick, so a
  // misclick never needs the Done list. See lib/doneList.js.
  const [undoOffer, setUndoOffer] = useState(null);
  useEffect(() => onUndoOffer(setUndoOffer), []);
  // StudyDesk#267 — "Deleted · Undo" while a one-tap delete waits to be pushed.
  const [heldDel, setHeldDel] = useState(null);
  useEffect(() => onHeldDelete(() => setHeldDel(heldDeleteOffer())), []);
  // The windows of the tick and auto-save bars, so the bar can hold them.
  const offerTimer = useRef(null);
  const autoTimer = useRef(null);
  const holdTimer = (ref) => (on) => ref.current?.[on ? "pause" : "resume"]();
  useEffect(() => {
    if (!undoOffer) return undefined;
    const timer = pausableTimeout(() => setUndoOffer(null), UNDO_MS);
    offerTimer.current = timer;
    return timer.cancel;
  }, [undoOffer]);
  const [showAddCourse, setShowAddCourse] = useState(false);
  const [showCourseOrder, setShowCourseOrder] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const openArchived = useCallback(() => setShowArchived(true), []);
  const closeArchived = useCallback(() => setShowArchived(false), []);
  // StudyDesk#528: the open Settings page, for the top bar on a phone.
  const [settingsPage, setSettingsPage] = useState(null);
  const [editingCourse, setEditingCourse] = useState(null);
  const [showAddAsgn, setShowAddAsgn] = useState(false);
  const [showAddExam, setShowAddExam] = useState(false);
  const [newCourseColor, setNewCourseColor] = useState(COURSE_COLORS[0]);
  const showFlash = useCallback((msg) => { setFlash(msg); setTimeout(()=>setFlash(null),2200); }, []);
  // StudyDesk#482: part of the app did not load; syncing waits for a reload.
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => onBackgroundLoadFailed(() => setLoadFailed(true)), []);
  // v1.18.2: the grade scale follows the account, so NCC can read it.
  // (Below showFlash: a refused save is shown, StudyDesk#233.)
  useGradeScaleSync(state, dispatch, recoveryPending ? undefined : session?.user?.id, showFlash, t);

  const { onDeleteNote } = useNoteSync({ state, session, pulledOnce, remoteStampsRef, dispatch });
  // StudyDesk#259: the live chip / Now Bar for every running focus timer.
  useFocusChip(state.focusChip, t);
  useTimerTick();

  // v1.13 Item 1a — the escape hatch offered by StorageAlert.
  //
  // Reads from `state`, which is IN MEMORY and still correct, rather than
  // from localStorage, which is the thing that just failed. That is the whole
  // point of the button: it is the one action that does not depend on
  // anything currently broken. `downloadExport` builds a blob and hands it to
  // the browser, touching no persistent storage on the way.
  const onExportFromAlert = useCallback(async () => {
    try {
      const { downloadExport } = await loadDataRights();
      const name = await downloadExport(state, session);
      if (name) showFlash(t('settings.exportDone', { name }));
    } catch (e) {
      showFlash(t('settings.exportFailed', { msg: e.message }));
    }
  }, [state, session, showFlash, t]);

  // ── Auth session ─────────────────────────────────────────────────────────────
  // `session` and `guest` are DECLARED AT THE TOP of this component, with the
  // other state, not here. See the block comment there — it is the reason.

  // v1.10 - the account-level onboarding check. Declared HERE, below `session`,
  // rather than beside the `onboardChecked` state it drives: the dependency
  // array `[session]` is evaluated on every render, so with this block above
  // `const [session, ...] = useState(...)` it read `session` inside its
  // temporal dead zone and threw "Cannot access 'session' before
  // initialization", blanking the app on first paint.
  //
  // That failure was invisible to `npm run build` and to eslint, and did not
  // reproduce under `npm run dev` -- only a production preview of the built
  // bundle showed it. Keep this effect below the declaration.
  //
  // Gated so a signed-in user never sees a frame of the wizard before the
  // answer lands; a guest or signed-out user resolves immediately, because
  // there is no account to ask.
  useEffect(() => {
    if (session === undefined) return;   // auth still resolving
    if (!session) { setOnboardChecked(true); return; }
    let cancelled = false;
    setOnboardChecked(false);
    // v1.18.1 (StudyDesk#142): offline on a stored session, this check waits
    // on the same ~50 s token refresh, and until it answers neither the
    // wizard nor the app renders. Stop waiting after a few seconds; a late
    // "already onboarded" still lands.
    const giveUp = setTimeout(() => { if (!cancelled) setOnboardChecked(true); }, 5000);
    hydrateOnboardedFromCloud().then((done) => {
      clearTimeout(giveUp);
      if (cancelled) return;
      if (done) setOnboarded(true);
      setOnboardChecked(true);
    });
    return () => { cancelled = true; clearTimeout(giveUp); };
  }, [session]);
  // v1.18.1 (StudyDesk#161): shown when a different account's sign-in
  // cleared the previous account's data. A banner the user closes, not a
  // 2-second flash: it reports data removed, it is a long sentence, and a
  // recovery link opens the set-password screen first, where no flash is
  // drawn. The session effect below subscribes once, so it reaches the
  // current language through the ref.
  const [accountNotice, setAccountNotice] = useState(null);
  const otherAccountNoticeRef = useRef(null);
  useEffect(() => {
    otherAccountNoticeRef.current = (unsent) => setAccountNotice(otherAccountClearedMessage(t, unsent));
  });
  // v1.18.1 (StudyDesk#169): this tab was reloaded because another tab
  // changed the account; say so once, in the same banner.
  useEffect(() => {
    if (takeStaleReloadNotice()) setAccountNotice(t('settings.otherTabReloaded'));
  // Mount only: the flag is taken once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // v1.18.1 (limecore#59 §1): one place every session passes through. When
    // it belongs to a different account than the local data, that data (and
    // the outbox) is wiped BEFORE the pull and the reconciler see the new
    // session; otherwise the second account would see the first account's
    // courses, grades and notes, and upload its unsynced rows as its own.
    const applySession = (s, event) => {
      // v1.18.1 (StudyDesk#169): another tab wiped the local data (a
      // different account signed in there, or a sign-out), so what this tab
      // holds in memory is the previous account's. claimForUser cannot see
      // it: the other tab already wrote the new owner. Wiping from here would
      // also remove what that tab has since written for the new account, so
      // this tab starts again from storage instead. Writes from it are
      // already refused (isPageStale in localStore, outbox and sync), and the
      // session is not applied, so no pull, reconcile or push runs for it.
      if (isPageStale()) {
        reloadStalePage();
        return;
      }
      if (claimForUser(s?.user?.id)) {
        console.warn("[studydesk] a different account signed in; clearing the previous account's local data");
        // v1.18.1 (StudyDesk#161): and say so, with what never synced. The
        // only trace used to be the console line above. Note edits still in
        // their debounce are queued first, so they are counted, and so their
        // timers cannot fire after the wipe and send the previous account's
        // note up under this one.
        requestNoteFlush();
        const unsent = outbox.getStatus().pending;
        wipeAccountLocalData();
        dispatch({ type: "RESET_AFTER_SIGNOUT" });
        otherAccountNoticeRef.current?.(unsent);
      }
      setSession(s);
      // v1.22 (limecore#126): loaded on demand. The stamp was already deferred
      // off the auth callback (see originMarker.js), and it is fire-and-forget.
      if (s?.user) void import("./lib/originMarker.js").then((m) => m.scheduleOriginStamp(s.user), () => {});
      // v1.1 — any successful sign-in clears guestMode so the user resumes
      // normal session-based flow. Without this, a user who signed out
      // (which sets guestMode=true to prevent next-launch auto-inherit
      // undoing the sign-out) and later signs back in would keep
      // guestMode=true. The gate would still work (session wins), but if
      // the session expired the next cold start would silently land them
      // in guest mode rather than attempting auto-inherit. Centralizing
      // the clear here means every sign-in path (Nexus inherit, Google,
      // email, restored session) converges to the same state.
      if (event === "SIGNED_IN") {
        setGuestMode(false);
        window.dispatchEvent(new CustomEvent("studydesk:guest-mode-changed"));
      }
    };

    // v1.1 — auto-inherit from NCC on cold start when no local session.
    //
    // Why: Supabase rotates refresh_tokens on every refresh. NCC and
    // StudyDesk share ONE logical session via the SSO bundle but each
    // app's supabase client persists its own copy. When NCC's background
    // auto-refresh rotates the token, StudyDesk's stored refresh_token
    // becomes stale; its next refresh attempt fails; onAuthStateChange
    // fires SIGNED_OUT. Symptom: every cold start lands the user on
    // AuthGate needing to tap Continue with Nexus again.
    //
    // Fix: when there is no session, probe NCC's ContentProvider and
    // silently inherit. As long as NCC is signed in, this re-syncs
    // StudyDesk to the latest published bundle without user-visible
    // re-auth. Guest mode and the web platform short-circuit this path.
    // v1.18.1 (limecore#59 §1): only the account that owns this device's
    // data is inherited silently; another one waits for the user on AuthGate.
    const inherit = async () => {
      if (isGuestMode() || !Capacitor.isNativePlatform()) return null;
      try {
        // v1.22 (limecore#126): loaded here, not at startup. A signed-out launch
        // shows AuthGate next, which imports the same module, so this costs no
        // extra chunk; a failed load lands in the catch like a failed probe.
        const { inheritFromNexus } = await import("./lib/suiteSso.js");
        // limecore#113: a guest choice or a sign-in made while this ran wins.
        const shouldAbort = async () => isGuestMode() || !!(await supabase.auth.getSession()).data.session;
        const result = await inheritFromNexus({ onlyUserId: readOwner() || undefined, shouldAbort });
        if (result.ok) return (await supabase.auth.getSession()).data.session;
      } catch (e) {
        console.warn("[studydesk] auto-inherit on init failed:", e);
      }
      return null;
    };

    // v1.18.1 (StudyDesk#142): see src/lib/sessionBoot.js.
    const boot = startSessionBoot({ auth: supabase.auth, readStoredSession, inherit, apply: applySession });
    // v1.18.1 (StudyDesk#169): told the moment another tab wipes the data.
    // The reload waits for this tab's next auth event (the other tab's
    // sign-in or sign-out, which auth-js relays), so it starts on the new
    // session rather than the one a sign-out is still removing. A fallback
    // covers a sign-out that could not reach the server, which relays
    // nothing; until then this tab writes nothing.
    let staleFallback = 0;
    const unwatchStale = watchPageStale(() => {
      staleFallback = setTimeout(reloadStalePage, STALE_RELOAD_FALLBACK_MS);
    });
    // A sign-out that could not reach the server (SettingsView) removes the
    // stored session itself; auth-js then emits nothing, so it says so here.
    // Held until SettingsView reports the signOut call settled, so a refresh
    // still in flight cannot sign the user back in meanwhile.
    const onLocalSignOut = () => { boot.holdSignedOut(true); setSession(null); };
    const onSignOutSettled = () => boot.holdSignedOut(false);
    window.addEventListener("studydesk:signed-out-local", onLocalSignOut);
    window.addEventListener("studydesk:sign-out-settled", onSignOutSettled);
    return () => {
      boot.cancel();
      unwatchStale();
      clearTimeout(staleFallback);
      window.removeEventListener("studydesk:signed-out-local", onLocalSignOut);
      window.removeEventListener("studydesk:sign-out-settled", onSignOutSettled);
    };
  }, []);
  // Listen for guest-mode flag changes triggered by AuthGate (set) or the
  // sign-out path below (clear). localStorage doesn't emit change events
  // within the same tab, so we use a CustomEvent contract on `window`.
  useEffect(() => {
    const onChange = () => setGuest(isGuestMode());
    window.addEventListener("studydesk:guest-mode-changed", onChange);
    return () => window.removeEventListener("studydesk:guest-mode-changed", onChange);
  }, []);

  // v1.7 — true once the first pull of this session has settled. The push
  // reconciler below stays disarmed until then.
  const pulledOnceRef = useRef(false);

  // The pull effect below deliberately re-subscribes only when the user id
  // changes, so its closure holds a stale `state`. The reconcile needs the
  // CURRENT local rows to diff against what the pull returned — hence a ref.
  // Written in an effect rather than during render: refs must not be mutated
  // while rendering, and this commits before any pull callback can resolve.
  // v1.12 Item 9 — the topbar avatar must show what the user actually chose,
  // not just their initials. Re-resolves on any profile edit.
  const accountAvatar = useAccountAvatar(session);

  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; });
  // StudyDesk#154: an exam's planned blocks, when the exam or its course goes.
  const confirm = useConfirm();
  const examBlocks = useCallback((what, change) => import("./features/plan/examBlocks.js")
    .then((m) => m[what]({ confirm, t, dispatch, getState: () => stateRef.current }, change)), [confirm, t]);

  // ── Sync: initial pull + Realtime, gated on sign-in ─────────────────────────
  useEffect(() => {
    // No session: the previous user's effect cleanup has already stopped live
    // sync, and loading the engine just to stop it would be wasted bytes.
    // StudyDesk#267: whose outbox a held delete may be queued into.
    setHeldDeleteUser(session?.user?.id ?? null);
    // #52: nor before a reset's new password is set. Nothing is pulled or
    // uploaded behind that screen, so "Sign out instead" leaves nothing here.
    if (!session || recoveryPending) {
      pulledOnceRef.current = false;
      setPulledOnce(false);
      remoteStampsRef.current = null;
      requestPullRef.current = null;
      return;
    }
    // v1.18.1 (StudyDesk#161): a new user id starts from nothing. This effect
    // re-runs only when the user id changes, and the reset used to happen only
    // on sign-out, so switching straight from one account to another (a
    // recovery or magic link opened while signed in) kept the first
    // account's "pulled" flag and pull stamps until the new pull settled.
    pulledOnceRef.current = false;
    setPulledOnce(false);
    remoteStampsRef.current = null;
    // StudyDesk#254: queue an automatic save a run that died left held.
    replayHeld(session.user.id, outbox.enqueue);
    // StudyDesk#267: a one-tap delete a run that died left held.
    replayHeldDelete(session.user.id, outbox.enqueue);
    let cancelled = false;
    let lastPullAt = NaN;
    // v1.20 (#202) — Focus Sync, loaded with the live-sync engine below.
    let focus = null;
    const doPull = async () => {
      lastPullAt = Date.now();
      // The shared timer is one small row; every full pull (launch, return,
      // a live channel rejoining) reads it too.
      void focus?.refreshFocusSync();
      // v1.20 (#156): progress counters live outside the reducer; their store
      // loads on demand, so this costs nothing until counters are in use.
      if (localStorage.getItem("sd-counters")) void refreshCounters();
      // v1.22 (limecore#126): the reconciler loads on demand. The import starts
      // with the pull and is awaited before the merge, so everything from the
      // merge to the reconcile below still runs in one synchronous step, against
      // the pre-merge state. A failed load (only possible on the web, after a
      // deploy) skips this one reconcile; the next pull runs it.
      const reconcileLoad = quietly(() => import("./lib/reconcile.js")).catch((e) => {
        console.warn("[StudyDesk] reconcile failed to load:", e);
        return null;
      });
      try {
        // StudyDesk#232: a row deleted here whose delete is still queued must
        // not come back with the server's live copy.
        const sync = await quietly(() => import("./lib/sync.js"));
        const pulled = await sync.pullAllStudyData();
        const reconcile = await reconcileLoad;
        // StudyDesk#496: before the filter below, which hides these rows.
        const keptCourses = cancelled ? null : reconcile?.repairCourseless(stateRef.current, pulled, outbox, dispatch);
        if (keptCourses?.length) setAccountNotice(t('av.flash.courseKept', { course: keptCourses.join(', ') }));
        const remote = withoutQueuedDeletes(pulled, [...outbox.queuedItems(), ...heldDeleteItems()]);
        // StudyDesk#72 — stamps first, merge second. The merge re-runs the
        // push effects, and they must already know which rows are just the
        // server's own copy coming back.
        if (!cancelled) remoteStampsRef.current = stampsFromPull(remote);
        if (!cancelled) dispatch({ type: "MERGE_REMOTE", remote });
        // v1.12 Item 1 (#38) — repair rows that never reached the server.
        // Every enqueue site is gated on `session`, so anything written while
        // the session was null (every cold start; and for hours a day under
        // `SESS-1`) was dropped rather than queued, with no path back. Diffing
        // local against the pull is what finds them; `outbox.drain`'s
        // dependency ranking is what lets a rescued course push before the
        // exams that have been failing on its foreign key.
        //
        // Runs against the PRE-merge local state on purpose: the merge only
        // adds remote rows, and local-only is precisely what we are looking
        // for. Cheap when there is nothing to do — two set builds and a walk.
        if (!cancelled && reconcile) {
          const queued = reconcile.reconcileUnsynced(stateRef.current, remote, outbox, { userId: session.user?.id });
          if (queued) console.warn(`[StudyDesk] reconcile: re-queued ${queued} unsynced row(s)`);
        }
      } catch (e) {
        console.error("[StudyDesk] pull failed:", e);
      } finally {
        // v1.7 — arm the push reconciler on SETTLE, not on success. If the pull
        // failed we still want later local edits to sync; blocking on a healthy
        // pull would mean one flaky launch silently stops pushing for the whole
        // session. LWW plus the outbox already handle a stale starting point.
        if (!cancelled) {
          pulledOnceRef.current = true;
          setPulledOnce(true);
        }
      }
    };
    // StudyDesk#72 — the launch pull used to be the only one. Realtime was
    // meant to cover the rest, and its channel has delivered nothing since
    // v1.7 (Limekana/limecore#24), so an open tab or a resumed app showed the
    // data it launched with until it was restarted. Coming back to the window
    // now pulls, throttled, since that is when a user looks for the change
    // they just made on their other device.
    requestPullRef.current = () => {
      if (cancelled || !shouldPull(lastPullAt, Date.now())) return;
      void doPull();
    };
    // v1.20 (StudyDesk#201) — a live-sync hint or a postgres_changes event
    // names its table, so only that table is pulled. Two things the full pull
    // does are deliberately left out: the unsynced-row reconcile, which would
    // read every table this pull did not carry as missing from the server,
    // and replacing the stamps wholesale (mergeStamps keeps the other kinds).
    // Before the launch pull settles there is nothing to fold into; that pull
    // is already bringing these rows.
    const doPullTables = async (named) => {
      // `focus_timers` is not part of the study data: Focus Sync reads it.
      // A literal, so this file does not pull lib/focusTimer.js into startup.
      if (named.includes("focus_timers")) void focus?.refreshFocusSync();
      // v1.20 (#156): the counters' own store, likewise.
      if (named.includes("progress_counters") || named.includes("progress_counter_days")) {
        void refreshCounters();
      }
      const tables = named.filter((t) => t !== "focus_timers" && t !== "progress_counters" && t !== "progress_counter_days");
      if (tables.length === 0 || !pulledOnceRef.current) return;
      try {
        const sync = await quietly(() => import("./lib/sync.js"));
        const remote = withoutQueuedDeletes(await sync.pullStudyTables(tables), [...outbox.queuedItems(), ...heldDeleteItems()]);
        if (cancelled) return;
        remoteStampsRef.current = mergeStamps(remoteStampsRef.current, remote);
        dispatch({ type: "MERGE_REMOTE", remote });
      } catch (e) {
        console.error("[StudyDesk] table pull failed:", e);
      }
    };
    doPull();
    // The live-sync engine loads on demand (StudyDesk#201): it is only ever
    // needed signed in, and never for the first paint.
    let live = null;
    let stopHints = () => {};
    void Promise.all([quietly(() => import("./lib/liveSync.js")), quietly(() => import("./lib/focusSync.js"))]).then(([m, f]) => {
      if (cancelled) return;
      live = m;
      focus = f;
      m.startRealtime(doPull, session.user?.id, { onTables: doPullTables });
      stopHints = outbox.onPushed((tables) => m.announceChanged(tables));
      f.startFocusSync({ userId: session.user?.id, announce: m.announceChanged });
    }).catch((e) => console.error("[StudyDesk] live sync failed to load:", e));
    return () => { cancelled = true; requestPullRef.current = null; stopHints(); live?.stopRealtime(); focus?.stopFocusSync(); };
  // Only re-subscribe when the signed-in user id changes — not on every
  // session refresh (token refresh shouldn't tear down Realtime).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id, recoveryPending]);

  // ── Save-session sheet (raised when timer's focus phase ends) ───────────────
  const [pendingSession, setPendingSession] = useState(null); // { durationMinutes, task, startedAt, planId? } | null

  // v1.19 (#185) / v1.20 (#202) — what saving a round does, shared by the sheet
  // and the automatic save: a round from a scheduled block's run creates the
  // block's one session, or adds to it if an earlier round already did; a free
  // timer run is a plain ADD_SESSION. A timed block is saved under its run's
  // id, so the same block saved again (from another device) is the same row.
  const sessionSteps = (pending, save) => planSaveSteps({ save, planId: pending.planId || null, plans: state.plannedSessions, sessions: state.studySessions, newId: pending.runId || newSyncId() });

  // v1.21 (#205) — "Save sessions automatically". A finished focus round is
  // saved with its course, length, task and plan link, with no sheet. The
  // sheet stays one tap away (Edit) for notes and a focus rating, and Undo
  // takes it back. Both act within UNDO_MS, so the rows are written locally
  // now and the outbox ops wait out that window: undoing a session already
  // pushed would leave a tombstone under the run's id, and delete-wins on the
  // server would then refuse the Edit's re-save of that same id. A save cut
  // off inside the window (app killed) is still recovered by
  // reconcileUnsynced, which pushes any local session the server lacks.
  // Only the device that ended the run gets here (TimerView, #202).
  const [autoSaved, setAutoSaved] = useState(null); // { key, pending, steps, restore } | null
  const autoSaveSettled = useRef(new WeakSet());
  const lastAutoRound = useRef(null);
  // StudyDesk#273 — at the end of a timer round, the next block starting within
  // the hour (not the one just run), as one quiet line on the save sheet or the
  // auto-save bar: "Next: Physics · 16:00 · Start now".
  const nextBlockAfter = (payload) => {
    if (!payload.runId && !payload.completed) return null;
    const p = nextPlanSoon(state.plannedSessions, Date.now(), { excludeId: payload.planId || null });
    if (!p) return null;
    const c = p.subjectId ? state.courses[p.subjectId] : null;
    return { id: p.id, title: p.title || (c && !c.deletedAt ? c.name : null) || t('notif.planFallback'), time: fmtTime(p.startsAt) };
  };
  const onTimerComplete = (payload) => {
    const next = nextBlockAfter(payload);
    // Only a round the timer finished. Stop, Skip and Log a past session still
    // raise the sheet: someone is there and acting, and a cut-short length is
    // worth a look before it counts.
    if (!state.autoSaveSessions || !payload.completed) { setPendingSession(next ? { ...payload, next } : payload); return; }
    // One save per round. A completion can be reported twice (the tick's
    // state updater calls it, and React may run an updater twice), and the
    // second report differs (the first clears the run's start and id), so
    // the guard is time, not content: no real round ends within seconds of
    // another. Raising the sheet twice was harmless; saving twice is not.
    const now = Date.now();
    if (lastAutoRound.current && now - lastAutoRound.current < 3000) return;
    lastAutoRound.current = now;
    const steps = sessionSteps(payload, { subjectId: payload.subjectId || null, durationMinutes: payload.durationMinutes, notes: (payload.task || "").trim() || null, startedAt: payload.startedAt, focusRating: null, activity: payload.activity || null });
    const planId = steps.actions.find((a) => a.type === "RESOLVE_PLANNED")?.id || null;
    const restore = {
      type: "RESTORE_ROWS",
      sessionId: steps.sessionId || steps.actions[0].id,
      session: steps.kind === "extend" ? (state.studySessions || []).find((s) => s.id === steps.sessionId) : null,
      planId,
      plan: planId ? (state.plannedSessions || []).find((p) => p.id === planId) : null,
    };
    // A previous save still in its window is pushed now rather than dropped.
    if (autoSaved && !autoSaveSettled.current.has(autoSaved)) {
      autoSaveSettled.current.add(autoSaved);
      if (session) for (const [op, p] of autoSaved.steps.outbox) outbox.enqueue(op, p);
    }
    for (const a of steps.actions) dispatch(a);
    // StudyDesk#253 / #254: reconcile skips these ids, and the ops survive the
    // app dying inside the window (lib/autoSaveHold.js).
    hold(restore.sessionId, planId, session?.user?.id, steps.outbox);
    setAutoSaved({ key: Date.now(), pending: payload, steps, restore, next });
  };
  // StudyDesk#289 — Pause / +5 min / End from the focus chip. End raises the
  // save sheet with the block it finished, as the Timer screen's Stop does.
  useFocusActions((session) => onTimerComplete(session), () => startFocusFor({}));
  // limecore#127 — the focus Quick Settings tile follows the timer.
  useFocusTile(t);
  // Push when the window closes, or at once if the app is hidden first. Each
  // save is pushed (or undone) exactly once, however often this re-runs.
  useEffect(() => {
    if (!autoSaved) return undefined;
    const settled = autoSaveSettled.current;
    const flush = () => {
      if (settled.has(autoSaved)) return;
      settled.add(autoSaved);
      if (session) for (const [op, payload] of autoSaved.steps.outbox) outbox.enqueue(op, payload);
      release();
      setAutoSaved((cur) => (cur === autoSaved ? null : cur));
    };
    const timer = pausableTimeout(flush, UNDO_MS);
    autoTimer.current = timer;
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onHide);
    return () => { timer.cancel(); document.removeEventListener("visibilitychange", onHide); };
  }, [autoSaved, session]);
  const undoAutoSave = (thenEdit) => {
    const a = autoSaved;
    if (!a || autoSaveSettled.current.has(a)) return;
    autoSaveSettled.current.add(a);
    release();
    dispatch(a.restore);
    setAutoSaved(null);
    if (thenEdit) setPendingSession(a.pending);
  };
  // v1.3 — sub-tab within the Timer view (Timer / Log / Stats), so Log + Stats
  // don't need their own bottom-bar slots.
  const [timerSub, setTimerSub] = useState("timer");
  // v1.20 (#189) — the desktop glance widget opens this window at a view: in
  // the URL when it had to create the window, over IPC when it was open
  // already. The URL form is read once and dropped, so a reload starts plain.
  useEffect(() => {
    if (!desktop) return undefined;
    const go = (view) => {
      if (view !== "timer" && view !== "plan") return;
      if (view === "timer") setTimerSub("timer");
      dispatch({ type: "SET_VIEW", view });
    };
    try {
      const params = new URLSearchParams(window.location.search);
      const view = params.get("view");
      if (view) {
        go(view);
        params.delete("view");
        const rest = params.toString();
        window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
      }
    } catch { /* no history API: the view still applied */ }
    return desktop.onNavigate?.(go);
  }, []);
  // StudyDesk#114 — whether the Timer hub's notebook is showing a note (rather
  // than its list). On a phone the sub-tabs step aside while it is, so the note
  // gets the screen; NotebookView reports it and its "All notes" link is the
  // way back.
  const [noteOpen, setNoteOpen] = useState(false);
  // v1.9 Item 14a — sub-tab within Plan (List / Calendar), same shape as the
  // Timer hub above rather than a fifth bottom tab: the four-tab bar was sized
  // and tuned in v1.9 Item 6 against the longest label the app ships, and a
  // fifth slot would undo that on a 360px screen.
  //
  // `null` means "follow the tier" — the calendar is the point of a wide
  // screen, and the list is the better read on a phone. Once the user picks
  // one, their choice wins at every width. Same 'auto until you touch it'
  // semantics as the sidebar rail, so the two preferences behave alike.
  const [planSubPref, setPlanSubPref] = useState(() => {
    try {
      const v = localStorage.getItem("studydesk-plan-sub");
      // v1.10 adds "timetable". An unrecognised value falls back to null (=
      // follow the tier) rather than being written through, so a downgrade
      // leaves a working screen instead of an empty sub-tab.
      return v === "list" || v === "calendar" || v === "timetable" ? v : null;
    } catch { return null; }
  });
  // v1.9 Item 14a — Grades / Trends. Not tier-defaulted like the Plan sub-tab:
  // the grade list is the answer to "what did I get", which is what this screen
  // is opened for at every width; Trends is the follow-up question.
  const [gradesSub, setGradesSub] = useState("grades");
  const choosePlanSub = useCallback((v) => {
    try { localStorage.setItem("studydesk-plan-sub", v); } catch { /* private mode */ }
    setPlanSubPref(v);
  }, []);
  // Stale persisted nav: pre-v1.3 builds could have state.view === "log"/"stats"
  // (now removed as top-level views). Re-home them into the Timer hub so the
  // routed area never renders blank after upgrading.
  useEffect(() => {
    if (state.view === "log" || state.view === "stats") {
      setTimerSub(state.view);
      dispatch({ type: "SET_VIEW", view: "timer" });
    }
  }, [state.view]);

  useCloudPushers({ session, state, pulledOnce, remoteStampsRef, showFlash, t });

  // ── v1.19 (#185) — scheduled block → timer ────────────────────────────────
  // Blocks already offered (or snoozed) in this run of the app, so coming
  // back to the window does not raise the same sheet again.
  const offeredPlans = useRef(new Set());
  const snoozeTimers = useRef(new Map());
  const offerPlan = planOffer ? (state.plannedSessions || []).find((p) => p.id === planOffer && !p.deletedAt) : null;


  // With the app in front, a block's start time raises its sheet. Re-armed
  // whenever the plans change; checked again when the window comes back,
  // for a block that started in the last few minutes while it was away.
  useEffect(() => {
    if (!onboarded) return undefined;
    const plans = state.plannedSessions;
    let timer = null;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      const skip = new Set(offeredPlans.current);
      const running = timerPlanId();
      if (running) skip.add(running);
      const p = planToOffer(plans, Date.now(), { skip });
      if (!p) return;
      offeredPlans.current.add(p.id);
      setPlanOffer((cur) => cur || p.id);
    };
    const arm = () => {
      clearTimeout(timer);
      const next = nextPlanStartAt(plans, Date.now());
      // Capped so a far-off block is re-checked rather than trusted to a
      // day-long timeout, which a sleeping phone does not keep.
      if (next != null) timer = setTimeout(() => { check(); arm(); }, Math.min(next - Date.now() + 250, 60 * 60 * 1000));
    };
    const onVisible = () => { check(); arm(); };
    onVisible();
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [state.plannedSessions, onboarded]);

  useEffect(() => () => { for (const id of snoozeTimers.current.values()) clearTimeout(id); }, []);

  const startPlanRun = useCallback(() => {
    if (!offerPlan) return;
    const c = offerPlan.subjectId ? state.courses[offerPlan.subjectId] : null;
    setTimerStartReq({
      nonce: Date.now(),
      planId: offerPlan.id,
      subjectId: offerPlan.subjectId || '',
      minutes: offerPlan.durationMinutes,
      label: offerPlan.title || c?.name || '',
    });
    setTimerSub('timer');
    dispatch({ type: 'SET_VIEW', view: 'timer' });
    offeredPlans.current.add(offerPlan.id);
    setPlanOffer(null);
  }, [offerPlan, state.courses]);

  // StudyDesk#272 — one tap from a Next Up suggestion or an exam card to a
  // focus block for that course, the task prefilled. No plan, so the block
  // runs at the user's own length (TimerView uses customFocus when minutes is
  // null) and saves as an ordinary session.
  const startFocusFor = useCallback(({ subjectId, label }) => {
    setTimerStartReq({ nonce: Date.now(), planId: null, subjectId: subjectId || '', minutes: null, label: label || '' });
    setTimerSub('timer');
    dispatch({ type: 'SET_VIEW', view: 'timer' });
  }, []);

  // limecore#127 — deep links (launcher shortcuts, the other suite apps). A
  // link that arrives before the app can show it (signed out, onboarding,
  // still loading) waits, so sign-in comes first and the target after.
  const pendingLink = useRef(null);
  const [linkTick, setLinkTick] = useState(0);
  useDeepLinks((route) => { pendingLink.current = route; setLinkTick((n) => n + 1); });
  const linkReady = session !== undefined && (session !== null || guest) && onboarded;
  useEffect(() => {
    if (!linkReady || !pendingLink.current) return undefined;
    // Applied on the next tick: navigation is state, not part of this render.
    const id = setTimeout(() => {
      const r = pendingLink.current;
      pendingLink.current = null;
      if (!r) return;
      if (r.view === "today") dispatch({ type: "SET_VIEW", view: "actions" });
      else if (r.view === "timer") {
        if (r.startFocus) startFocusFor({});
        else { setTimerSub("timer"); dispatch({ type: "SET_VIEW", view: "timer" }); }
      } else if (r.view === "course" && state.courses[r.courseId] && !state.courses[r.courseId].deletedAt) {
        dispatch({ type: "SET_VIEW", view: "status", course: r.courseId });
      } else {
        dispatch({ type: "SET_VIEW", view: "plan" });
        if (r.addAssignment) setShowAddAsgn(true);
      }
    }, 0);
    return () => clearTimeout(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkReady, linkTick]);

  const snoozePlanOffer = useCallback(() => {
    if (!offerPlan) return;
    const id = offerPlan.id;
    offeredPlans.current.add(id);
    clearTimeout(snoozeTimers.current.get(id));
    snoozeTimers.current.set(id, setTimeout(() => {
      snoozeTimers.current.delete(id);
      setPlanOffer((cur) => cur || id);
    }, 5 * 60 * 1000));
    setPlanOffer(null);
  }, [offerPlan]);

  // Skip is the calendar's dismiss: the block is resolved as not done.
  const skipPlanOffer = useCallback(() => {
    if (!offerPlan) return;
    const p = offerPlan;
    const dismissedAt = new Date().toISOString();
    dispatch({ type: 'RESOLVE_PLANNED', id: p.id, dismissedAt });
    if (session) outbox.enqueue('upsert_planned', { id: p.id, subjectId: p.subjectId, startsAt: p.startsAt, durationMinutes: p.durationMinutes, title: p.title, notes: p.notes, fulfilledBy: null, dismissedAt, seriesId: p.seriesId ?? null });
    offeredPlans.current.add(p.id);
    setPlanOffer(null);
    showFlash(t('cal.planDismissed'));
  }, [offerPlan, session, showFlash, t]);

  const closePlanOffer = useCallback(() => {
    if (planOffer) offeredPlans.current.add(planOffer);
    setPlanOffer(null);
  }, [planOffer]);

  // NOTE: the sign-out handler lives in SettingsView.onSignOut (identical logic
  // incl. the guestMode=true anti-auto-re-sign-in fix). An earlier duplicate
  // copy here was dead (never wired to a control) and was removed in the v1.7
  // audit to avoid two divergent sign-out paths.

  // v1.12 Item 0 — retention. Mount-only and deliberately independent of the
  // auth effect: the trigger is the app being foregrounded, not a session
  // arriving. Guests and same-day repeats are filtered inside recordAppOpen.
  //
  // v1.22 (limecore#126): the module loads on demand, a moment after mount.
  // The row is keyed on the local date, so a few milliseconds change nothing.
  useEffect(() => {
    let stop = null;
    let cancelled = false;
    import("./lib/appOpens.js").then((m) => { if (!cancelled) stop = m.watchAppOpens(); },
      (e) => console.warn("[studydesk] app-open tracking failed to load:", e));
    return () => { cancelled = true; stop?.(); };
  }, []);


  // #26 — Android back button: dismiss modals first, then navigate home, then exit
  useEffect(() => {
    // StudyDesk#380: the steps are lib/backNav.js; a course page goes back to Plan.
    const handler = CapApp.addListener("backButton", () => {
      if (runBackLayers()) return; // a confirm, sheet, form or Settings page closes first (#387)
      const step = backStep(state.view, Boolean(showAddCourse||showAddAsgn||showAddExam||editingCourse));
      if (step === "close") {
        setShowAddCourse(false); setShowAddAsgn(false); setShowAddExam(false); setEditingCourse(null);
      } else if (step === "exit") {
        CapApp.exitApp();
      } else {
        dispatch(step);
      }
    });
    return () => { handler.then(h=>h.remove()); };
  }, [showAddCourse,showAddAsgn,showAddExam,editingCourse,state.view]);
  const courses = orderedCourses(state.courses);
  // StudyDesk#568: Plan, its course strip and the sidebar leave archived courses out.
  const studying = courses.filter(c => !c.archivedAt);
  // An archived course is in the strip and the Add forms only on its own page.
  const addTo = courses.filter(c => !c.archivedAt || (state.view==="status" && c.id===state.activeCourse));
  const addToActive = addTo.some(c => c.id===state.activeCourse) ? state.activeCourse : null;
  const todayStr = fmtTodayShort();
  const [addGradeTick, setAddGradeTick] = useState(0);
  const gradesAddable = state.view==="grades" && state.grades.some(g=>{ const c=state.courses[g.subjectId]; return c && !c.deletedAt && !c.archivedAt; });
  const urgent = state.assignments.filter(a=>{ if(a.done) return false; const d=daysUntil(a.dueDate); return d!==null&&d<=0; });
  const urgentExams = state.exams.filter(e=>!e.done&&daysUntil(e.dueDate)!==null&&daysUntil(e.dueDate)<=3);
  const addCourse = ({ name, color }) => {
    const id = newSyncId();
    dispatch({type:"ADD_COURSE", id, name, color});
    // Advance to the next preset so adding several courses in a row gives each
    // a different colour — what the old index-based picker did with
    // setColorIdx(i => i + 1). A custom colour is not in the list, so indexOf
    // returns -1 and this lands on COURSE_COLORS[0]: a deliberate reset rather
    // than carrying a one-off colour into the next course.
    setNewCourseColor(COURSE_COLORS[(COURSE_COLORS.indexOf(color) + 1) % COURSE_COLORS.length]);
    setShowAddCourse(false); showFlash(t('av.flash.courseAdded'));
    if (session) outbox.enqueue("upsert_subject", { id, name, color });
  };

  // v1.9 (Item 14, Phase 1) — desktop shell. `tier` is phone/tablet/desktop;
  // `rail` is whether the sidebar is the 64px icon rail. Declared here rather
  // than lower down because the early returns below (auth gate, loading) must
  // not sit between a hook and its call site.
  const shellTier = useShellTier();
  const [rail, toggleRail] = useSidebarRail(shellTier);
  // v1.16 (limecore#16) — an error report says which view was open. StudyDesk
  // routes by reducer state, not URL, so the reporter is told directly.
  useEffect(() => { setReportScreen(state.view); }, [state.view]);

  // v1.15 (Item 12) — one update check per launch; a no-op off desktop. When
  // GitHub has something newer the sidebar says so; a click downloads it, then
  // "Restart to update" installs it. Nothing downloads until the user asks.
  const update = useDesktopUpdate();
  useEffect(() => { checkForDesktopUpdate(); }, []);
  const updateShown = ["available", "downloading", "ready"].includes(update.status);
  const updateLabel =
    update.status === "downloading" ? t("av.chrome.updateDownloading", { percent: update.percent })
    : update.status === "ready" ? t("av.chrome.updateReady")
    : t("av.chrome.updateShort");
  // Resolved here rather than stored, so a user who has never chosen follows
  // the tier as it changes (resizing a window, rotating a tablet) instead of
  // being pinned to whatever tier they first loaded at.
  const planSub = planSubPref ?? (shellTier === "desktop" ? "calendar" : "list");

  // v1.14 — where each first-step suggestion goes. It lives here because the
  // timetable is a SUB-TAB of Plan, and `SET_VIEW` alone would drop the user
  // on whichever Plan sub-tab they last used — usually the list, which is not
  // the thing the card just offered to show them. Routing knowledge stays in
  // the one file that already has it.
  // StudyDesk#330: the tour and Settings → Help go through here too, so a
  // place is also a Plan sub-tab (list, calendar), the notebook, or a view.
  const goFirstStep = useCallback((p) => {
    // The notebook is its own view beside a sidebar and a Timer sub-tab on a
    // phone. The tier is read now, not captured: the tour keeps this function
    // while the window is resized or the tablet rotated.
    if (p === "notes" && readTier() !== "phone") p = "notebook";
    else if (p === "session" || p === "timer" || p === "notes") { if (p === "session") setTimerStartReq({ nonce: Date.now(), ready: true }); setTimerSub(p === "notes" ? p : "timer"); p = "timer"; }
    if (p === "timetable" || p === "calendar" || p === "list") { choosePlanSub(p); p = "plan"; }
    dispatch({type:"SET_VIEW",view: p === "grade" ? "grades" : p});
  }, [dispatch, choosePlanSub]);

  // v1.9 (Item 6) — icons are back, but not the ones that were dropped.
  // SD-F2 removed a set of emoji/text glyphs in v1.6.0 because they were
  // inconsistent and crowded the label. These are lucide line icons at the
  // size and stroke weight LimeLog uses, which is the treatment the suite is
  // converging on. The labels stay: they carry the nav, the icon supports it.
  const views = [
    {id:"actions",  label:t('nav.study'),  Icon:NotebookPen},
    {id:"plan",     label:t('nav.plan'),   Icon:CalendarDays},
    // Award rather than a chart: Grades is where a result lands, and the
    // chart reading already belongs to the Stats sub-tab under Timer.
    {id:"grades",   label:t('nav.grades'), Icon:Award},
    // v1.3 — Timer now hosts Log + Stats as sub-tabs (see TimerView), so they
    // no longer take their own bottom-bar slots — keeps the nav uncrowded.
    {id:"timer",    label:t('nav.timer'),  Icon:Timer},
    // v1.13 Item 1b — Notebook. `railOnly` keeps it OUT of the mobile bottom
    // bar and in the desktop sidebar, which is a deliberate departure from
    // §10's "a nav entry for Notebook" and is worth stating plainly.
    //
    // The bottom bar is four tabs because v1.9 Item 6 sized it that way
    // against the longest label the app ships — Spanish "Temporizador", 12
    // characters, needing ~65px of the ~90px each tab gets on a 360px screen.
    // A fifth tab drops that to 72px and the longest label no longer fits.
    // The same constraint is why Log and Stats became Timer sub-tabs in v1.3
    // and why the Plan calendar became a sub-tab in v1.9, both documented in
    // this file — so this follows the app's own established answer rather
    // than inventing one.
    //
    // On mobile the notebook is a Timer sub-tab instead, which is where §3
    // wants it anyway: "one tap from a running timer, no search."
    {id:"notebook", label:t('nav.notebook'), Icon:BookOpen, railOnly:true},
    // v1.3.1 — Settings is no longer a nav tab; it opens from the top-right
    // profile avatar (matches NCC/LimeLog). Still a valid `state.view`.
  ];
  const activeView = views.find(v=>v.id===state.view);
  // A note open in the Timer hub's notebook, on a phone: the sub-tabs give the
  // note their space and the screen is titled for what it shows (#114).
  const notesTucked = state.view==="timer" && timerSub==="notes" && noteOpen && shellTier==="phone";

  // Auth gate: show login UI until Supabase confirms a session.
  // (session === undefined while the initial getSession() call is in flight.)
  const loadingScreen = <div style={{display:"flex",alignItems:"center",justifyContent:"center",height:"calc(100vh / var(--ui-zoom, 1))",fontFamily:"var(--font-mono)",fontSize:11,color:"var(--muted)",letterSpacing:"0.1em"}}>{t('av.chrome.loading')}</div>;
  if (session === undefined) {
    return <>{loadingScreen}</>;
  }
  // v1.1 — bypass AuthGate when the user opted into guest mode. The rest of
  // the app runs identically; cloud sync remains gated on `session` which is
  // still null, so realtime stays off and outbox enqueue calls are no-ops.
  if (session === null && !guest) {
    return <Suspense fallback={loadingScreen}><AuthGate/></Suspense>;
  }
  // #52 — a recovery session must not become an ordinary signed-in session
  // until a new password has actually been set. This sits AFTER the gate (there
  // is nothing to set a password on without a session) and BEFORE everything
  // else, because letting the app open here is the whole defect: the user is
  // signed in on this device and still locked out of the next one.
  if (session && recoveryPending) {
    return <Suspense fallback={loadingScreen}><SetPasswordScreen/></Suspense>;
  }

  return (<>
    
    {!onboarded && onboardChecked && (
      <Suspense fallback={null}><OnboardingView onComplete={handleOnboardingComplete}/></Suspense>
    )}
    {onboarded && (
      <div className={"app"+(rail?" is-rail":"")} data-tier={shellTier}>
      {/* ── Desktop sidebar ──
          v1.9 Item 14: `.rail-hide` marks everything that has no room in the
          64px icon rail. `aria-label` is unconditional — when railed the label
          text is display:none and would otherwise take the accessible name
          with it — while `title` is added only when railed, since a tooltip
          repeating a label you can already read is just noise. */}
      <aside className="sidebar">
        <div className="sidebar-header">
          <div className="sidebar-logo-wrap">
            <img src="/logo.png" alt="StudyDesk" className="sidebar-logo" />
            <div className="rail-hide">
              <div className="sidebar-wordmark">StudyDesk</div>
              <div className="sidebar-sub">{t('av.chrome.subtitle')}</div>
            </div>
          </div>
        </div>
        <nav className="sidebar-nav">
          {views.map(v=><div key={v.id} role="button" tabIndex={0} aria-label={v.label} title={rail?v.label:undefined} className={"nav-item"+(state.view===v.id?" active":"")} onClick={()=>dispatch({type:"SET_VIEW",view:v.id})} onKeyDown={e=>(e.key==="Enter"||e.key===" ")&&dispatch({type:"SET_VIEW",view:v.id})}>
            {/* The sidebar tracks the mobile bar: it dropped glyphs with it in
                v1.6.0 and takes the lucide icons back with it now. `.nav-item`
                is already a horizontal flex row with a 10px gap, so the icon
                sits inline before the label rather than above it. */}
            <v.Icon size={16} strokeWidth={1.75} aria-hidden="true"/>
            <span className="rail-hide">{v.label}</span>
          </div>)}
        </nav>
        <div className="sidebar-courses">
          {studying.length>0&&<div className="courses-label rail-hide">{t('av.chrome.coursesLabel')}</div>}
          {studying.map(c=>{
            const open=state.assignments.filter(a=>a.courseId===c.id&&!a.done).length;
            const exams=state.exams.filter(e=>e.courseId===c.id&&!e.done).length;
            return <div key={c.id} role="button" tabIndex={0} aria-label={c.name} title={rail?c.name:undefined} className={"course-item"+(state.activeCourse===c.id?" active":"")} onClick={()=>dispatch({type:"SET_VIEW",view:"status",course:c.id})} onKeyDown={e=>(e.key==="Enter"||e.key===" ")&&dispatch({type:"SET_VIEW",view:"status",course:c.id})}>
              {/* The count survives into the rail — an unread-style badge is
                  the one thing on this row that still reads at 64px. The name
                  and the edit affordance do not, so they go. */}
              <div className="course-pip" style={{background:c.color}}/><span className="course-name rail-hide">{c.name}</span>
              {(open+exams)>0&&<span className="course-count">{open+exams}</span>}
              <span className="course-edit-btn rail-hide" onClick={e=>{e.stopPropagation();setEditingCourse({id:c.id,name:c.name,color:c.color});}} title={t('av.pl.edit')}>✎</span>
            </div>;
          })}
          <div className="add-course-btn" role="button" tabIndex={0} aria-label={t('av.chrome.addCourse')} title={rail?t('av.chrome.addCourse'):undefined} onClick={()=>setShowAddCourse(true)} onKeyDown={e=>(e.key==="Enter"||e.key===" ")&&setShowAddCourse(true)}><span style={{fontSize:16}}>+</span> <span className="rail-hide">{t('av.chrome.addCourse')}</span></div>
        </div>
        <div className="sidebar-foot">
          {updateShown && (
            <button type="button" className="rail-toggle update-notice" onClick={runDesktopUpdateAction}
              disabled={update.status === "downloading"}
              aria-label={`${updateLabel} · v${update.latest}`} title={`${updateLabel} · v${update.latest}`}>
              <span className="update-notice-dot" aria-hidden="true"/>
              <span className="rail-hide">{updateLabel}</span>
              <span className="rail-hide update-notice-ver">v{update.latest}</span>
              {update.status === "downloading" && (
                <span className="update-notice-bar" style={{ width: `${update.percent}%` }} aria-hidden="true"/>
              )}
            </button>
          )}
          <button type="button" className="rail-toggle" onClick={toggleRail}
            aria-expanded={!rail}
            aria-label={rail?t('av.chrome.expandSidebar'):t('av.chrome.collapseSidebar')}
            title={rail?t('av.chrome.expandSidebar'):t('av.chrome.collapseSidebar')}>
            {rail
              ? <PanelLeftOpen size={16} strokeWidth={1.75} aria-hidden="true"/>
              : <PanelLeftClose size={16} strokeWidth={1.75} aria-hidden="true"/>}
            <span className="rail-hide">{t('av.chrome.collapseSidebar')}</span>
          </button>
        </div>
      </aside>

      {/* ── Main content ── */}
      {/* `is-notebook`: the desktop notebook route drops the title bar and the
          content gutter above the page (notebook.css, StudyDesk#114). */}
      <main className={"main"+(state.view==="notebook"?" is-notebook":"")}>
        <div className="topbar">
          {/* v1.9 Item 14 — the inner wrapper carries the gutter and shares
              `.content`'s max-width, so the title stays aligned with the column
              it labels instead of drifting to the window edge on wide screens. */}
          <div className="topbar-inner">
          {/* `status` has no entry in `views` (it is reached by picking a course,
              not from the nav), so it fell through to `undefined` here — the
              visible half of the dead-route bug fixed below. It names the
              course, which is what the pane is showing. */}
          <h1 className="topbar-title">{
            notesTucked ? t('nav.notebook')
            : state.view==="actions" ? t('topbar.nextUp')
            : state.view==="status" ? (state.courses[state.activeCourse]?.name || t('nav.plan'))
            : state.view==="settings" ? (settingsPage || t('av.chrome.settings'))
            : activeView?.label
          }</h1>
          <div style={{display:"flex",alignItems:"center",gap:12}}>
            {/* v1.12 Item 8e — a running block is visible from every route.
                Hidden on the timer screen itself: pointing at the page you are
                already on is the one in-app double-up worth avoiding. */}
            <TimerPill
              hidden={state.view==="timer"}
              onOpen={()=>dispatch({type:"SET_VIEW",view:"timer"})}
            />
            <div className="topbar-date">{todayStr}</div>
            {/* v1.24 polish: on tablet and desktop, Grades' one primary action
                sits in the bar (the phone keeps it in the page). */}
            {state.view==="grades" && shellTier!=="phone" && gradesAddable && (
              <button className="topbar-primary" onClick={()=>setAddGradeTick(n=>n+1)}>
                <Plus size={15} strokeWidth={2} aria-hidden="true"/>{t('gv.addGrade').replace(/^\+\s*/,'')}
              </button>
            )}
            {/* v1.3.1 — profile avatar opens Settings (matches NCC/LimeLog).
                Sign in / sign out now live inside Settings. Guests show "·". */}
            <button
              className={"topbar-avatar"+(state.view==="settings"?" active":"")}
              style={accountAvatar.tintStyle}
              onClick={()=>dispatch({type:"SET_VIEW",view:"settings"})}
              /* v1.14 Item 12 — the name the user chose, when they have chosen
                 one; the address only as the fallback it always was. */
              title={(accountAvatar.displayName || session?.user?.email)
                ? t('av.chrome.settingsWith', { who: accountAvatar.displayName || session.user.email })
                : t('av.chrome.settings')}
              aria-label={t('av.chrome.openSettings')}>
              <AccountAvatar avatar={accountAvatar} session={session} />
            </button>
          </div>
          </div>
        </div>
        {/* v1.9 Item 14a — `.content-wide` (added in Phase 1 as the documented
            opt-out) is claimed by the two surfaces that genuinely want the
            shell width rather than a reading measure: the calendar sheet and
            the multi-pane course detail. Everything else keeps the measure. */}
        <div className={"content"+(((state.view==="plan"&&(planSub==="calendar"||planSub==="timetable"))||state.view==="status")?" content-wide":"")}>
          {/* v1.13 Item 1a — renders nothing unless a critical local write has
              failed. Inside `.content` so it appears on every route: the
              window in which the data still exists in memory is the only
              window in which the user can save it, and they will not
              necessarily be on Settings when it opens. */}
          <Suspense fallback={null}><StorageAlert onExport={onExportFromAlert} /></Suspense>
          {/* v1.16 (#67) — Android only, once a day, off in Settings. Renders
              nothing unless F-Droid has a newer build than this one. */}
          {/* limecore#136 — on every route while a deletion is pending: the
              one way to stop it is here, not behind a Settings visit. */}
          {session?.user && !guest && (
            <Suspense fallback={null}><PendingDeletionBanner userId={session.user.id} showFlash={showFlash} /></Suspense>
          )}
          {/* 2.0.1 — subscribed calendars refresh on their own, once this
              device has the account's rows to compare with. */}
          {(guest || pulledOnce) && localStorage.getItem('studydesk-calendar-feeds') && (
            <Suspense fallback={null}><CalendarFeeds background state={state} dispatch={dispatch} session={session} showFlash={showFlash} /></Suspense>
          )}
          <Suspense fallback={null}><FdroidUpdateNote signedIn={!!session && !guest} /></Suspense>
          {state.view==="actions" && session?.user && !guest && Capacitor.isNativePlatform() && (
            <Suspense fallback={null}><ComputerAppsNote user={session.user} hasData={Object.values(state.courses).some((c) => c && !c.deletedAt)} /></Suspense>
          )}
          {(urgent.length>0||urgentExams.length>0)&&state.view==="plan"&&(
            <div className="urgent-banner"><span>⚠️</span><div>
              <strong>{t('av.chrome.urgent')}</strong> —{" "}
              {/* StudyDesk#282: the first two, then a count. Listing every
                  item ran to five lines at 360 px and pushed the list down;
                  the full list is right below. */}
              {(() => {
                const items = [
                  ...urgentExams.map((e) => <span key={e.id} style={{color:"var(--exam)"}}>{t('av.chrome.examPrefix',{title:e.title})}</span>),
                  ...urgent.map((a) => <span key={a.id}>{a.title}</span>),
                ];
                const shown = items.slice(0, 2);
                return <>{shown.map((el, i) => <span key={el.key}>{i > 0 ? ", " : ""}{el}</span>)}{items.length > 2 && <span>{" "}{t('av.chrome.moreCount',{n:items.length - 2})}</span>}</>;
              })()}
            </div></div>
          )}
          {/* v1.15 Item 2 — the phone had no equivalent of the sidebar's course
              list; its only copy sat at the bottom of Plan, under Assignments
              and Exams. Shown on Plan's list and on course detail, which is
              where it leads. Tapping the course already open goes back to Plan,
              so a course page is never a dead end on a phone. Hidden above the
              phone tier by CSS, where the sidebar does this job. */}
          {((state.view==="plan"&&planSub==="list")||state.view==="status")&&(
            <div className="mobile-courses-bar">
              <div className="mobile-courses-scroll" role="group" aria-label={t('av.chrome.coursesLabel')}>
                {addTo.map(c=>{
                  const on=state.view==="status"&&state.activeCourse===c.id;
                  return <button key={c.id} type="button" className={"mobile-course-chip"+(on?" active":"")} aria-pressed={on}
                    onClick={()=>dispatch(on?{type:"SET_VIEW",view:"plan"}:{type:"SET_VIEW",view:"status",course:c.id})}>
                    <span className="mobile-course-dot" style={{background:c.color}} aria-hidden="true"/>{c.name}
                  </button>;
                })}
                <button type="button" className="mobile-course-add" onClick={()=>setShowAddCourse(true)}>+ {t('av.chrome.addCourse')}</button>
                {studying.length>1&&<button type="button" className="mobile-course-add" onClick={()=>setShowCourseOrder(true)}>{t('av.chrome.courseOrder')}</button>}
                {/* StudyDesk#605. With every course archived, Plan says so above. */}
                {state.view==="plan"&&studying.length>0&&courses.length>studying.length&&<button type="button" className="mobile-course-add" onClick={openArchived}>{t('gv.archivedCount',{n:courses.length-studying.length})}</button>}
              </div>
            </div>
          )}
          {/* v1.3 — keyed wrapper triggers the page-turn cross-fade on view switch.
              The urgent banner above stays sticky (lives outside the wrapper), so
              only the routed view animates. */}
          <div className="page-turn" key={state.view}>
          {/* v1.17 (limecore#13) — the feature views are lazy chunks. Nothing
              is shown while one loads (a frame or two from local assets); the
              header, rail and tab bar stay put because they are outside. The
              sub-tab panels have their own boundaries so their tab rows stay
              put as well. */}
          <Suspense fallback={null}>
          {state.view==="plan"   &&(
            <>
              {/* Timetable is a third sub-tab rather than a fifth bottom tab,
                  for the reason the calendar was: Item 6 sized that bar
                  against the longest label the app ships, and the recurring
                  skeleton of the week belongs beside the plan it shapes. */}
              <SubTabs label={t('cal.viewMode')} value={planSub} onChange={choosePlanSub} options={[["list",t("cal.planList")],["calendar",t("cal.planCalendar")],["timetable",t("tt.tab")]]}/>
              <div className="page-turn" key={planSub}>
                <Suspense fallback={null}>
                {planSub==="calendar" &&
                  <CalendarView state={state} dispatch={dispatch} session={session} showFlash={showFlash} tier={shellTier} onAddAsgn={()=>setShowAddAsgn(true)} onAddExam={()=>setShowAddExam(true)} onStartPlan={openPlanStart}/>}
                {planSub==="timetable" &&
                  <TimetableView state={state} dispatch={dispatch} session={session} showFlash={showFlash}/>}
                {planSub==="list" &&
                  <PlanView state={state} dispatch={dispatch} session={session} showFlash={showFlash} onAddAsgn={()=>setShowAddAsgn(true)} onAddExam={()=>setShowAddExam(true)} onAddCourse={()=>setShowAddCourse(true)} onOrderCourses={()=>setShowCourseOrder(true)} onEditCourse={(c)=>setEditingCourse(c)} onStartFocus={startFocusFor} onExamBlocks={examBlocks} onShowArchived={openArchived}/>}
                </Suspense>
              </div>
            </>
          )}
          {/* v1.9 Item 14a — `status` was a DEAD ROUTE: clicking a course in the
              desktop sidebar has always dispatched view:"status", and nothing
              rendered it, so the content area went blank and the topbar title
              read `undefined`. StatusView existed but was never mounted. It is
              the course-detail pane of the three-pane layout, so it lands here
              rather than being patched out of the sidebar. */}
          {state.view==="status" &&<CourseDetailView state={state} dispatch={dispatch} session={session} showFlash={showFlash} tier={shellTier} onAddAsgn={()=>setShowAddAsgn(true)} onAddExam={()=>setShowAddExam(true)} onEditCourse={(c)=>setEditingCourse(c)} onStartFocus={startFocusFor} onExamBlocks={examBlocks}/>}
          {state.view==="actions" &&<ActionsView state={state} dispatch={dispatch} showFlash={showFlash} onAddCourse={()=>setShowAddCourse(true)} onSaveCourse={addCourse} onFirstStep={goFirstStep} onStartPlan={openPlanStart} onStartFocus={startFocusFor} onExamBlocks={examBlocks} onShowArchived={openArchived}/>}
          {/* v1.9 Item 14a — Grades gains a Trends sub-tab. The analytics read
              grades AND study sessions together, and "how am I doing" is the
              question this screen already answers, so it belongs here rather
              than as a sixth destination in a four-tab bar. */}
          {state.view==="grades"  &&(
            <>
              <SubTabs label={t('nav.grades')} value={gradesSub} onChange={setGradesSub} options={[["grades",t("nav.grades")],["trends",t("an.trends")]]}/>
              <div className="page-turn" key={gradesSub}>
                <Suspense fallback={null}>
                {gradesSub==="trends"
                  ? <AnalyticsView state={state}/>
                  : <GradesView state={state} dispatch={dispatch} showFlash={showFlash} session={session} pulled={pulledOnce} onGo={goFirstStep} addTick={addGradeTick} onAddCourse={()=>setShowAddCourse(true)} onShowArchived={openArchived}/>}
                </Suspense>
              </div>
            </>
          )}
          {state.view==="timer"   &&(
            <>
              {!notesTucked && <SubTabs label={t("nav.timer")} value={timerSub} onChange={setTimerSub} options={[["timer",t("av.tm.timerTab")],["notes",t("nav.notebook")],["log",t("av.tm.logTab")],["stats",t("av.tm.statsTab")]]}/>}
              <div className="page-turn" key={timerSub}>
                <Suspense fallback={null}>
                {timerSub==="timer" &&<TimerView   state={state} dispatch={dispatch} session={session} showFlash={showFlash} onTimerComplete={onTimerComplete} startRequest={timerStartReq} onStartHandled={()=>setTimerStartReq(null)}/>}
                {timerSub==="log"   &&<SessionsView state={state} dispatch={dispatch} showFlash={showFlash} session={session} onLogPast={()=>setPendingSession(pastSessionDraft())}/>}
                {timerSub==="stats" &&<StatsView    state={state}/>}
                {/* The mobile home for the notebook. Same component as the
                    desktop route below — one implementation, two entry
                    points, so the two cannot drift. */}
                {timerSub==="notes" &&<NotebookView state={state} dispatch={dispatch} onDeleteNote={onDeleteNote} onOpenTimer={()=>setTimerSub("timer")} onNoteOpenChange={setNoteOpen}/>}
                </Suspense>
              </div>
            </>
          )}
          {state.view==="notebook"&&(
            <NotebookView
              state={state}
              dispatch={dispatch}
              onDeleteNote={onDeleteNote}
              onOpenTimer={()=>{ setTimerSub("timer"); dispatch({type:"SET_VIEW",view:"timer"}); }}
            />
          )}
          {state.view==="settings"&&<SettingsView state={state} dispatch={dispatch} showFlash={showFlash} session={session} onGo={goFirstStep} onPage={setSettingsPage}/>}
          </Suspense>
          </div>
        </div>
      </main>

      {/* ── Mobile: collapsible course strip + bottom tab bar ── */}
      <nav className="mobile-tabbar">
        {/* `status` has no tab of its own; on a phone it is reached from Plan's
            course strip (v1.15 Item 2), so Plan stays lit there. */}
        {views.filter(v=>!v.railOnly).map(v=><div key={v.id} role="button" tabIndex={0} className={"mobile-tab"+((state.view===v.id||(v.id==="plan"&&state.view==="status"))?" active":"")}
          onClick={()=>dispatch({type:"SET_VIEW",view:v.id})}
          onKeyDown={e=>(e.key==="Enter"||e.key===" ")&&dispatch({type:"SET_VIEW",view:v.id})}>
          <v.Icon size={20} strokeWidth={1.75} aria-hidden="true"/>
          <span className="mobile-tab-label">{v.label}</span>
        </div>)}
      </nav>
      </div>
    )}

    {/* ── Modals ── */}
    {showAddCourse&&<Suspense fallback={null}><AddCourseModal initialColor={newCourseColor} onAdd={addCourse} onClose={()=>setShowAddCourse(false)}/></Suspense>}
    {showArchived&&<Suspense fallback={null}><ArchivedSheet courses={state.courses} dispatch={dispatch} session={session} showFlash={showFlash} onClose={closeArchived}/></Suspense>}
    {showCourseOrder&&<Suspense fallback={null}><CourseOrderSheet courses={studying} onClose={()=>setShowCourseOrder(false)} onSave={(list)=>{
      setShowCourseOrder(false);
      if (list.every((c,i)=>c.id===studying[i]?.id)) return;
      const order = orderPayload(list);
      dispatch({type:"ORDER_COURSES",moves:order.moves});
      if (session) outbox.enqueue("order_courses", order);
    }}/></Suspense>}
    {showAddAsgn&&<Suspense fallback={null}><AddAsgnModal courses={addTo} activeCourse={addToActive} terms={state.academicTerms} onAdd={(data)=>{const ds=data.dates?.length?data.dates:[data.dueDate];for(const dueDate of ds)dispatch({type:"ADD_ASSIGNMENT",title:data.title,courseId:data.courseId,assignType:data.type,dueDate,dueTime:data.dueTime,notes:data.notes});setShowAddAsgn(false);showFlash(ds.length>1?t('av.flash.assignmentsAdded',{count:ds.length}):t('av.flash.assignmentAdded'));}} onClose={()=>setShowAddAsgn(false)}/></Suspense>}
    {showAddExam&&<Suspense fallback={null}><AddExamModal courses={addTo} activeCourse={addToActive} terms={state.academicTerms} onAdd={({dates,...data})=>{const ds=dates?.length?dates:[data.dueDate];for(const dueDate of ds)dispatch({type:"ADD_EXAM",...data,dueDate});setShowAddExam(false);showFlash(ds.length>1?t('av.flash.examsAdded',{count:ds.length}):t('av.flash.examAdded'));}} onClose={()=>setShowAddExam(false)}/></Suspense>}
    {editingCourse&&<Suspense fallback={null}><EditCourseModal
      course={state.courses[editingCourse.id] || editingCourse}
      courses={state.courses}
      onSave={(name,color,credits,semester,schoolYear)=>{
        dispatch({type:"EDIT_COURSE",id:editingCourse.id,name,color,credits,semester,schoolYear});
        setEditingCourse(null); showFlash(t('av.flash.courseUpdated'));
        if (session) outbox.enqueue("upsert_subject", { id:editingCourse.id, name, credits, semester, schoolYear, color });
      }}
      onDelete={()=>{
        const id=editingCourse.id;
        // StudyDesk#244: the course's assignments go, and their attachments with them.
        const fileOps = assignmentAttachmentOps(state.attachments, state.assignments.filter((a)=>a.courseId===id).map((a)=>a.id));
        const gone = { ids: state.exams.filter((e)=>e.courseId===id).map((e)=>e.id), name: state.courses[id]?.name };
        dispatch({type:"DELETE_COURSE",id});
        setEditingCourse(null); showFlash(t('av.flash.courseDeleted'));
        // StudyDesk#496: `keep` names what is shown without a course, so the
        // delete cannot take one the server still has in this course.
        if (session) outbox.enqueue("delete_subject", { id, keep: state.assignments.filter((a)=>!a.courseId).map((a)=>a.id) });
        if (session) for (const [kind, payload] of fileOps) outbox.enqueue(kind, payload);
        examBlocks("offerRemoval", gone).catch(()=>{});
      }}
      onClose={()=>setEditingCourse(null)}/></Suspense>}
    {offerPlan && isOpenPlan(offerPlan) && (
      <Suspense fallback={null}><PlanStartSheet
        plan={offerPlan}
        course={offerPlan.subjectId ? state.courses[offerPlan.subjectId] : null}
        onStart={startPlanRun}
        onSnooze={snoozePlanOffer}
        onSkip={skipPlanOffer}
        onClose={closePlanOffer}
      /></Suspense>
    )}
    {pendingSession && (
      <Suspense fallback={null}><SaveSessionSheet
        pending={pendingSession}
        courses={courses}
        canDebrief={state.aiEnabled}
        onClose={()=>setPendingSession(null)}
        onSave={async (save, startNext) => {
          const steps = sessionSteps(pendingSession, save);
          for (const a of steps.actions) dispatch(a);
          const next = pendingSession.next;
          setPendingSession(null);
          showFlash(t('av.flash.logged', { n: save.durationMinutes }));
          if (session) for (const [op, payload] of steps.outbox) outbox.enqueue(op, payload);
          // StudyDesk#273: saved first, then the next block's start sheet.
          if (startNext && next) openPlanStart(next.id);
        }}
      /></Suspense>
    )}
    {/* v1.20 (limecore#71): offers error reports once, on the second signed-in
        launch; never to a guest or over onboarding. It decides for itself. */}
    {onboarded && session?.user && !guest && <Suspense fallback={null}><ReportPromptCard/></Suspense>}
    {flash&&<div className="flash">{flash}</div>}
    {heldDel&&(
      <UndoBar key={heldDel.key} onHold={(on)=>(on ? pauseHeldDelete : resumeHeldDelete)()}>
        <UndoText title={heldDel.title} name={heldDel.name}/>
        <button type="button" onClick={()=>{ const r = undoHeldDelete(); if (r) dispatch(r); }}>{t('done.undo')}</button>
      </UndoBar>
    )}
    {undoOffer&&!heldDel&&(
      <UndoBar key={undoOffer.key} onHold={holdTimer(offerTimer)}>
        <span className="undo-bar-text">{t('done.markedDone', { title: undoOffer.title })}</span>
        <button type="button" onClick={()=>{ dispatch(undoOffer.undo); setUndoOffer(null); }}>{t('done.undo')}</button>
      </UndoBar>
    )}
    {autoSaved&&!undoOffer&&!heldDel&&(
      <UndoBar key={autoSaved.key} className={autoSaved.next?" undo-bar--next":""} onHold={holdTimer(autoTimer)}>
        <span className="undo-bar-text">{t('av.flash.logged', { n: autoSaved.pending.durationMinutes })}</span>
        <button type="button" onClick={()=>undoAutoSave(true)}>{t('common.edit')}</button>
        <button type="button" onClick={()=>undoAutoSave(false)}>{t('done.undo')}</button>
        {/* StudyDesk#273 — the next block, one tap away. The save stands. */}
        {autoSaved.next&&<div className="undo-bar-next">
          <span className="undo-bar-text">{t('timer.nextBlock', { title: autoSaved.next.title, time: autoSaved.next.time })}</span>
          <button type="button" onClick={()=>openPlanStart(autoSaved.next.id)}>{t('timer.startNow')}</button>
        </div>}
      </UndoBar>
    )}
    {loadFailed&&(
      <div className="flash flash--notice" role="status">
        <span>{t('av.flash.partNotLoaded')}</span>
        <button type="button" className="flash__action" onClick={()=>window.location.reload()}>{t('crash.reload')}</button>
        <button type="button" className="flash__close" onClick={()=>setLoadFailed(false)} aria-label={t('common.close')}>×</button>
      </div>
    )}
    {accountNotice&&(
      <div className="flash flash--notice" role="status">
        <span>{accountNotice}</span>
        <button type="button" className="flash__close" onClick={()=>setAccountNotice(null)} aria-label={t('common.close')}>×</button>
      </div>
    )}
    {/* Item 8 — asks once per account, only inside the account-age window,
        and only once onboarding is out of the way. Guests have no auth
        metadata to write to, so `session?.user` is the whole gate. */}
    {onboarded && session?.user && <Suspense fallback={null}><ReferralPrompt user={session.user}/></Suspense>}
    {/* v1.16 (limecore#16) — once, for people who used StudyDesk under the
        old policy; pinned to the top edge, clear of the referral corner. */}
    {onboarded && <Suspense fallback={null}><PolicyUpdatedNote/></Suspense>}
  </>);
}
