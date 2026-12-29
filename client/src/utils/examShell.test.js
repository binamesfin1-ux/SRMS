// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';

afterEach(() => {
  delete window.examShell;
  vi.resetModules();
});

describe('desktop shell admin configuration bridge', () => {
  it('lets the login screen open the protected configuration window', async () => {
    const openConfig = vi.fn();
    window.examShell = {
      isShell: true,
      platform: 'win32',
      version: '0.1.0',
      openConfig
    };

    const { canOpenExamShellConfig, openExamShellConfig } = await import('./examShell');
    expect(canOpenExamShellConfig).toBe(true);
    expect(openExamShellConfig()).toBe(true);
    expect(openConfig).toHaveBeenCalledTimes(1);
  });

  it('hides the button in browsers and older shell builds', async () => {
    window.examShell = {
      isShell: true,
      platform: 'win32',
      version: '0.1.0'
    };

    const { canOpenExamShellConfig, openExamShellConfig } = await import('./examShell');
    expect(canOpenExamShellConfig).toBe(false);
    expect(openExamShellConfig()).toBe(false);
  });

  it('does not crash if the native bridge throws', async () => {
    window.examShell = {
      isShell: true,
      platform: 'win32',
      version: '0.1.0',
      openConfig: vi.fn(() => { throw new Error('ipc unavailable'); })
    };

    const { openExamShellConfig } = await import('./examShell');
    expect(openExamShellConfig()).toBe(false);
  });
});
