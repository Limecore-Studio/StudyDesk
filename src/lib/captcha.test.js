// StudyDesk#524 — the challenge is in the app's language, not the browser's.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import i18n from 'i18next';

const hcaptcha = {
  render: vi.fn(() => 'w'),
  remove: vi.fn(),
  reset: vi.fn(),
  execute: vi.fn(async () => ({ response: 'token' })),
};

beforeAll(() => {
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', {
    createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
    head: { appendChild: () => queueMicrotask(() => window.__sdHcaptchaReady()) },
    body: { appendChild() {} },
  });
  window.hcaptcha = hcaptcha;
});

describe('solveCaptcha', () => {
  it('renders in the app language, and again when it changes', async () => {
    const { solveCaptcha } = await import('./captcha.js');
    i18n.language = 'fi';
    expect(await solveCaptcha()).toBe('token');
    await solveCaptcha();
    expect(hcaptcha.render).toHaveBeenCalledTimes(1);
    expect(hcaptcha.render.mock.calls[0][1].hl).toBe('fi');
    i18n.language = 'zh';
    await solveCaptcha();
    expect(hcaptcha.remove).toHaveBeenCalledWith('w');
    expect(hcaptcha.render.mock.calls[1][1].hl).toBe('zh-CN');
  });
});
