// Cumulative GPA, unweighted and weighted, by credits (StudyDesk#413).
//
// The ladder from percent to grade points and the weighted-course bonuses are
// a CONVENTION (definitions/us.json says so): no official US standard exists,
// and schools differ. The ladder is the same one lib/gpa.js and NCC use, so
// the figure here matches the average the app already shows.

export function defaultInput() {
  return { levels: {} }; // courseId -> level id
}

export function pointsFor(percent, params) {
  for (const step of params.ladder) if (percent >= step.min) return step.points;
  return 0;
}

/** @param courses [{id, name, credits, percent}] — from the app's own courses */
export function compute(params, input, courses) {
  const levelOf = (c) => params.levels.find((l) => l.id === input?.levels?.[c.id]) ?? params.levels[0];
  const rows = (courses ?? [])
    .filter((c) => Number.isFinite(c.percent) && c.credits > 0)
    .map((c) => {
      const base = pointsFor(c.percent, params);
      const lvl = levelOf(c);
      // The bonus rewards a passing grade only; an F stays 0.
      const weighted = base > 0 ? base + lvl.bonus : base;
      return { id: c.id, name: c.name, credits: c.credits, percent: c.percent, base, weighted, level: lvl.id };
    });
  const credits = rows.reduce((s, r) => s + r.credits, 0);
  const avg = (key) => (credits > 0 ? rows.reduce((s, r) => s + r[key] * r.credits, 0) / credits : null);
  return { rows, credits, unweighted: avg('base'), weighted: avg('weighted'), scaleMax: params.scaleMax };
}
