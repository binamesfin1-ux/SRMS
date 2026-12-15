// Keyboard escape hatches for the exam shell.
//
// Electron-free so the rules can be unit tested and reused by the Android
// shell. `before-input-event` only sees keys Chromium is allowed to see; Alt+Tab
// and the Windows key are handled separately with globalShortcut in main.js.
// Everything here stays report-only: a blocked key is swallowed, the page still
// owns the proctoring record.

const ALWAYS_BLOCKED_KEYS = new Set([
  'f12',        // devtools
  'f5',         // reload
  'f11',        // leave fullscreen/kiosk
  'printscreen', // screen capture
  'insert'      // some capture tools bind this while focused
]);

const BLOCKED_CTRL_KEYS = new Set([
  'r', 'p', 'n', 't', 'w', 'q', 'u',
  '0', '+', '-', '=' // zoom can hide the timer/question
]);

const BLOCKED_CTRL_SHIFT_KEYS = new Set(['i', 'j', 'c', 'escape']);

// Keys the window keeps for itself while a paper is open. `meta` is the Windows
// key on Windows; on macOS it is Cmd, so it is only treated as an OS key there.
function isBlockedShortcut(input, { platform = process.platform } = {}) {
  if (!input || input.type !== 'keyDown') return false;
  const key = String(input.key || '').toLowerCase();
  if (!key) return false;

  const ctrl = !!input.control;
  const meta = !!input.meta;
  const alt = !!input.alt;
  const shift = !!input.shift;

  if (ALWAYS_BLOCKED_KEYS.has(key)) return true;
  // Alt+F4 (close), Alt+Tab (app switch), Alt+Left/Right (back/forward),
  // Alt+Esc (cycle windows), Alt+Space (window menu).
  if (alt && ['f4', 'tab', 'arrowleft', 'arrowright', 'escape', 'space'].includes(key)) return true;
  // Ctrl+Esc is the Start menu; Ctrl+Shift+Esc is Task Manager.
  if (ctrl && key === 'escape') return true;
  if (ctrl && shift && BLOCKED_CTRL_SHIFT_KEYS.has(key)) return true;
  // Ctrl+Alt+Del cannot be intercepted, but keep the rule for completeness.
  if (ctrl && alt && key === 'delete') return true;
  if (ctrl && BLOCKED_CTRL_KEYS.has(key)) return true;
  // The Windows key and its system combinations (Win+D/E/R/L/Tab/Space).
  if (platform === 'win32' && (meta || key === 'meta' || key === 'os')) return true;
  return false;
}

module.exports = { isBlockedShortcut };
