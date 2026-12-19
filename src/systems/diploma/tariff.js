// A-levels: UCAS Tariff points (StudyDesk#413). The points per grade are the
// published UCAS values (definitions/alevel.json cites the table). Only A
// levels are covered; AS and other qualifications are not.

export function defaultInput() {
  return { entries: [] }; // [{grade: 'A*'}]
}

export function compute(params, input) {
  const rows = (input?.entries ?? []).slice(0, params.maxEntries)
    .map((e) => ({ grade: e.grade, points: params.points[e.grade] ?? null }))
    .filter((r) => r.points !== null);
  return { rows, total: rows.reduce((s, r) => s + r.points, 0), count: rows.length };
}
