// StudyDesk#515 — a comma typed on a dot-language device was dropped by
// `<input type="number">`: "0,5" was saved as 5.
import { createElement } from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import NumberInput from './NumberInput.jsx';
import { cleanNumberText, parseDecimal, parseWhole, stepText } from './numberText.js';
import { toFactor, fromFactor } from './gradeWeight.js';
import { normalizeScale } from './gradeScale.js';
import { cleanKindWeights } from './courseAverage.js';

// The test build compiles JSX to `React.createElement`.
vi.stubGlobal('React', { createElement });

describe('reading what was typed', () => {
  it.each([
    ['0,5', 0.5], ['0.5', 0.5], ['2,5', 2.5], ['8,5', 8.5], ['8,', 8], ['0.', 0], [',5', 0.5],
    ['-2,5', -2.5], [' 7 ', 7], ['٨٫٥', 8.5], ['८,५', 8.5], ['８．５', 8.5], ['۲,۵', 2.5],
  ])('%s is %s', (text, n) => expect(parseDecimal(text)).toBe(n));

  it.each(['', '-', ',', '.', '1e5', '1,234.5', '1,2,3', 'abc', 'Infinity', null, undefined])('%s is no number', (text) => {
    expect(parseDecimal(text)).toBeNaN();
  });

  it('a whole-number field takes "8" and never turns "8,5" into 85 or 8', () => {
    expect(parseWhole('8')).toBe(8);
    expect(parseWhole('8,0')).toBe(8);
    expect(parseWhole('8,5')).toBeNaN();
    expect(parseWhole('8.5')).toBeNaN();
  });

  it('the weight, points and scale readers take a comma', () => {
    expect(toFactor('factor', '0,5')).toBe(0.5);
    expect(toFactor('percent', '2,5')).toBe(0.025);
    expect(toFactor('points', '12,5', '25')).toBe(0.5);
    expect(fromFactor('points', '0,5', '25')).toBe(12.5);
    expect(normalizeScale({ min: '0,5', max: '10', passMark: '5,5' })).toMatchObject({ min: 0.5, passMark: 5.5 });
    expect(cleanKindWeights({ exam: parseDecimal('2,5'), test: parseDecimal('') })).toEqual({ exam: 2.5 });
  });
});

describe('typing', () => {
  it.each(['0', '0,', '0.', '0,5', '12.25', ''])('keeps "%s"', (text) => {
    expect(cleanNumberText(text, false)).toBe(text);
  });
  it.each(['a', '1e', '1e5', '1,2,', '-', '-5', '+5'])('refuses "%s"', (text) => {
    expect(cleanNumberText(text, false)).toBeNull();
  });
  it('takes a minus only where the field allows one', () => {
    expect(cleanNumberText('-', true)).toBe('-');
    expect(cleanNumberText('−2,5', true)).toBe('-2,5');
  });

  const field = (props) => {
    const onChange = vi.fn();
    const el = NumberInput({ onChange, ...props });
    const type = (value) => {
      const target = { value, selectionStart: value.length, setSelectionRange: vi.fn() };
      el.props.onChange({ target });
      return target.value;
    };
    const press = (key) => {
      const e = { key, target: { value: el.props.value }, preventDefault: vi.fn() };
      el.props.onKeyDown(e);
      return e.target.value;
    };
    return { el, onChange, type, press };
  };

  it('is a text field with a decimal keyboard', () => {
    const { el } = field({ value: 2.5 });
    expect(el.props).toMatchObject({ type: 'text', inputMode: 'decimal', value: '2.5', autoComplete: 'off' });
    expect(field({ value: '', inputMode: 'numeric' }).el.props.inputMode).toBe('numeric');
  });

  it('passes a comma on as typed, and refuses letters', () => {
    const f = field({ value: '0', min: '0' });
    expect(f.type('0,')).toBe('0,');
    expect(f.onChange).toHaveBeenCalledTimes(1);
    expect(f.type('0x')).toBe('0');
    expect(f.type('-0')).toBe('0');
    expect(f.onChange).toHaveBeenCalledTimes(1);
  });

  it('allows a minus on a scale that goes below zero', () => {
    expect(field({ value: '', min: -5 }).type('-')).toBe('-');
    expect(field({ value: '' }).type('-')).toBe('-');
  });

  it('steps with the arrow keys', () => {
    const f = field({ value: '2,5', min: '0', step: '0.5' });
    expect(f.press('ArrowUp')).toBe('3');
    expect(f.press('ArrowDown')).toBe('2');
    expect(f.press('a')).toBe('2,5');
  });
});

describe('the arrow keys step as a number input does', () => {
  it.each([
    ['', 1, { min: '1', step: '1' }, '1'],
    ['', 1, { min: 4, max: 10, step: '0.01' }, '4'],
    ['1', -1, { min: '0', step: '0.05' }, '0.95'],
    ['0,07', 1, { min: '0', step: '0.05' }, '0,1'],
    ['0,5', 1, { min: '0', step: '0.05' }, '0,55'],
    ['10', 1, { min: 4, max: 10, step: '0.01' }, '10'],
    ['0', -1, { min: '0' }, '0'],
    ['200', 1, { min: 5, max: 240 }, '201'],
    ['500', 1, { min: 5, max: 240 }, '500'],
    ['-1', -1, {}, '-2'],
  ])('"%s" %s', (text, dir, limits, out) => expect(stepText(text, dir, limits)).toBe(out));
});

it('no field is type="number" any more', () => {
  const src = new URL('../', import.meta.url);
  const found = readdirSync(src, { recursive: true })
    .filter((f) => /\.jsx$/.test(f) && !/\.test\./.test(f))
    .filter((f) => /type=["']number["']/.test(readFileSync(new URL(f, src), 'utf8')));
  expect(found).toEqual([]);
});
