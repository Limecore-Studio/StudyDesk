import { describe, it, expect, vi } from 'vitest';
import { trapTab } from './focusTrap.js';
import { trapStep } from './trapStep.js';

describe('focus trap (B4)', () => {
  it('wraps Tab from the last element to the first, and Shift+Tab back', () => {
    expect(trapStep(2, 1, false)).toBe(0); // Confirm -> Tab -> Cancel
    expect(trapStep(2, 0, true)).toBe(1); // Cancel -> Shift+Tab -> Confirm
  });

  it('leaves moves inside the layer to the browser', () => {
    expect(trapStep(3, 0, false)).toBeNull();
    expect(trapStep(3, 2, true)).toBeNull();
  });

  it('pulls focus back in when it is outside the layer', () => {
    expect(trapStep(2, -1, false)).toBe(0);
    expect(trapStep(2, -1, true)).toBe(1);
    expect(trapStep(0, -1, false)).toBeNull();
  });

  it('a single button keeps focus on Tab and Shift+Tab (alert: OK only)', () => {
    expect(trapStep(1, 0, false)).toBe(0);
    expect(trapStep(1, 0, true)).toBe(0);
  });

  it('moves focus and cancels the default at the edge', () => {
    const focused = [];
    const btn = (name) => ({ name, offsetParent: {}, focus: () => focused.push(name) });
    const a = btn('cancel'), b = btn('confirm');
    globalThis.document = { activeElement: b };
    let prevented = false;
    trapTab({ key: 'Tab', shiftKey: false, preventDefault: () => { prevented = true; } }, { querySelectorAll: () => [a, b] });
    expect(prevented).toBe(true);
    expect(focused).toEqual(['cancel']);
    prevented = false;
    trapTab({ key: 'Enter', preventDefault: () => { prevented = true; } }, { querySelectorAll: () => [a, b] });
    expect(prevented).toBe(false);
    delete globalThis.document;
  });
});

describe('the undo bar in a sheet (StudyDesk#528)', () => {
  const run = (active, shiftKey) => {
    let went = null;
    const el = (name) => ({ name, offsetParent: {}, focus: () => { went = name; } });
    const all = { first: el('first'), last: el('last'), undo: el('undo') };
    vi.stubGlobal('document', { activeElement: all[active], querySelector: () => all.undo });
    trapTab({ key: 'Tab', shiftKey, preventDefault: () => {} }, { querySelectorAll: () => [all.first, all.last] });
    vi.unstubAllGlobals();
    return went;
  };

  it('is one more stop in the Tab circle, both ways', () => {
    expect(run('last', false)).toBe('undo');
    expect(run('undo', false)).toBe('first');
    expect(run('first', true)).toBe('undo');
    expect(run('undo', true)).toBe('last');
  });
});
