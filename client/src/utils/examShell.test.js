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

describe('desktop shell camera check bridge', () => {
  it('returns the native camera probe result', async () => {
    window.examShell = {
      isShell: true,
      platform: 'win32',
      version: '0.1.0',
      checkCamera: vi.fn(async () => ({ ok: true, required: true, label: 'USB Camera' }))
    };

    const { canCheckExamShellCamera, checkExamShellCamera } = await import('./examShell');
    expect(canCheckExamShellCamera).toBe(true);
    await expect(checkExamShellCamera({ proctorEnabled: true })).resolves.toEqual({
      ok: true,
      required: true,
      reason: '',
      label: 'USB Camera'
    });
    expect(window.examShell.checkCamera).toHaveBeenCalledWith({ proctorEnabled: true });
  });

  it('reports a missing camera as a failed required check', async () => {
    window.examShell = {
      isShell: true,
      platform: 'win32',
      version: '0.1.0',
      checkCamera: vi.fn(async () => ({ ok: false, required: true, reason: 'NotFoundError' }))
    };

    const { checkExamShellCamera } = await import('./examShell');
    await expect(checkExamShellCamera()).resolves.toEqual({
      ok: false,
      required: true,
      reason: 'NotFoundError',
      label: ''
    });
  });

  it('does not block browsers or older shells without the bridge', async () => {
    window.examShell = { isShell: true, platform: 'win32', version: '0.1.0' };

    const { canCheckExamShellCamera, checkExamShellCamera } = await import('./examShell');
    expect(canCheckExamShellCamera).toBe(false);
    await expect(checkExamShellCamera()).resolves.toEqual({
      ok: true,
      required: false,
      skipped: 'unsupported'
    });
  });

  it('fails closed when the native check throws', async () => {
    window.examShell = {
      isShell: true,
      platform: 'win32',
      version: '0.1.0',
      checkCamera: vi.fn(async () => { throw new Error('ipc failed'); })
    };

    const { checkExamShellCamera } = await import('./examShell');
    await expect(checkExamShellCamera()).resolves.toMatchObject({
      ok: false,
      required: true,
      reason: 'camera-unavailable'
    });
  });
});
