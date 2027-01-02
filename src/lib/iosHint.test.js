// StudyDesk#592 — the home screen hint, and what "Add to Home Screen" reads.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { endIosHint, inIphoneSafari, iosHintDue } from './iosHint.js';

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const OTHERS = {
  'Chrome on iPhone': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.7339.101 Mobile/15E148 Safari/604.1',
  'Firefox on iPhone': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/143.0 Mobile/15E148 Safari/604.1',
  'the Google app': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/380.0 Mobile/15E148 Safari/604.1',
  'an in-app browser': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 390.0',
  'Safari on a Mac or iPad': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  'the Android app': 'Mozilla/5.0 (Linux; Android 15; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36',
  'the desktop app': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) StudyDesk/2.1.0 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36',
};

describe('inIphoneSafari', () => {
  it('is true in Safari on an iPhone', () => {
    expect(inIphoneSafari({ userAgent: SAFARI, standalone: false })).toBe(true);
  });
  it('is false in the added web app', () => {
    expect(inIphoneSafari({ userAgent: SAFARI, standalone: true })).toBe(false);
  });
  it.each(Object.entries(OTHERS))('is false in %s', (_, userAgent) => {
    expect(inIphoneSafari({ userAgent })).toBe(false);
  });
});

describe('iosHintDue', () => {
  let store;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) });
    vi.stubGlobal('navigator', { userAgent: SAFARI });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is due until it has been answered', () => {
    expect(iosHintDue()).toBe(true);
    endIosHint();
    expect(iosHintDue()).toBe(false);
  });
  it('is never due where the answer could not be kept', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('private'); } });
    expect(iosHintDue()).toBe(false);
  });
});

describe('add to home screen', () => {
  const root = new URL('../../', import.meta.url);
  const html = readFileSync(new URL('index.html', root), 'utf8');
  const manifest = JSON.parse(readFileSync(new URL('public/manifest.webmanifest', root), 'utf8'));

  it('has a manifest that opens full screen under the app name', () => {
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(manifest).toMatchObject({ name: 'StudyDesk', start_url: '/', display: 'standalone' });
    expect(manifest.background_color).toBeTruthy();
    expect(manifest.theme_color).toBeTruthy();
  });
  it('names icons that exist at the size it says', () => {
    for (const { src, sizes } of manifest.icons) {
      const png = readFileSync(new URL(`public/${src}`, root));
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes);
    }
  });
  it('has a home screen icon for the iPhone', () => {
    const href = html.match(/rel="apple-touch-icon" href="\/([^"]+)"/)?.[1];
    expect(readFileSync(new URL(`public/${href}`, root)).readUInt32BE(16)).toBe(180);
  });
});
