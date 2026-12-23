import { describe, it, expect } from 'vitest';
import { tokeniseSpecies, countSpecies, renderChem } from './chem.js';
import { parseAxes } from './diagram.js';

const text = (s) => tokeniseSpecies(s).map((t) => t.text).join('');
const charge = (s) => countSpecies(tokeniseSpecies(s)).charge;

// 2.0.1 - the digit before a final sign was always read as the charge.
describe('ion charges', () => {
  it.each([
    ['NH4+', 'NH₄⁺', 1], ['NO3-', 'NO₃⁻', -1], ['HCO3-', 'HCO₃⁻', -1], ['MnO4-', 'MnO₄⁻', -1],
    ['Fe3+', 'Fe³⁺', 3], ['Mn2+', 'Mn²⁺', 2], ['O2-', 'O²⁻', -2], ['Cl-', 'Cl⁻', -1],
    ['SO42-', 'SO₄²⁻', -2], ['SO4^2-', 'SO₄²⁻', -2], ['Cr2O72-', 'Cr₂O₇²⁻', -2], ['Hg22+', 'Hg₂²⁺', 2],
    ['[Cu(NH3)4]2+', '[Cu(NH₃)₄]²⁺', 2],
  ])('%s', (src, shown, q) => {
    expect(text(src)).toBe(shown);
    expect(charge(src)).toBe(q);
  });
  it('a balanced equation with an ammonium ion is balanced', () => {
    expect(JSON.stringify(renderChem('NH3 + H2O -> NH4+ + OH-'))).toContain('"balanced":true');
  });
});

describe('graph axes', () => {
  it('keep names of several words', () => {
    expect(parseAxes('graph: x=time taken, y=speed of car, linear')).toMatchObject({ x: 'time taken', y: 'speed of car' });
    expect(parseAxes('graph: x=time taken y=v, linear')).toMatchObject({ x: 'time taken', y: 'v' });
  });
});
