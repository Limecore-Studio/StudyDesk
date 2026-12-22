import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// StudyDesk#481 — a past course is stamped in server time. With the device
// clock ahead, a device-clock archive outranked the later restore.
describe('createPastCourse', () => {
  it('stamps with the server-corrected clock', () => {
    const source = readFileSync(new URL('./GradesView.jsx', import.meta.url), 'utf8');
    const body = source.slice(source.indexOf('function createPastCourse'), source.indexOf('function saveGrade'));
    expect(body).toContain('const stamp = stampNow();');
    expect(body).not.toContain('new Date()');
  });
});
