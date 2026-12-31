// StudyDesk#154 — the exam planner. Three steps in one sheet: choose the exams,
// topics and hours; look over the proposed blocks; done, with the calendar
// export. The planning itself is lib/examPlanner.js.
//
// Nothing is saved before "Add … blocks": topics typed here, the hours and the
// blocks are all kept in this component until then. Accepting writes ordinary
// planned blocks, through the same reducer actions and outbox operations as a
// block drawn in the Calendar.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Capacitor } from '@capacitor/core';
import { Sheet } from '../../lib/kit/Overlay.jsx';
import { ChipGroup, Stepper, Switch } from '../../lib/kit/Fields.jsx';
import { DateField, TimeField } from '../../lib/kit/Pickers.jsx';
import { EmptyState, SectionHeader } from '../../lib/kit/Layout.jsx';
import { Icon } from '../../lib/kit/icons.jsx';
import { Tick } from '../../lib/Tick.jsx';
import { useShellTier } from '../../lib/useShell.js';
import { useConfirm } from '../../lib/useConfirm.js';
import { enterSubmit } from '../../lib/imeSubmit.js';
import { dueText } from '../../lib/dueText.js';
import { fieldDate, fmtDateRange, formatLocale, toLocalISO } from '../../lib/dates.js';
import { fmtDuration } from '../../lib/units.js';
import { minutesClock } from '../../lib/minutesClock.js';
import { timeToMinutes } from '../../lib/timeOfDay.js';
import { resolveWeekStart, weekdayLabels } from '../../lib/calendar.js';
import { liveBreaks } from '../../lib/breaks.js';
import { getBreaks, refreshBreaks, subscribeBreaks } from '../../lib/breakStore.js';
import { downloadIcs } from '../../lib/ics.js';
import * as outbox from '../../lib/outbox.js';
import {
  acceptSteps, blockProblem, busyDays, cleanPrefs, defaultBlocksPerTopic, defaultPrefs, earlierPlan,
  loggedFor, planExams, planReplacing, plannableExams, BLOCK_CHOICES, DAILY_MAX, DAILY_MIN,
} from '../../lib/examPlanner.js';
import '../../i18n/planFormStrings.js';
import '../../i18n/askStrings.js';
import '../../i18n/examPlannerStrings.js';
import './examPlanner.css';

const DAY = 24 * 60;
// The hours are a habit of this device's user, like the week start, so they
// stay on the device. Written when a plan is accepted.
const PREFS_KEY = 'studydesk-exam-planner';
const readPrefs = (state) => {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null'); } catch { /* damaged or blocked: the defaults */ }
  return cleanPrefs(raw, defaultPrefs(state));
};
const inOrder = (blocks) => [...blocks].sort((a, b) => a.iso.localeCompare(b.iso) || a.startMin - b.startMin);
const clock = (min) => minutesClock(min % DAY);

function Note({ children, bad }) {
  return <p className={'xp-note' + (bad ? ' xp-note--bad' : '')}><Icon name="alert" size={16} /><span>{children}</span></p>;
}

/** One exam's topics, and how many blocks each gets. */
function ExamTopics({ exam, logged, topics, isOn, onToggle, onAdd, per, onPer, blockMin }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const add = () => { if (text.trim()) { onAdd(text.trim()); setText(''); } };
  return (
    <section>
      <SectionHeader label={t('xp.topicsFor', { exam: exam.title })} />
      <p className="kit-helper">{t(topics.some(isOn) ? 'xp.topicsHelp' : 'xp.noTopics')}</p>
      {logged.count > 0 && <Note>{t('xp.logged', { count: logged.count, time: fmtDuration(logged.minutes) })}</Note>}
      {topics.map((tp) => (
        <div key={tp.id} className="topic-item" onClick={() => onToggle(tp)}>
          <Tick checked={isOn(tp)} label={tp.title} onChange={() => onToggle(tp)} />
          <span className="topic-title"><bdi>{tp.title}</bdi></span>
        </div>
      ))}
      <div className="topic-add-row">
        <input type="text" placeholder={t('av.ec.addTopic')} aria-label={t('av.ec.addTopic')} value={text}
          onChange={(e) => setText(e.target.value)} {...enterSubmit(add)} />
        <button type="button" className="topic-add-btn" onClick={add}>{t('av.ec.add')}</button>
      </div>
      <div className="xp-per">
        <Stepper label={t('xp.perTopic')} value={per} min={1} max={6} onChange={onPer}
          helper={t('xp.perTopicHelp', { time: fmtDuration(per * blockMin) })} />
      </div>
    </section>
  );
}

/** One proposed block; opens to change its day, time and length. */
function BlockRow({ block, title, color, problem, open, onOpen, onChange, onRemove }) {
  const { t } = useTranslation();
  const id = `xp-${block.key}`;
  return (
    <>
      <div className="kit-row-in">
        <button type="button" className="kit-row-main" aria-expanded={open} aria-controls={open ? id : undefined} onClick={onOpen}>
          <span className="kit-dot" style={{ background: color || 'var(--border2)' }} aria-hidden="true" />
          <span className="xp-block">
            <span className="xp-time">{clock(block.startMin)}–{clock(block.startMin + block.durationMinutes)}</span>
            <span><bdi>{title}</bdi></span>
          </span>
        </button>
        <button type="button" className="kit-ic-btn" aria-label={t('xp.removeNamed', { title })} title={t('ask.remove')} onClick={onRemove}>
          <Icon name="close" />
        </button>
      </div>
      {problem && <Note bad={problem.code === 'past'}>{problem.text}</Note>}
      {open && (
        <div className="xp-edit" id={id}>
          <DateField label={t('cal.planDate')} value={block.iso} min={toLocalISO(new Date())} quick={false} onChange={(iso) => iso && onChange({ iso })} />
          <TimeField label={t('cal.planStart')} value={clock(block.startMin)} step={900}
            onChange={(x) => { const startMin = timeToMinutes(x); if (startMin !== null) onChange({ startMin }); }} />
          <Stepper label={t('xp.blockLength')} value={block.durationMinutes} min={10} max={240} step={5} format={fmtDuration}
            onChange={(durationMinutes) => onChange({ durationMinutes })} />
        </div>
      )}
    </>
  );
}

export default function ExamPlannerSheet({ state, dispatch, session, showFlash, examId, onAddExam, onClose }) {
  const { t } = useTranslation();
  const tier = useShellTier();
  const confirm = useConfirm();
  const locale = formatLocale();
  const weekStart = resolveWeekStart(locale);
  const bodyRef = useRef(null);
  const headRef = useRef(null);
  const [step, setStep] = useState('setup');
  const [now, setNow] = useState(() => new Date());

  // ── What the user chose ──
  const exams = plannableExams(state.exams, toLocalISO(now));
  const [picked, setPicked] = useState(() => (examId ? [examId] : exams.length === 1 ? [exams[0].id] : []));
  const [ticks, setTicks] = useState({}); // topic id -> what the user set; else open topics are on
  const [added, setAdded] = useState([]); // { id, examId, title }: typed here, saved with the plan
  const [per, setPer] = useState({});
  const [prefs, setPrefs] = useState(() => readPrefs(state));
  const [times, setTimes] = useState(() => ({ from: clock(prefs.from), to: clock(prefs.to) }));
  const [replace, setReplace] = useState(true);
  const [tried, setTried] = useState(false);

  const breakList = useSyncExternalStore(subscribeBreaks, getBreaks);
  useEffect(() => { refreshBreaks().catch(() => {}); }, []);

  const chosen = exams.filter((e) => picked.includes(e.id));
  const topicsOf = (e) => [...(e.topics || []), ...added.filter((x) => x.examId === e.id)];
  const isOn = (tp) => ticks[tp.id] ?? !tp.done;
  const perOf = (e) => per[e.id] || defaultBlocksPerTopic(e, prefs.blockMin);
  const from = timeToMinutes(times.from);
  const to = timeToMinutes(times.to) || (times.to ? DAY : null); // 00:00 is the end of the day
  const timesOk = from !== null && to !== null && to - from >= prefs.blockMin;
  const minDaily = Math.max(DAILY_MIN, Math.ceil(prefs.blockMin / 30) * 30);
  const hasLessons = (state.timetableEntries || []).some((e) => !e.deletedAt);
  const earlier = chosen.flatMap((e) => earlierPlan(state.plannedSessions, e.id, now));
  // An exam that is today gets no new blocks, so its earlier ones stay.
  const replaceable = earlier.filter((p) => chosen.find((e) => e.id === p.seriesId).dueDate > toLocalISO(now));
  const perDay = Math.floor(prefs.dailyMax / prefs.blockMin);

  const setPref = (k, v) => setPrefs((p) => ({ ...p, [k]: v }));
  const setBlockMin = (v) => setPrefs((p) => ({ ...p, blockMin: v, dailyMax: Math.max(p.dailyMax, Math.ceil(v / 30) * 30) }));

  // ── The proposal ──
  const [blocks, setBlocks] = useState([]);
  const [issues, setIssues] = useState([]);
  const [edited, setEdited] = useState(false);
  const [removed, setRemoved] = useState([]); // every block taken out, in the plan's order
  const [replacing, setReplacing] = useState([]); // exams whose earlier blocks make way
  const [openKey, setOpenKey] = useState(null);
  const [saved, setSaved] = useState([]);
  // Only for exams that have a new block in the plan as it is now.
  const makesWay = (e) => replacing.includes(e.id) && blocks.some((b) => b.examId === e.id);
  const replacedAt = (at) => chosen.filter(makesWay).flatMap((e) => earlierPlan(state.plannedSessions, e.id, at).map((p) => p.id));
  const replaced = replacedAt(now);
  const kept = replace ? chosen.filter((e) => !makesWay(e) && earlier.some((p) => p.seriesId === e.id)) : [];
  const busyOn = busyDays(state, { weekStart, breaks: liveBreaks(breakList), skipPlanned: replaced });

  const examOf = (b) => chosen.find((e) => e.id === b.examId);
  const titleOf = (b) => t('xp.blockTitle', {
    exam: examOf(b)?.title || '',
    what: b.kind === 'topics' ? b.topics.map((x) => x.title).join(', ') : t(`xp.${b.kind}`),
  });
  const problemOf = (b) => {
    const p = blockProblem(b, { blocks, exam: examOf(b), busyOn, now });
    if (!p) return null;
    if (p.code !== 'overlap') return { ...p, text: t(p.code === 'past' ? 'xp.past' : 'xp.afterExam') };
    const name = p.with.key ? titleOf(p.with) : p.with.title || state.courses?.[p.with.courseId]?.name;
    return { ...p, text: name ? t('xp.overlap', { name }) : t('xp.overlapAny') };
  };
  const issueText = (x) => {
    const e = chosen.find((c) => c.id === x.examId);
    const values = { exam: e?.title };
    if (x.code === 'short') Object.assign(values, { planned: fmtDuration(x.planned), needed: fmtDuration(x.needed) });
    if (x.code === 'early') Object.assign(values, { from: fieldDate(x.from, locale), usual: fieldDate(x.usual, locale) });
    const text = t(`xp.issue.${x.code === 'past' || x.code === 'noDate' ? 'skipped' : x.code}`, values);
    return x.reason ? `${text} ${t(x.reason === 'dailyMax' ? 'xp.issue.hintDailyMax' : 'xp.issue.hintBusy')}` : text;
  };

  // A new step starts at its top, with the focus on what it says first.
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    headRef.current?.focus({ preventScroll: true });
  }, [step]);
  const showProblem = () => setTimeout(() => {
    const bad = bodyRef.current?.querySelector('[aria-invalid="true"], .xp-note--bad');
    bad?.scrollIntoView?.({ block: 'center' });
    bad?.focus?.();
  }, 0);

  const makePlan = () => {
    setTried(true);
    if (!chosen.length || !timesOk) { showProblem(); return; }
    const at = new Date();
    const used = { ...prefs, from, to };
    const plan = (replace ? planReplacing : planExams)({
      exams: chosen.map((e) => ({ ...e, topics: topicsOf(e).filter(isOn), blocksPerTopic: perOf(e) })),
      state, prefs: used, now: at, weekStart, breaks: liveBreaks(breakList),
    });
    setReplacing(plan.replacing || []);
    setNow(at);
    setPrefs(used);
    setBlocks(plan.blocks);
    setIssues(plan.issues);
    setEdited(false);
    setRemoved([]);
    setOpenKey(null);
    setStep('plan');
  };

  const askDiscard = () => confirm(t('kit.discardBody'), {
    title: t('kit.discardTitle'), confirmLabel: t('kit.discard'), cancelLabel: t('kit.keepEditing'),
  });
  const close = async () => {
    if ((step === 'plan' && blocks.length > 0) || (step === 'setup' && added.length > 0)) {
      if (!(await askDiscard())) return;
    }
    onClose();
  };
  const back = async () => {
    if (edited && !(await askDiscard())) return;
    setStep('setup');
  };

  const change = (key, patch) => {
    setNow(new Date());
    setEdited(true);
    setBlocks((list) => list.map((b) => (b.key === key ? { ...b, ...patch } : b)));
  };
  // Put in order when a row opens or closes, so it does not move while it is edited.
  const toggle = (key) => {
    setBlocks(inOrder);
    setOpenKey((k) => (k === key ? null : key));
  };
  const remove = (b) => {
    setEdited(true);
    setRemoved((list) => inOrder([...list, b]));
    setBlocks((list) => list.filter((x) => x.key !== b.key));
    headRef.current?.focus({ preventScroll: true });
  };
  const putBack = (b) => {
    setBlocks((list) => inOrder([...list, b]));
    setRemoved((list) => list.filter((x) => x.key !== b.key));
    headRef.current?.focus({ preventScroll: true });
  };

  const accept = () => {
    const at = new Date();
    if (blocks.some((b) => blockProblem(b, { blocks, exam: examOf(b), busyOn, now: at })?.code === 'past')) {
      setNow(at);
      showProblem();
      return;
    }
    const steps = acceptSteps({
      blocks: inOrder(blocks).map((b) => ({ ...b, title: titleOf(b) })),
      replace: replacedAt(at),
      newTopics: added.filter((x) => picked.includes(x.examId)),
      newId: () => crypto.randomUUID(),
    });
    steps.actions.forEach((a) => dispatch(a));
    if (session) outbox.enqueueMany(steps.outbox.map(([kind, payload]) => ({ kind, payload })));
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* private mode: asked again next time */ }
    setSaved(steps.actions.filter((a) => a.type === 'ADD_PLANNED'));
    setStep('done');
  };

  const native = Capacitor.isNativePlatform();
  const exportBlocks = (plannedSessions) => {
    const n = downloadIcs({ courses: state.courses, exams: chosen, plannedSessions }, { planned: true });
    showFlash?.(n > 0 ? t('cal.exported', { n }) : t(n < 0 ? 'cal.exportNative' : 'cal.exportEmpty'));
  };

  const dayNames = weekdayLabels(weekStart, locale);
  const total = blocks.reduce((n, b) => n + b.durationMinutes, 0);
  const days = blocks.map((b) => b.iso).sort();

  const bar = step === 'setup'
    ? exams.length > 0 && (
      <>
        <button type="button" className="kit-btn kit-btn--text" onClick={close}>{t('common.cancel')}</button>
        <button type="button" className="kit-btn kit-btn--primary" onClick={makePlan}>{t('xp.make')}</button>
      </>
    )
    : step === 'plan' ? (
      <>
        <button type="button" className="kit-btn kit-btn--text" onClick={back}>{t('kit.back')}</button>
        {blocks.length > 0 && <button type="button" className="kit-btn kit-btn--primary" onClick={accept}>{t('xp.accept', { count: blocks.length })}</button>}
      </>
    ) : <button type="button" className="kit-btn kit-btn--primary" onClick={onClose}>{t('common.close')}</button>;

  return (
    <Sheet variant={tier === 'phone' ? 'full' : 'dialog'} title={t(step === 'plan' ? 'xp.yourPlan' : 'pf.planStudy')}
      onClose={close} bodyRef={bodyRef} actions={bar}>
      {step === 'setup' && !exams.length && (
        <EmptyState icon="calendar" text={t('xp.emptyExams')} actionLabel={t('pf.addExam')} onAction={onAddExam && (() => { onClose(); onAddExam(); })} />
      )}

      {step === 'setup' && exams.length > 0 && (
        <>
          <section ref={headRef} tabIndex={-1} className="xp-head" aria-invalid={tried && !chosen.length ? true : undefined}>
            <SectionHeader label={t('cal.statExams')} />
            {exams.map((e) => {
              const pick = () => setPicked((p) => (p.includes(e.id) ? p.filter((x) => x !== e.id) : [...p, e.id]));
              const course = state.courses?.[e.courseId];
              return (
                <div key={e.id} className="topic-item" onClick={pick}>
                  <Tick checked={picked.includes(e.id)} label={e.title} onChange={pick} />
                  <span className="topic-title">
                    <bdi>{e.title}</bdi>
                    <span className="xp-sub">{dueText(e.dueDate, t)}{course && !course.deletedAt ? ` · ${course.name}` : ''}</span>
                  </span>
                </div>
              );
            })}
            {tried && !chosen.length && <p className="kit-error"><Icon name="alert" size={16} />{t('xp.pickExam')}</p>}
          </section>

          {chosen.map((e) => (
            <ExamTopics key={e.id} exam={e} logged={loggedFor(state, e.id)} topics={topicsOf(e)} isOn={isOn} blockMin={prefs.blockMin}
              onToggle={(tp) => setTicks((s) => ({ ...s, [tp.id]: !isOn(tp) }))}
              onAdd={(title) => setAdded((s) => [...s, { id: crypto.randomUUID(), examId: e.id, title }])}
              per={perOf(e)} onPer={(n) => setPer((s) => ({ ...s, [e.id]: n }))} />
          ))}

          {earlier.length > 0 && (
            <div>
              {replaceable.length > 0 && <Switch label={t('xp.replace')} helper={t('xp.replaceHelp', { count: replaceable.length })} checked={replace} onChange={setReplace} />}
              {!native && <button type="button" className="kit-btn xp-gap" onClick={() => exportBlocks(earlier)}>{t('xp.exportCurrent')}</button>}
            </div>
          )}

          <section className="xp-fields">
            <SectionHeader label={t('xp.when')} />
            {!hasLessons && <Note>{t('xp.noLessons')}</Note>}
            <div className="kit-pair">
              <TimeField label={t('xp.from')} value={times.from} step={900} onChange={(x) => setTimes((s) => ({ ...s, from: x }))} />
              <TimeField label={t('xp.to')} value={times.to} step={900} onChange={(x) => setTimes((s) => ({ ...s, to: x }))}
                error={timesOk ? undefined : t('xp.toEarly')} />
            </div>
            <ChipGroup label={t('xp.blockLength')} value={prefs.blockMin} onChange={setBlockMin}
              options={BLOCK_CHOICES.map((n) => ({ value: n, label: fmtDuration(n) }))} />
            <div>
              <Stepper label={t('xp.dailyMax')} value={prefs.dailyMax} min={minDaily} max={DAILY_MAX} step={30} format={fmtDuration}
                onChange={(n) => setPref('dailyMax', n)} />
              {/* Not the stepper's helper: that is replaced at its lowest and highest value. */}
              {perDay * prefs.blockMin !== prefs.dailyMax && (
                <p className="kit-helper xp-gap" role="status">{t('xp.dailyMaxFits', { count: perDay, time: fmtDuration(perDay * prefs.blockMin) })}</p>
              )}
            </div>
            <ChipGroup multi label={t('xp.freeDays')} value={prefs.freeDays} onChange={(v) => setPref('freeDays', v)}
              options={dayNames.map((label, i) => ({ value: (weekStart + i) % 7, label }))} />
          </section>
        </>
      )}

      {step === 'plan' && (
        <>
          <div ref={headRef} tabIndex={-1} className="xp-head">
            <p className="xp-sum">{blocks.length ? t('xp.summary', { count: blocks.length, time: fmtDuration(total) }) : t('xp.emptyPlan')}</p>
            {blocks.length > 0 && <p className="kit-helper">{fmtDateRange(days[0], days.at(-1))}</p>}
          </div>
          {issues.length + kept.length > 0 && (
            <div className="xp-issues">
              {issues.map((x) => <Note key={`${x.code}${x.examId || ''}`}>{issueText(x)}</Note>)}
              {kept.map((e) => <Note key={`kept${e.id}`}>{t('xp.kept', { exam: e.title })}</Note>)}
            </div>
          )}
          {blocks.length > 0 && <p className="kit-helper">{t('xp.notSaved')}</p>}
          {removed.length > 0 && (
            <div className="xp-removed">
              {removed.map((b) => (
                <button key={b.key} type="button" className="kit-btn xp-back" onClick={() => putBack(b)}>
                  <span>{t('xp.putBack', { title: titleOf(b) })}<span className="xp-sub">{fieldDate(b.iso, locale)} · <bdi>{clock(b.startMin)}</bdi></span></span>
                </button>
              ))}
            </div>
          )}
          <ul className="xp-list">
            {blocks.map((b, i) => (
              <li key={b.key}>
                {b.iso !== blocks[i - 1]?.iso && <h3 className="xp-day">{fieldDate(b.iso, locale)}</h3>}
                <BlockRow block={b} title={titleOf(b)} color={state.courses?.[b.courseId]?.color} problem={problemOf(b)}
                  open={openKey === b.key} onOpen={() => toggle(b.key)} onChange={(patch) => change(b.key, patch)} onRemove={() => remove(b)} />
              </li>
            ))}
          </ul>
        </>
      )}

      {step === 'done' && (
        <>
          <div ref={headRef} tabIndex={-1} className="xp-head">
            <p className="xp-sum">{t('xp.done', { count: saved.length })}</p>
            <p className="kit-helper">{t('xp.doneBody')}</p>
          </div>
          {native ? <p className="kit-helper">{t('cal.exportNative')}</p> : (
            <div>
              <button type="button" className="kit-btn" onClick={() => exportBlocks(saved)}><Icon name="calendar" size={18} />{t('xp.exportBtn')}</button>
              <p className="kit-helper xp-gap">{t('xp.exportHelp')}</p>
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}
