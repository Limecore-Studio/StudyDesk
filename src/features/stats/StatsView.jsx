import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { overallAverage } from '../../lib/gpa.js';
import { scaleFor } from '../../lib/gradeScale.js';
import { trendScaleInfo } from '../../lib/gradeTrend.js';
import { preferredDayStart, studyDayKey, todayStudyDayKey, shiftDayKey } from '../../lib/studyDay.js';
import { studyWeekKey, userWeekStart } from '../../lib/studyWeek.js';
import { fmtDuration, fmtHours, fmtNum } from '../../lib/units.js';
import { isWork, studyOnly } from '../../lib/sessionActivity.js';
import '../../i18n/workStrings.js';
import { breakAwareStreak, breakDays } from '../../lib/breaks.js';
import { getBreaks, subscribeBreaks, refreshBreaks } from '../../lib/breakStore.js';
import '../../i18n/breakStrings.js'; // breaks.* (loaded on demand)

// ── BUG-21: Study Statistics Dashboard ───────────────────────────────────────
//
// StudyDesk is now the only home for study data (NCC's studies overview was
// removed in v1.3). This view surfaces what the user can no longer see in the
// hub: weekly study load, where the time goes (subject split), consistency
// (streak), and where the GPA is trending. All data is already local +
// synced — this is a pure read/derive surface. Cream-paper aesthetic, in line
// with the rest of the app.

const css = `
.st-wrap{padding:16px 24px 80px;max-width:820px;margin:0 auto;}
.st-card{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:16px 18px;margin-bottom:14px;}
.st-card-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:14px;}
.st-card-title{font-family:var(--font-mono);font-size:10px;letter-spacing:0.12em;text-transform:uppercase;color:var(--muted2);}
.st-card-note{font-family:var(--font-mono);font-size:10px;color:var(--muted);letter-spacing:0.04em;}
.st-hero{display:flex;align-items:flex-end;gap:8px;margin-bottom:2px;}
.st-hero-val{font-family:var(--font-display);font-size:42px;font-weight:600;line-height:0.95;letter-spacing:-0.02em;}
.st-hero-unit{font-family:var(--font-mono);font-size:12px;color:var(--muted);margin-bottom:5px;}
.st-delta{font-family:var(--font-mono);font-size:11px;letter-spacing:0.03em;}
.st-delta.up{color:#2e7d52;}
.st-delta.down{color:#b06a2c;}
.st-delta.flat{color:var(--muted);}

/* Weekly bars */
.st-work{font-size:12px;color:var(--muted);margin-top:12px;}
.st-weeks{display:flex;align-items:flex-end;gap:10px;height:96px;margin-top:6px;}
.st-week{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end;}
.st-week-bar{width:100%;max-width:38px;background:var(--text);border-radius:4px 4px 0 0;min-height:3px;transition:height 200ms var(--ease-settle,ease);}
.st-week-bar.current{background:var(--accent,#7a7570);}
.st-week-label{font-family:var(--font-mono);font-size:9px;color:var(--muted2);letter-spacing:0.04em;}
.st-week-val{font-family:var(--font-mono);font-size:9px;color:var(--muted);}

/* Subject split */
.st-split-row{display:flex;align-items:center;gap:10px;margin-bottom:9px;}
.st-split-pip{width:9px;height:9px;border-radius:50%;flex-shrink:0;}
.st-split-name{flex:1;min-width:0;font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.st-split-bar-track{flex:2;height:8px;background:var(--surface2);border-radius:4px;overflow:hidden;}
.st-split-bar-fill{height:100%;border-radius:4px;}
.st-split-val{font-family:var(--font-mono);font-size:10px;color:var(--muted);white-space:nowrap;min-width:52px;text-align:end;}
/* #381 (C5) phone fit: the note drops under its title instead of wrapping
   beside it, and a course's bar takes its own line so the name keeps the
   row's width. */
@media (max-width:480px){
  .st-wrap{padding-inline:16px;}
  .st-card{padding:14px;}
  .st-card-head{flex-wrap:wrap;row-gap:4px;}
  .st-split-row{display:grid;grid-template-columns:9px minmax(0,1fr) auto;column-gap:10px;row-gap:5px;}
  .st-split-bar-track{grid-column:2 / 4;grid-row:2;}
}

/* Streak */
.st-streak-dots{display:flex;gap:5px;margin-top:10px;flex-wrap:wrap;}
.st-streak-dot{width:13px;height:13px;border-radius:3px;background:var(--surface2);border:1px solid var(--border);}
.st-streak-dot.on{background:var(--text);border-color:var(--text);}
/* StudyDesk#365: a break day, stepped over rather than missed. */
.st-streak-dot.rest{background:transparent;border-style:dotted;border-color:var(--muted2);}

/* GPA trend */
.st-gpa-line{margin-top:8px;}
.st-empty{padding:14px 2px;font-size:13px;color:var(--muted);}
`;

// `dayKey` used to live here, local and correct, while SessionsView and
// TimerView each had their own UTC version. One module now answers the
// question for all three — and answers it with the user's day boundary
// rather than midnight. See lib/studyDay.js (#54).

export default function StatsView({ state }) {
  const { t } = useTranslation();
  const mode = state.gradeMode || 'ib';
  // Read once per mount rather than per render: this is a localStorage-backed
  // preference that only Settings writes, and re-reading it mid-render would
  // make the streak a function of something React cannot see change.
  const dayStart = useMemo(() => preferredDayStart(), []);

  const breakList = useSyncExternalStore(subscribeBreaks, getBreaks);
  useEffect(() => { refreshBreaks().catch(() => {}); }, []);
  const logged = useMemo(
    () => (state.studySessions || []).filter((s) => !s.deletedAt && s.startedAt),
    [state.studySessions],
  );
  // StudyDesk#415: work is recorded, but these are study stats.
  const sessions = useMemo(() => studyOnly(logged), [logged]);

  // ── Weekly study load: current week + the prior 4 ─────────────────────────
  const weekly = useMemo(() => {
    // StudyDesk#246: weeks start on the user's week start (as the calendar
    // and the timer do) and are made of study days, not Monday midnights.
    const ws = userWeekStart();
    const thisWeek = studyWeekKey(new Date(), dayStart, ws);
    const weeks = [];
    for (let i = 4; i >= 0; i--) weeks.push({ key: shiftDayKey(thisWeek, -7 * i), minutes: 0 });
    const byKey = new Map(weeks.map((w) => [w.key, w]));
    for (const s of sessions) {
      const w = byKey.get(studyWeekKey(s.startedAt, dayStart, ws));
      if (w) w.minutes += Number(s.durationMinutes) || 0;
    }
    const work = logged.filter((s) => isWork(s) && studyWeekKey(s.startedAt, dayStart, ws) === thisWeek)
      .reduce((n, s) => n + (Number(s.durationMinutes) || 0), 0);
    const current = weeks[weeks.length - 1].minutes;
    const priors = weeks.slice(0, 4);
    const priorAvg = priors.reduce((a, w) => a + w.minutes, 0) / 4;
    const max = Math.max(1, ...weeks.map((w) => w.minutes));
    return { weeks, current, priorAvg, max, work };
  }, [sessions, logged, dayStart]);

  // ── Subject split (last 30 days) ──────────────────────────────────────────
  const split = useMemo(() => {
    const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 29); cutoff.setHours(0, 0, 0, 0);
    const bySubject = new Map();
    let total = 0;
    for (const s of sessions) {
      if (new Date(s.startedAt) < cutoff) continue;
      const key = s.subjectId || '__general__';
      const mins = Number(s.durationMinutes) || 0;
      bySubject.set(key, (bySubject.get(key) || 0) + mins);
      total += mins;
    }
    const rows = Array.from(bySubject.entries())
      .map(([key, minutes]) => {
        const course = key === '__general__' ? null : state.courses?.[key];
        return {
          key,
          name: course?.name || null, // null → rendered as t('st.generalStudy')
          color: course?.color || '#a8a29a',
          minutes,
        };
      })
      .sort((a, b) => b.minutes - a.minutes);
    return { rows, total };
  }, [sessions, state.courses]);

  // ── Study streak: consecutive days (ending today/yesterday) with ≥1 session ─
  //
  // #54 — days are STUDY days, not calendar days: with a 4am boundary the
  // 01:00 session that ends a long night counts for the night, not for the
  // morning after. Whether that changes anything is the user's call and
  // nobody else's, so the default (midnight) leaves this exactly as it was.
  //
  // Walking by key rather than by Date is what makes the streak survive a DST
  // transition; `shiftDayKey` explains why.
  // StudyDesk#365: a break day with no study neither counts nor ends the
  // streak (lib/breaks.js); a day studied during a break still counts.
  const streak = useMemo(() => {
    const days = new Set(sessions.map((s) => studyDayKey(s.startedAt, dayStart)).filter(Boolean));
    return breakAwareStreak(days, todayStudyDayKey(dayStart), shiftDayKey, breakDays(breakList));
  }, [sessions, dayStart, breakList]);

  // ── GPA trend: cumulative GPA per month over the trailing window ───────────
  const gpaTrend = useMemo(() => {
    // Include archived courses: this trend is HISTORICAL, so archiving a
    // finished semester must NOT retroactively erase its grades from past
    // months' data points (they're only soft-flagged, not deleted).
    const trendCourses = Object.values(state.courses || {}).filter((c) => !c.deletedAt);
    const coursesMap = {};
    for (const c of trendCourses) coursesMap[c.id] = c;
    const grades = (state.grades || []).filter((g) => !g.deletedAt && g.date);
    if (grades.length === 0) return { points: [], min: 0, max: 0 };

    // Bucket grades by month, build cumulative GPA at each month boundary.
    const months = Array.from(new Set(grades.map((g) => g.date.slice(0, 7)))).sort();
    const points = months.map((m) => {
      const upTo = grades.filter((g) => g.date.slice(0, 7) <= m);
      // v1.19 (#178) — the same average the Grades screen shows, report grades included.
      return { month: m, gpa: overallAverage(coursesMap, upTo, mode, scaleFor(mode, state.customScale)).value };
    }).filter((p) => Number.isFinite(p.gpa) && p.gpa > 0);

    const vals = points.map((p) => p.gpa);
    return { points, min: Math.min(...vals), max: Math.max(...vals) };
  }, [state.courses, state.grades, mode, state.customScale]);

  // v1.20 (#219) — the card names the scale in use and draws "up" as better.
  const trendScale = useMemo(() => trendScaleInfo(mode, state.customScale, t), [mode, state.customScale, t]);

  // ── v1.4 AI debrief insights: avg comprehension + recurring confusion ──────
  const aiInsights = useMemo(() => {
    // Read-only "last 7 days" stats window: recomputing "now" per render is
    // harmless (no state derived from it, no instability the user can see), so
    // the react-hooks/purity guard is safe to waive for this one line.
    // eslint-disable-next-line react-hooks/purity
    const weekAgo = Date.now() - 7 * 86400000;
    const week = sessions.filter((s) => new Date(s.startedAt).getTime() >= weekAgo);
    const comps = week.map((s) => s.aiComprehension).filter((c) => typeof c === 'number');
    const avgComprehension = comps.length >= 2
      ? comps.reduce((a, b) => a + b, 0) / comps.length
      : null;
    // Confusion terms repeated across ≥2 sessions this week.
    const counts = new Map();
    for (const s of week) {
      const flags = Array.isArray(s.aiConfusionFlags) ? s.aiConfusionFlags : [];
      for (const f of new Set(flags.map((x) => String(x).toLowerCase().trim()).filter(Boolean))) {
        counts.set(f, (counts.get(f) || 0) + 1);
      }
    }
    const recurring = [...counts.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]);
    return { avgComprehension, comprehensionCount: comps.length, recurring };
  }, [sessions]);

  const fmtH = (mins) => fmtNum(mins / 60, 1);
  const deltaPct = weekly.priorAvg > 0
    ? Math.round(((weekly.current - weekly.priorAvg) / weekly.priorAvg) * 100)
    : null;

  const hasAnySessions = sessions.length > 0;
  const hasAiInsights = aiInsights.avgComprehension != null || aiInsights.recurring.length > 0;

  return (
    <>
      <style>{css}</style>
      <div className="st-wrap">

        {/* Weekly load */}
        <div className="st-card">
          <div className="st-card-head">
            <span className="st-card-title">{t('st.thisWeek')}</span>
            <span className="st-card-note">{t('st.vs4wk', { h: fmtH(weekly.priorAvg) })}</span>
          </div>
          <div className="st-hero">
            <span className="st-hero-val">{fmtH(weekly.current)}</span>
            <span className="st-hero-unit">{t('st.hours')}</span>
          </div>
          {deltaPct != null && (
            <div className={'st-delta ' + (deltaPct > 2 ? 'up' : deltaPct < -2 ? 'down' : 'flat')}>
              {deltaPct > 0 ? '↑' : deltaPct < 0 ? '↓' : '→'} {t('st.deltaVs', { pct: Math.abs(deltaPct) })}
            </div>
          )}
          <div className="st-weeks">
            {weekly.weeks.map((w, i) => {
              const isCurrent = i === weekly.weeks.length - 1;
              const h = Math.round((w.minutes / weekly.max) * 100);
              return (
                <div className="st-week" key={i}>
                  <div className="st-week-val">{w.minutes > 0 ? fmtHours(w.minutes) : ''}</div>
                  <div className={'st-week-bar' + (isCurrent ? ' current' : '')} style={{ height: `${Math.max(3, h)}%` }} />
                  <div className="st-week-label">{isCurrent ? t('st.now') : t('st.weeksAgo', { n: weekly.weeks.length - 1 - i })}</div>
                </div>
              );
            })}
          </div>
          {weekly.work > 0 && <div className="st-work">{t('wk.week', { total: fmtDuration(weekly.work) })}</div>}
        </div>

        {/* v1.4 — AI debrief insights */}
        {hasAiInsights && (
          <div className="st-card">
            <div className="st-card-head">
              <span className="st-card-title">{t('st.debrief')}</span>
              <span className="st-card-note">{t('st.debriefNote')}</span>
            </div>
            {aiInsights.avgComprehension != null && (
              <div className="st-hero" style={{ marginBottom: 4 }}>
                <span className="st-hero-val">{fmtNum(aiInsights.avgComprehension, 1)}</span>
                <span className="st-hero-unit">{t('st.avgComp')}</span>
              </div>
            )}
            {aiInsights.recurring.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {aiInsights.recurring.map(([term, n]) => (
                  <span
                    key={term}
                    style={{
                      fontSize: 12,
                      padding: '4px 9px',
                      borderRadius: 999,
                      border: '1px solid var(--border2)',
                      color: 'var(--text)',
                    }}
                    title={t('st.flaggedTimes', { n })}
                  >
                    {term} · {n}×
                  </span>
                ))}
              </div>
            )}
            {aiInsights.recurring.length > 0 && (
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 8 }}>
                {t('st.recurringNote')}
              </div>
            )}
          </div>
        )}

        {/* Subject split */}
        <div className="st-card">
          <div className="st-card-head">
            <span className="st-card-title">{t('st.timeWent')}</span>
            <span className="st-card-note">{t('st.last30', { h: fmtH(split.total) })}</span>
          </div>
          {split.rows.length === 0 ? (
            <div className="st-empty">{t('st.noSessions30')}</div>
          ) : (
            split.rows.map((r) => {
              const pct = split.total > 0 ? Math.round((r.minutes / split.total) * 100) : 0;
              return (
                <div className="st-split-row" key={r.key}>
                  <span className="st-split-pip" style={{ background: r.color }} />
                  <span className="st-split-name">{r.name || t('st.generalStudy')}</span>
                  <span className="st-split-bar-track">
                    <span className="st-split-bar-fill" style={{ width: `${pct}%`, background: r.color }} />
                  </span>
                  <span className="st-split-val">{fmtHours(r.minutes)} · {pct}%</span>
                </div>
              );
            })
          )}
        </div>

        {/* Streak */}
        <div className="st-card">
          <div className="st-card-head">
            <span className="st-card-title">{t('st.streak')}</span>
            <span className="st-card-note">{t('st.last14')}</span>
          </div>
          <div className="st-hero">
            <span className="st-hero-val">{streak.count}</span>
            <span className="st-hero-unit">{streak.count === 1 ? t('st.dayInRow') : t('st.daysInRow')}</span>
          </div>
          <div className="st-streak-dots" aria-hidden="true">
            {streak.last14.map((d, i) => (
              <span key={i} className={'st-streak-dot' + (d.on ? ' on' : d.rest ? ' rest' : '')} />
            ))}
          </div>
          {streak.last14.some((d) => d.rest) && <div className="st-card-note" style={{ marginTop: 8 }}>{t('breaks.streakNote')}</div>}
        </div>

        {/* GPA trend */}
        <div className="st-card">
          <div className="st-card-head">
            <span className="st-card-title">{trendScale.title}</span>
            <span className="st-card-note">{trendScale.note}</span>
          </div>
          {gpaTrend.points.length < 2 ? (
            <div className="st-empty">
              {t('st.trendNeedMore')}
            </div>
          ) : (
            <GpaSparkline points={gpaTrend.points} min={gpaTrend.min} max={gpaTrend.max} lowerIsBetter={trendScale.lowerIsBetter} />
          )}
        </div>

        {!hasAnySessions && gpaTrend.points.length === 0 && (
          <div className="st-empty" style={{ textAlign: 'center', paddingTop: 28 }}>
            {t('st.emptyAll')}
          </div>
        )}
      </div>
    </>
  );
}

function GpaSparkline({ points, min, max, lowerIsBetter = false }) {
  const W = 320, H = 90, padX = 8, padY = 12;
  // Pad the value range so a flat line doesn't sit on the floor/ceiling.
  const lo = Math.floor(min * 10) / 10 - 0.1;
  const hi = Math.ceil(max * 10) / 10 + 0.1;
  const span = Math.max(0.1, hi - lo);
  const n = points.length;
  const x = (i) => padX + (i / (n - 1)) * (W - padX * 2);
  // Up is always better: on a lower-is-better scale the smallest value is
  // drawn highest.
  const y = (v) => padY + (lowerIsBetter ? (v - lo) / span : 1 - (v - lo) / span) * (H - padY * 2);
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(p.gpa).toFixed(1)}`).join(' ');
  const last = points[n - 1];

  return (
    <div className="st-gpa-line">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" preserveAspectRatio="none" style={{ display: 'block' }}>
        <path d={path} fill="none" stroke="var(--text)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.gpa)} r={i === n - 1 ? 3.5 : 2} fill="var(--text)" />
        ))}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--muted2)' }}>
          {points[0].month}
        </span>
        <span style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 16 }}>
          {fmtNum(last.gpa, 2)}
        </span>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--muted2)' }}>
          {last.month}
        </span>
      </div>
    </div>
  );
}
