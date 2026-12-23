// StudyDesk#490 — which events that left a feed may take their assignment with
// them. A feed that lists a moving range of dates drops old events that nobody
// withdrew, so a refresh never deletes an assignment that is due today or past,
// done, or has a file (owner's rule). Pure but for `serverTouched`.

/**
 * @param {{item: object, ids: string[]}[]} gone  Each missing event with the ids of its rows.
 * @returns {Promise<{remove: string[], keep: object[]}>} row ids to delete, and the
 *   items to stay in the feed's stored list.
 */
export async function withdrawnRows(gone, { assignments = [], attachments = [], today, serverTouched }) {
  const rows = new Map(assignments.map((a) => [a.id, a]));
  const past = (day) => Boolean(day) && day <= today;
  const kept = (id) => {
    const a = rows.get(id);
    return Boolean(a?.done) || past(a?.dueDate) || attachments.some((f) => !f.deletedAt && f.assignmentId === id);
  };
  let free = gone.filter((g) => !past(g.item.dueDate) && !g.ids.some(kept));
  const keep = gone.filter((g) => g.ids.length && !free.includes(g));

  // Another device may have ticked one or attached a file since the last pull.
  // If the server cannot be asked, keep them; a later refresh asks again.
  const asked = free.flatMap((g) => g.ids);
  if (serverTouched && asked.length) {
    let touched = null;
    try { touched = await serverTouched(asked, today); } catch { /* keep */ }
    const held = free.filter((g) => !touched || g.ids.some((id) => touched.has(id)));
    keep.push(...held);
    free = free.filter((g) => !held.includes(g));
  }
  return { remove: free.flatMap((g) => g.ids), keep: keep.map((g) => g.item) };
}
