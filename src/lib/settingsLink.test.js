import { describe, it, expect } from 'vitest';
import { openSettingsPage, takeSettingsPage } from './settingsLink.js';

describe('settings deep link', () => {
  it('navigates to Settings and hands the page over once', () => {
    const seen = [];
    openSettingsPage((a) => seen.push(a), 'grades');
    expect(seen).toEqual([{ type: 'SET_VIEW', view: 'settings' }]);
    expect(takeSettingsPage()).toBe('grades');
    expect(takeSettingsPage()).toBeNull();
  });
});
