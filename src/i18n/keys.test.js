import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// v1.17 (#99) — every literal key passed to `t()` must exist in en.json.
// A missing key prints itself in every language: the exam title input was
// read out by screen readers as "sv.fTitle". A default (`t(key, '—')`) hides
// the gap rather than closing it, so it does not count as present. Keys built
// at runtime (`t(`gv.${x}`)`) are out of reach of a static scan.

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const en = JSON.parse(readFileSync(join(SRC, 'i18n/locales/en.json'), 'utf8'));
// limecore#73 — the auth.pw* strings load on demand (i18n/passwordStrings.js).
Object.assign(en.auth, JSON.parse(readFileSync(join(SRC, 'i18n/passwordStrings.json'), 'utf8')).en);
// limecore#87 — the consent.* strings load on demand too (i18n/consentStrings.js).
en.consent = JSON.parse(readFileSync(join(SRC, 'i18n/consentStrings.json'), 'utf8')).en;
// StudyDesk#365 — and the breaks.* strings (i18n/breakStrings.js).
const BREAKS = JSON.parse(readFileSync(join(SRC, 'i18n/breakStrings.json'), 'utf8'));
en.breaks = BREAKS.en;
// limecore#136 — the deletion.* strings load on demand too (i18n/deletionStrings.js).
en.deletion = JSON.parse(readFileSync(join(SRC, 'i18n/deletionStrings.json'), 'utf8')).en;
// StudyDesk#351/#352 — and the archive.* strings (i18n/archiveStrings.js).
const ARCHIVE = JSON.parse(readFileSync(join(SRC, 'i18n/archiveStrings.json'), 'utf8'));
en.archive = ARCHIVE.en;
// StudyDesk#330 — and the help.* strings (i18n/helpStrings.js).
const HELP = JSON.parse(readFileSync(join(SRC, 'i18n/helpStrings.json'), 'utf8'));
// StudyDesk#381 — the pf.* bundle carries plurals too (pf.credits).
const PF = JSON.parse(readFileSync(join(SRC, 'i18n/planFormStrings.json'), 'utf8'));
en.help = HELP.en;
// StudyDesk#411 — and the sys.* strings (i18n/systemsStrings.js).
en.sys = JSON.parse(readFileSync(join(SRC, 'i18n/systemsStrings.json'), 'utf8')).en;
// StudyDesk#413 — and the dip.* strings (i18n/diplomaStrings.js).
en.dip = JSON.parse(readFileSync(join(SRC, 'i18n/diplomaStrings.json'), 'utf8')).en;
// StudyDesk#414 — and the tti.* strings (i18n/ttImportStrings.js).
const TTI = JSON.parse(readFileSync(join(SRC, 'i18n/ttImportStrings.json'), 'utf8'));
en.tti = TTI.en;
// StudyDesk#332 — and the tickBg.* strings (i18n/tickBgStrings.js).
en.tickBg = JSON.parse(readFileSync(join(SRC, 'i18n/tickBgStrings.json'), 'utf8')).en;
// StudyDesk#416 — and the tmb.* strings (i18n/timerBreakStrings.js).
en.tmb = JSON.parse(readFileSync(join(SRC, 'i18n/timerBreakStrings.json'), 'utf8')).en;
// StudyDesk#415 — and the wk.* strings (i18n/workStrings.js).
en.wk = JSON.parse(readFileSync(join(SRC, 'i18n/workStrings.json'), 'utf8')).en;
// StudyDesk#569 — and the fd.* strings (i18n/firstDayStrings.js).
const FD = JSON.parse(readFileSync(join(SRC, 'i18n/firstDayStrings.json'), 'utf8'));
en.fd = FD.en;
// StudyDesk#261, #225 — and the cg.* strings (i18n/courseGradingStrings.js).
en.cg = JSON.parse(readFileSync(join(SRC, 'i18n/courseGradingStrings.json'), 'utf8')).en;
// v1.24 polish — and the kit.* strings (i18n/kitStrings.js).
en.kit = JSON.parse(readFileSync(join(SRC, 'i18n/kitStrings.json'), 'utf8')).en;
// StudyDesk#377 — and the gv2.* strings (i18n/gradesStrings.js).
en.gv2 = JSON.parse(readFileSync(join(SRC, 'i18n/gradesStrings.json'), 'utf8')).en;
en.an2 = JSON.parse(readFileSync(join(SRC, 'i18n/trendsStrings.json'), 'utf8')).en;
en.sv3 = JSON.parse(readFileSync(join(SRC, 'i18n/settingsPageStrings.json'), 'utf8')).en;
// StudyDesk#381 — the pf.* form strings (i18n/planFormStrings.js).
en.pf = JSON.parse(readFileSync(join(SRC, 'i18n/planFormStrings.json'), 'utf8')).en;
// limecore#147 — and the si.* strings of the sign-in screens (i18n/signinStrings.js).
en.si = JSON.parse(readFileSync(join(SRC, 'i18n/signinStrings.json'), 'utf8')).en;
// StudyDesk#154 — and the xp.* strings of the exam planner (i18n/examPlannerStrings.js).
const XP = JSON.parse(readFileSync(join(SRC, 'i18n/examPlannerStrings.json'), 'utf8'));
en.xp = XP.en;
const KEY = /\bt\(\s*(['"])([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)\1/g;

function sourceFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.jsx?$/.test(name) && !/\.test\.jsx?$/.test(name)) out.push(path);
  }
  return out;
}

const lookup = (key) =>
  key.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), en);

// A plural key is called by its base name and stored as `_one`/`_other`.
const exists = (key) =>
  lookup(key) !== undefined || lookup(`${key}_one`) !== undefined || lookup(`${key}_other`) !== undefined;

// StudyDesk#528 — and the ask.* strings (i18n/askStrings.js).
const ASK = JSON.parse(readFileSync(join(SRC, 'i18n/askStrings.json'), 'utf8'));
en.ask = ASK.en;

describe('i18n keys', () => {
  it('every literal t() key resolves in en.json', () => {
    const missing = [];
    let seen = 0;
    for (const file of sourceFiles(SRC)) {
      for (const match of readFileSync(file, 'utf8').matchAll(KEY)) {
        seen++;
        if (!exists(match[2])) missing.push(`${match[2]} (${file.slice(SRC.length + 1)})`);
      }
    }
    // Guards the scan itself: a regex that silently matched nothing would pass.
    expect(seen).toBeGreaterThan(900);
    expect(missing).toEqual([]);
  });
});

// v1.18.1 (StudyDesk#152): a plural form a locale lacks falls back to
// English, so Arabic read "3 items" in the middle of an Arabic screen. Every
// plural key in en.json must carry, in each locale, every CLDR category that
// counts 0–1000 can select there (Arabic: zero, one, two, few, many, other).
// French and Portuguese "many" only applies from a million, so it is not
// required.
describe('i18n plurals', () => {
  const SUFFIX = /_(zero|one|two|few|many|other)$/;
  const LOCALES = join(SRC, 'i18n/locales');

  const pluralForms = (tree) => {
    const out = new Map();
    const walk = (node, prefix) => {
      for (const [k, v] of Object.entries(node)) {
        if (v && typeof v === 'object') walk(v, `${prefix}${k}.`);
        else {
          const m = k.match(SUFFIX);
          if (!m) continue;
          const base = prefix + k.slice(0, -m[0].length);
          if (!out.has(base)) out.set(base, new Set());
          out.get(base).add(m[1]);
        }
      }
    };
    walk(tree, '');
    return out;
  };

  it('every locale has every plural form its counts can select', () => {
    const enBases = [...pluralForms(en).keys()];
    expect(enBases.length).toBeGreaterThan(5);
    const gaps = [];
    for (const file of readdirSync(LOCALES).filter((f) => f.endsWith('.json'))) {
      const lng = file.slice(0, -5);
      const tree = JSON.parse(readFileSync(join(LOCALES, file), 'utf8'));
      if (BREAKS[lng]) tree.breaks = BREAKS[lng];
      // The on-demand bundles merge into the same tree at run time.
      if (ARCHIVE[lng]) tree.archive = ARCHIVE[lng];
      if (HELP[lng]) tree.help = HELP[lng];
      if (PF[lng]) tree.pf = PF[lng];
      if (TTI[lng]) tree.tti = TTI[lng]; // StudyDesk#446
      if (XP[lng]) tree.xp = XP[lng]; // StudyDesk#154
      if (ASK[lng]) tree.ask = ASK[lng]; // StudyDesk#528
      if (FD[lng]) tree.fd = FD[lng]; // StudyDesk#598
      const forms = pluralForms(tree);
      const rules = new Intl.PluralRules(lng);
      const needed = new Set();
      for (let n = 0; n <= 1000; n++) needed.add(rules.select(n));
      for (const base of enBases) {
        const have = forms.get(base) ?? new Set();
        const missing = [...needed].filter((c) => !have.has(c));
        if (missing.length) gaps.push(`${lng} ${base}: ${missing.join('/')}`);
      }
    }
    expect(gaps).toEqual([]);
  });
});
