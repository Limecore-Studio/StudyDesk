import { describe, it, expect } from 'vitest';
import { SYSTEMS, SYSTEM_IDS, getSystem, systemRef, normalizeRef, scaleOfSystem, scaleMatchesSystem, validateSystem } from './index.js';
import { DE15_STEPS, DE15_REPORT } from '../lib/reportGrade.js';
import { normalizeScale } from '../lib/gradeScale.js';

describe('school system definitions', () => {
  it('v2.0 ships DIA, IB, A-levels and US', () => {
    expect(SYSTEM_IDS).toEqual(['dia', 'ib', 'alevel', 'us']);
  });

  it.each(SYSTEMS.map((s) => [s.id, s]))('%s is a sound definition', (_id, def) => {
    expect(validateSystem(def)).toEqual([]);
  });

  it('rejects a definition that breaks the contract', () => {
    const base = getSystem('dia');
    expect(validateSystem({ ...base, id: 'Bad Id' })).not.toEqual([]);
    expect(validateSystem({ ...base, sources: [] })).not.toEqual([]);
    expect(validateSystem({ ...base, sources: [{ ...base.sources[0], url: 'http://x' }] })).not.toEqual([]);
    expect(validateSystem({ ...base, verification: { scale: 'rumour' } })).not.toEqual([]);
    expect(validateSystem({ ...base, scale: { mode: 'custom', custom: { min: 5, max: 1 } } })).not.toEqual([]);
    expect(validateSystem({ ...getSystem('us'), conventionNotes: {} })).not.toEqual([]);
    expect(validateSystem({ ...base, kinds: { ids: ['exam', 'nonsense'], defaultWeights: null } })).not.toEqual([]);
    // Default weights are a rule: a convention cannot carry them.
    expect(validateSystem({ ...base, kinds: { ids: ['exam', 'test'], defaultWeights: { exam: 60, test: 40 } } })).not.toEqual([]);
  });

  it('every source names its edition and an https address', () => {
    for (const s of SYSTEMS) for (const src of s.sources) {
      expect(src.edition.length).toBeGreaterThan(3);
      if (src.url == null) expect(src.note.length).toBeGreaterThan(20); // a saved copy, no public address
      else expect(src.url.startsWith('https://')).toBe(true);
    }
  });

  it('IB: the structure and the scale are read in the IB\'s own texts, and cited', () => {
    const ib = getSystem('ib');
    expect(ib.verification.structure).toBe('official');
    expect(ib.verification.scale).toBe('official');
    const passing = ib.sources.find((s) => s.id === 'ib-dp-passing');
    expect(passing.covers).toEqual(expect.arrayContaining(['scale', 'diploma', 'structure']));
    expect(passing.edition).toMatch(/2026-12-19/);
    const reg = ib.sources.find((s) => s.id === 'ib-dp-general-regulations');
    expect(reg.covers).toEqual(['structure']);
    expect(reg.sections.join(' ')).toMatch(/2\.3/);
    expect(reg.sections.join(' ')).toMatch(/Article 8/);
    expect(reg.sections.join(' ')).toMatch(/Article 11/);
    // The document must not be reproduced here: only short article references.
    expect(JSON.stringify(reg).length).toBeLessThan(1500);
    expect(validateSystem({ ...ib, verification: { scale: 'official', structure: 'rumour' } })).not.toEqual([]);
  });

  it('DIA carries exactly the 15-point steps and report rule the app already has', () => {
    const dia = getSystem('dia');
    const custom = normalizeScale(dia.scale.custom);
    expect(custom.steps).toEqual(DE15_STEPS);
    expect(custom.report).toEqual(normalizeScale({ report: DE15_REPORT, ...{ min: 0, max: 15 } }).report);
    expect([custom.min, custom.max, custom.passMark, custom.direction]).toEqual([0, 15, 5, 'up']);
  });

  it('IB and US reuse the built-in modes; A-levels is a custom 0-6 scale', () => {
    expect(scaleOfSystem(getSystem('ib'))).toEqual({ mode: 'ib', custom: null });
    expect(scaleOfSystem(getSystem('us'))).toEqual({ mode: 'us', custom: null });
    const al = scaleOfSystem(getSystem('alevel'));
    expect(al.mode).toBe('custom');
    expect(al.custom.steps.map((s) => s.label)).toEqual(['A*', 'A', 'B', 'C', 'D', 'E', 'U']);
  });

  it('a system whose rules are not an official text says so', () => {
    expect(getSystem('dia').verification.scale).toBe('official');
    expect(getSystem('ib').verification.scale).toBe('official');
    expect(getSystem('us').verification.scale).toBe('convention');
  });

  it('refs: only known systems, version defaults to the current one', () => {
    expect(systemRef('dia')).toEqual({ id: 'dia', v: 1 });
    expect(systemRef('nope')).toBeNull();
    expect(normalizeRef({ id: 'ib', v: 'x' })).toEqual({ id: 'ib', v: 1 });
    expect(normalizeRef({ id: 'ib', v: 3 })).toEqual({ id: 'ib', v: 3 });
    expect(normalizeRef('ib')).toBeNull();
    expect(normalizeRef({ id: 'zzz' })).toBeNull();
  });

  it('scaleMatchesSystem notices a hand edit', () => {
    const dia = getSystem('dia');
    const want = scaleOfSystem(dia);
    expect(scaleMatchesSystem(dia, 'custom', want.custom)).toBe(true);
    expect(scaleMatchesSystem(dia, 'custom', { ...want.custom, passMark: 6 })).toBe(false);
    expect(scaleMatchesSystem(dia, 'ib', null)).toBe(false);
    expect(scaleMatchesSystem(getSystem('ib'), 'ib', null)).toBe(true);
  });
});

describe('chooseAction', () => {
  it('carries the choice and the scale it sets', async () => {
    const { chooseAction } = await import('./index.js');
    expect(chooseAction(getSystem('ib'))).toEqual({ type: 'CHOOSE_SCHOOL_SYSTEM', system: { id: 'ib', v: 1 }, mode: 'ib', custom: null });
    const dia = chooseAction(getSystem('dia'));
    expect(dia.mode).toBe('custom');
    expect(dia.custom.max).toBe(15);
  });
});
