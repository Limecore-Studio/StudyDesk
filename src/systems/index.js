// School systems (StudyDesk#411, Suite v2).
//
// A school system is DATA: one versioned JSON file per system in
// ./definitions/. Adding a country is adding a file there (and, when it has
// grade kinds or a diploma calculator, filling those blocks in), with no code
// path to touch: this module reads the whole folder at build time.
//
// A definition says, for that system:
//   order     where it sits in the lists (the owner's order for v2.0).
//   scale     which grade scale it uses: { mode, custom } in the shape the app
//             already stores (lib/gradeScale.js), so choosing a system is just
//             "set the scale, remember which system it was".
//   kinds     (#412) { ids, defaultWeights }: which kinds of grades the system
//             offers (from the shared vocabulary in lib/courseAverage.js), and the
//             default weights if a sourced rule exists (else null).
//   diploma   (#413) the final-diploma calculator, or null.
//   sources   where each rule comes from, citing the official document, its
//             edition and the section. `verification` says per block how sure
//             that is: 'official' (read in the official text), 'secondary'
//             (confirmed only by non-official sources, so check it by hand),
//             'convention' (no official rule exists).
//
// See ./README.md for how to add one.
import { normalizeScale } from '../lib/gradeScale.js';
import { KIND_IDS, cleanKindWeights } from '../lib/courseAverage.js';
import { validateDiploma } from './diploma/index.js';

const files = import.meta.glob('./definitions/*.json', { eager: true, import: 'default' });

export const VERIFICATION = ['official', 'secondary', 'convention'];

/** Every definition, in a stable order (by id). */
export const SYSTEMS = Object.freeze(
  Object.values(files).sort((a, b) => (a.order - b.order) || a.id.localeCompare(b.id)),
);

export const SYSTEM_IDS = SYSTEMS.map((s) => s.id);

export function getSystem(id) {
  return SYSTEMS.find((s) => s.id === id) ?? null;
}

// JSON with sorted keys, so two objects compare by content, not key order.
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

/** What gets stored about a choice: which system, and which version of its
 *  rules was current. Calculators read the CURRENT definition; the version is
 *  there so a later release can tell "chosen under older rules". */
export function systemRef(id) {
  const s = getSystem(id);
  return s ? { id: s.id, v: s.version } : null;
}

/** The CHOOSE_SCHOOL_SYSTEM action for a system: the choice plus the scale it
 *  sets (the reducer is not given the registry, see appReducer.js). */
export function chooseAction(system) {
  const { mode, custom } = scaleOfSystem(system);
  return { type: 'CHOOSE_SCHOOL_SYSTEM', system: { id: system.id, v: system.version }, mode, custom };
}

/** Coerce anything stored or synced into a ref, or null. */
export function normalizeRef(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const s = getSystem(raw.id);
  if (!s) return null;
  const v = Number(raw.v);
  return { id: s.id, v: Number.isInteger(v) && v > 0 ? v : s.version };
}

/** The { mode, custom } this system sets, ready for SET_GRADE_MODE and
 *  SET_CUSTOM_SCALE. */
export function scaleOfSystem(system) {
  const { mode, custom } = system.scale;
  return { mode, custom: mode === 'custom' ? normalizeScale(custom) : null };
}

/** True while the app's current scale is still the one the system sets, so the
 *  UI can say "you changed the scale" once someone has edited it by hand. */
export function scaleMatchesSystem(system, mode, custom) {
  const want = scaleOfSystem(system);
  if (want.mode !== mode) return false;
  return mode !== 'custom' || stable(want.custom) === stable(normalizeScale(custom));
}

/** Problems with a definition, as readable strings; empty when it is sound.
 *  Run over every definition by systems.test.js, so a data change that breaks
 *  the contract fails CI rather than a user's Grades screen. */
export function validateSystem(def) {
  const bad = [];
  const need = (ok, msg) => { if (!ok) bad.push(msg); };
  need(def && typeof def === 'object', 'not an object');
  if (!def || typeof def !== 'object') return bad;
  need(/^[a-z][a-z0-9-]{1,23}$/.test(def.id ?? ''), 'id must be lower-case letters, digits and dashes');
  need(Number.isInteger(def.version) && def.version >= 1, 'version must be a whole number from 1');
  need(Number.isInteger(def.order), 'order must be a whole number');
  need(typeof def.name === 'string' && def.name.length > 0 && def.name.length <= 40, 'name is required (up to 40 characters)');
  need(Array.isArray(def.regions) && def.regions.every((r) => /^[A-Z]{2}$/.test(r)), 'regions must be ISO 3166 country codes');
  need(/^\d{4}-\d{2}-\d{2}$/.test(def.checkedOn ?? ''), 'checkedOn must be a date (YYYY-MM-DD)');

  const scale = def.scale;
  need(scale && ['ib', 'us', 'custom'].includes(scale.mode), 'scale.mode must be ib, us or custom');
  if (scale?.mode === 'custom') {
    need(stable(normalizeScale(scale.custom)) === stable(scale.custom), 'scale.custom must already be in normalised form (see lib/gradeScale.js normalizeScale)');
  } else if (scale) {
    need(scale.custom == null, 'scale.custom must be null unless mode is custom');
  }

  const v = def.verification;
  need(v && VERIFICATION.includes(v.scale), 'verification.scale must be one of ' + VERIFICATION.join(', '));
  const sources = Array.isArray(def.sources) ? def.sources : null;
  need(sources, 'sources must be a list (empty only when every block is a convention)');
  const ids = new Set();
  for (const s of sources ?? []) {
    need(s.id && !ids.has(s.id), 'every source needs a unique id');
    ids.add(s.id);
    need(typeof s.title === 'string' && s.title, `source ${s.id}: title`);
    need(typeof s.publisher === 'string' && s.publisher, `source ${s.id}: publisher`);
    need(typeof s.edition === 'string' && s.edition, `source ${s.id}: edition (which version of the document)`);
    // A source read from a saved copy may have no public address; it then says so in `note`.
    need(s.url == null ? typeof s.note === 'string' && s.note.length > 20 : /^https:\/\//.test(s.url), `source ${s.id}: url must be https (or null with a note saying why)`);
    need(Array.isArray(s.covers) && s.covers.length > 0, `source ${s.id}: covers`);
  }
  const kinds = def.kinds;
  need(kinds && Array.isArray(kinds.ids) && kinds.ids.length > 0 && kinds.ids.every((k) => KIND_IDS.includes(k)) && new Set(kinds.ids).size === kinds.ids.length,
    `kinds.ids must be unique ids from ${KIND_IDS.join(', ')}`);
  need(v && VERIFICATION.includes(v.kinds), 'verification.kinds must be one of ' + VERIFICATION.join(', '));
  if (kinds?.defaultWeights != null) {
    const w = cleanKindWeights(kinds.defaultWeights);
    need(w && Object.values(w).some((n) => n > 0) && Object.keys(w).every((k) => kinds.ids.includes(k)), 'kinds.defaultWeights must be positive weights for kinds the system offers');
    need(v?.kinds !== 'convention', 'default weights are a rule: they need a source, not a convention');
  }
  if (def.diploma != null) {
    bad.push(...validateDiploma(def.diploma));
    need(v && VERIFICATION.includes(v.diploma), 'verification.diploma must be one of ' + VERIFICATION.join(', '));
    need((sources ?? []).some((src) => src.covers?.includes('diploma')) || v?.diploma === 'convention', 'a diploma calculator that is not a convention must cite a source that covers "diploma"');
  }
  for (const [k, val] of Object.entries(v ?? {})) need(VERIFICATION.includes(val), `verification.${k} must be one of ${VERIFICATION.join(', ')}`);
  const blocks = Object.entries(v ?? {});
  if (blocks.some(([, b]) => b !== 'convention')) need((sources ?? []).length > 0, 'a block that is not a convention must cite a source');
  for (const [block, b] of blocks) {
    if (b === 'convention') need(typeof def.conventionNotes?.[block] === 'string' && def.conventionNotes[block].length > 20, `the convention for ${block} needs a conventionNotes.${block} saying what it rests on`);
  }
  return bad;
}
