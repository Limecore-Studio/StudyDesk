// v1.9 Item 14a — the analytics dashboard.
//
// Three readings over data the app already has: grades over time per subject,
// a study-time heatmap, and whether study time and grades move together. All
// the maths lives in `lib/analytics.js` behind 65 assertions; this file draws.
//
// Hand-built SVG rather than a charting dependency, same reasoning as the
// calendar: two line charts and a grid of squares do not justify a library,
// its date handling and its theme system, in an app whose whole visual
// identity is one it would have to be fought into.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { gradeSeries, overallSeries, studyHeatmap, studyVsGrades, describeCorrelation } from '../../lib/analytics.js';
import { scaleFor } from '../../lib/gradeScale.js';
import { currentTerm } from '../../lib/gradesSummary.js';
import '../../i18n/gradesStrings.js'; // gv2.* (loaded on demand)
import { parseLocalDate, formatLocale, toLocalISO } from '../../lib/dates.js';
import { resolveWeekStart } from '../../lib/calendar.js';
import '../../styles/analytics.css';
import '../../lib/kit/kit.css';
import { fmtDuration, fmtNum } from '../../lib/units.js';

const H = 200;      // plot height
const PAD_L = 34;   // room for the y-axis labels
const PAD_R = 10;
const PAD_T = 12;
const PAD_B = 22;

/** Measured width, not a stretched viewBox. `preserveAspectRatio="none"` is
 *  fine on a 320px sparkline and wrong at 1200px, where it turns every point
 *  marker into an ellipse and every label into a smear. */
function useMeasuredWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width;
      if (width) setW(Math.round(width));
    });
    ro.observe(el);
    setW(Math.round(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const fmtMinutes = fmtDuration;

// ── Grade trend ────────────────────────────────────────────────────────────

const MARKS = ['circle', 'square', 'triangle'];
function Marker({ shape, x, y, fill, children }) {
  if (shape === 'square') return <rect x={x - 3} y={y - 3} width="6" height="6" fill={fill}>{children}</rect>;
  if (shape === 'triangle') return <path d={`M${x},${y - 3.6}L${x + 3.6},${y + 3}L${x - 3.6},${y + 3}Z`} fill={fill}>{children}</path>;
  return <circle cx={x} cy={y} r="3" fill={fill}>{children}</circle>;
}

/** StudyDesk#377 — Trends shows one line, the overall average, until the user
 *  asks to compare; then up to 3 courses, each with its colour, its own
 *  marker shape and an end label, so colour is never the only key. The y
 *  axis is oriented so better is up on every scale. */
function GradeTrend({ series, overall, termName, direction, locale, t }) {
  const [ref, w] = useMeasuredWidth();
  const [compare, setCompare] = useState([]);
  const [picking, setPicking] = useState(false);
  const shown = series.filter((s) => compare.includes(s.courseId));

  const bounds = useMemo(() => {
    const pts = [...overall.flatMap((r) => r.points), ...shown.flatMap((s) => s.points)];
    if (!pts.length) return null;
    const times = pts.map((p) => parseLocalDate(p.date).getTime());
    const vals = pts.map((p) => p.mean);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi - lo < 0.5) { const mid = (hi + lo) / 2; lo = mid - 0.5; hi = mid + 0.5; }
    const pad = (hi - lo) * 0.12;
    return { t0: Math.min(...times), t1: Math.max(...times), lo: lo - pad, hi: hi + pad, first: pts.reduce((a, b) => (a.date < b.date ? a : b)).date, last: pts.reduce((a, b) => (a.date > b.date ? a : b)).date };
  }, [overall, shown]);

  const toggle = (id) => setCompare((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 3 ? [...prev, id] : prev));

  const plotW = Math.max(0, w - PAD_L - PAD_R);
  const plotH = H - PAD_T - PAD_B;
  const x = (date) => {
    if (!bounds || bounds.t1 === bounds.t0) return PAD_L + plotW / 2;
    return PAD_L + ((parseLocalDate(date).getTime() - bounds.t0) / (bounds.t1 - bounds.t0)) * plotW;
  };
  const up = (v) => (v - bounds.lo) / (bounds.hi - bounds.lo); // 0..1, 1 = high value
  const y = (v) => PAD_T + (1 - (direction === 'down' ? 1 - up(v) : up(v))) * plotH;
  const ticks = bounds ? [bounds.lo, (bounds.lo + bounds.hi) / 2, bounds.hi] : [];
  const fmtDay = (d) => parseLocalDate(d).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const path = (pts) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.date).toFixed(1)},${y(p.mean).toFixed(1)}`).join(' ');
  const comparing = shown.length > 0;

  return (
    <section className="an-card">
      <div className="an-head">
        <h3 className="an-title">{t('an.gradeTrend')}</h3>
        <div className="an-sub">{comparing ? t('an.gradeTrendSub') : t('gv2.overall')}</div>
      </div>

      <div className="an-plot" ref={ref}>
        {w > 0 && bounds && (
          <svg width={w} height={H} role="img" aria-label={t('an.gradeTrend')}>
            {ticks.map((v, i) => (
              <g key={i}>
                <line x1={PAD_L} x2={w - PAD_R} y1={y(v)} y2={y(v)} className="an-grid" />
                <text x={PAD_L - 6} y={y(v) + 3} className="an-axis" textAnchor="end">{fmtNum(v, 1)}</text>
              </g>
            ))}
            {/* One subpath per term, a dashed boundary where the next begins. */}
            {overall.map((run, i) => (
              <g key={run.key}>
                {i > 0 && (
                  <>
                    <line x1={x(run.points[0].date)} x2={x(run.points[0].date)} y1={PAD_T} y2={H - PAD_B} className="an-term-rule" />
                    <text x={x(run.points[0].date) + 4} y={PAD_T + 8} className="an-axis">{run.label || termName}</text>
                  </>
                )}
                {run.points.length > 1 && (
                  <path d={path(run.points)} fill="none" stroke={comparing ? 'var(--muted)' : 'var(--text)'}
                    strokeWidth={comparing ? 1.5 : 2} strokeDasharray={comparing ? '4 3' : undefined} strokeLinejoin="round" strokeLinecap="round" />
                )}
                {!comparing && run.points.map((p, j) => (
                  <circle key={j} cx={x(p.date)} cy={y(p.mean)} r="2.6" fill="var(--text)">
                    <title>{`${fmtDay(p.date)} · ${fmtNum(p.mean, 2)}`}</title>
                  </circle>
                ))}
              </g>
            ))}
            {shown.map((s) => {
              const stroke = s.color || 'var(--muted)';
              const shape = MARKS[compare.indexOf(s.courseId)] || 'circle';
              const last = s.points[s.points.length - 1];
              return (
                <g key={s.courseId}>
                  {s.points.length > 1 && <path d={path(s.points)} fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
                  {s.points.map((p, i) => (
                    <Marker key={i} shape={shape} x={x(p.date)} y={y(p.mean)} fill={stroke}>
                      <title>{`${s.name} · ${fmtDay(p.date)} · ${t('an.gradeWas', { grade: p.grade })}`}</title>
                    </Marker>
                  ))}
                  <text x={x(last.date) - 6} y={y(last.mean) - 8} className="an-end-label" textAnchor="end">{s.name}</text>
                </g>
              );
            })}
            <text x={PAD_L} y={H - 6} className="an-axis">{parseLocalDate(bounds.first).toLocaleDateString(locale, { month: 'short', year: '2-digit' })}</text>
            <text x={w - PAD_R} y={H - 6} className="an-axis" textAnchor="end">{parseLocalDate(bounds.last).toLocaleDateString(locale, { month: 'short', year: '2-digit' })}</text>
          </svg>
        )}
        {!bounds && <div className="an-empty">{t('gv2.trendStart')}</div>}
      </div>

      {series.length > 0 && (
        <div className="an-compare">
          {comparing || picking ? (
            <>
              <div className="an-compare-head">
                <span className="an-compare-label">{t('gv2.compare')}</span>
                <span className="an-compare-hint">{t('gv2.upTo3')}</span>
                <button type="button" className="kit-btn kit-btn--text" onClick={() => { setCompare([]); setPicking(false); }}>{t('gv2.overallOnly')}</button>
              </div>
              <div className="an-legend" role="group" aria-label={t('gv2.compare')}>
                {series.map((s) => {
                  const on = compare.includes(s.courseId);
                  return (
                    <button key={s.courseId} type="button" className={`an-key${on ? '' : ' off'}`} aria-pressed={on}
                      disabled={!on && compare.length >= 3} onClick={() => toggle(s.courseId)}>
                      <span className="an-key-pip" style={{ background: s.color || 'var(--muted2)' }} />
                      {s.name}
                      <span className="an-key-n">{t('an.nGrades', { n: s.n })}</span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="an-compare-head">
              <button type="button" className="kit-btn kit-btn--quiet" onClick={() => setPicking(true)}>{t('gv2.compare')}</button>
              <span className="an-compare-hint">{t('gv2.upTo3')}</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Heatmap({ data, locale, t }) {
  // Column-major weeks so the grid reads like a contribution graph: each
  // column is a week, each row a weekday.
  const weeks = useMemo(() => {
    const cols = [];
    let col = [];
    for (const cell of data.cells) {
      col.push(cell);
      if (col.length === 7) { cols.push(col); col = []; }
    }
    // Only the LAST column is ever short, and it is short because the current
    // week has not finished yet — days that have not happened. The first
    // column needs no padding at all now that the window snaps to a week
    // boundary, which is what removed the stray lone square.
    if (col.length) { while (col.length < 7) col.push(null); cols.push(col); }
    return cols;
  }, [data.cells]);

  return (
    <section className="an-card">
      <div className="an-head">
        <h3 className="an-title">{t('an.heatmap')}</h3>
        <div className="an-sub">{t('an.heatmapSub', { total: fmtMinutes(data.total) })}</div>
      </div>
      <div className="an-heat-wrap">
        <div className="an-heat" style={{ gridTemplateColumns: `repeat(${weeks.length}, 1fr)` }}>
          {weeks.map((col, ci) => (
            <div className="an-heat-col" key={ci}>
              {col.map((cell, ri) => (cell ? (
                <div
                  key={cell.iso}
                  className={`an-heat-cell lv${cell.level}`}
                  title={`${parseLocalDate(cell.iso).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })} — ${cell.minutes ? fmtMinutes(cell.minutes) : t('an.noStudy')}`}
                />
              ) : <div key={`p${ri}`} className="an-heat-cell empty" />))}
            </div>
          ))}
        </div>
      </div>
      <div className="an-scale">
        <span>{t('an.less')}</span>
        {[0, 1, 2, 3, 4].map((l) => <span key={l} className={`an-heat-cell lv${l}`} />)}
        <span>{t('an.more')}</span>
        {data.max > 0 && <span className="an-scale-max">{t('an.busiest', { total: fmtMinutes(data.max) })}</span>}
      </div>
    </section>
  );
}

// ── Correlation ────────────────────────────────────────────────────────────

function Correlation({ data, t }) {
  // StudyDesk#377: one muted line until a course has enough pairs; then the
  // card returns with only the courses that qualify.
  const ready = data.perSubject.filter((s) => describeCorrelation(s.r, s.n) !== 'insufficient');
  if (!ready.length) return <p className="an-later">{t('gv2.corrLater')}</p>;
  return (
    <section className="an-card">
      <div className="an-head">
        <h3 className="an-title">{t('an.correlation')}</h3>
        <div className="an-sub">{t('an.correlationSub', { days: data.windowDays })}</div>
      </div>
      {ready.map((s) => {
        const verdict = describeCorrelation(s.r, s.n);
        return (
          <div className="an-corr" key={s.subjectId}>
            <span className="an-key-pip" style={{ background: s.color || 'var(--muted2)' }} />
            <span className="an-corr-name">{s.name}</span>
            <span className={`an-corr-verdict v-${verdict}`}>{t(`an.verdict.${verdict}`)}</span>
            <span className="an-corr-n">
              {verdict === 'insufficient'
                ? t('an.nPoints', { n: s.n })
                : t('an.rValue', { r: fmtNum(s.r, 2), n: s.n })}
            </span>
          </div>
        );
      })}
      {/* Stated on the surface, not buried in a tooltip: this is a small
          sample and a correlation is not a cause. Leaving it off would let a
          student conclude that studying does not help because one course of
          six grades says so. */}
      <p className="an-caveat">{t('an.caveat')}</p>
    </section>
  );
}

// ── View ───────────────────────────────────────────────────────────────────

export default function AnalyticsView({ state }) {
  const { t } = useTranslation();
  const locale = formatLocale();
  // Same week-start resolution the calendar uses, so the heatmap's rows and
  // the calendar's columns cannot disagree about which day a week begins on.
  const weekStart = useMemo(() => resolveWeekStart(locale), [locale]);
  const series = useMemo(() => gradeSeries(state), [state]);
  const heat = useMemo(() => studyHeatmap(state, 182, undefined, weekStart), [state, weekStart]);
  const corr = useMemo(() => studyVsGrades(state), [state]);
  const overall = useMemo(() => overallSeries(state), [state]);
  const mode = state.gradeMode || 'ib';
  const direction = mode === 'custom' ? (scaleFor(mode, state.customScale).direction || 'up') : 'up';
  const termName = currentTerm(state.academicTerms, toLocalISO(new Date()))?.name || '';

  return (
    <div className="an">
      <GradeTrend series={series} overall={overall} termName={termName} direction={direction} locale={locale} t={t} />
      <Heatmap data={heat} locale={locale} t={t} />
      <Correlation data={corr} t={t} />
    </div>
  );
}
