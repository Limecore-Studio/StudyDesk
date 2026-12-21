import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// StudyDesk#445 — the timetable header's two buttons must wrap on a phone
// (German and French labels are wider than 360 px side by side). Checked in the
// browser; this keeps the rules from being dropped.
const css = readFileSync(new URL('../../styles/timetable.css', import.meta.url), 'utf8');
const rule = (selector) => new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[2] ?? '';

describe('timetable header on a narrow screen', () => {
  it('wraps, and the button group wraps too', () => {
    expect(rule('.tt-main-head')).toContain('flex-wrap: wrap');
    expect(rule('.tt-main-actions')).toContain('flex-wrap: wrap');
  });
  it('the import button uses a style that exists', () => {
    const jsx = readFileSync(new URL('./TimetableView.jsx', import.meta.url), 'utf8');
    expect(jsx).not.toContain('btn-ghost');
  });
});
