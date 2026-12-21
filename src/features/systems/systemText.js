// StudyDesk#447 — a school system's name and notes in the reader's language.
// The definitions (src/systems/definitions) hold the English; the other
// languages live in i18n/systemsStrings.json (systemText.test.js keeps them
// in step).
import '../../i18n/systemsStrings.js'; // sys.*

export const systemName = (t, system) => t(`sys.names.${system.id}`, { defaultValue: system.name });

/** A note shared by several systems is one string; a system's own wins. */
export const systemNote = (t, system, block, text) =>
  t([`sys.notes.${system.id}_${block}`, `sys.notes.${block}`], { defaultValue: text });
