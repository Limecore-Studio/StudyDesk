// StudyDesk#528 — a delete question whose number stays true. `build` says what
// would be deleted now (or null when nothing is left to delete). A sync or a
// refresh can change that while the question is on screen, so it is built again
// after the answer, and asked again if its words changed.
//
// `build` returns { message, title, confirmLabel, ...what the caller needs },
// and may be async. Resolves to the last build once it is confirmed, else null.
export async function askCurrent(confirm, build) {
  let q = await build();
  while (q) {
    const { message, title, confirmLabel } = q;
    if (!(await confirm(message, { title, confirmLabel }))) return null;
    const now = await build();
    if (now && now.message === message && now.title === title) return now;
    q = now;
  }
  return null;
}
