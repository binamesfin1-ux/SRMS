// Exam-only desktop shell.
//
// This is not a second app: it loads the school's existing web app and adds the
// controls a browser cannot provide on a managed Windows PC:
//
//   1. a kiosk window that cannot be navigated or switched away from,
//   2. content protection (the paper stays out of screenshots/recordings),
//   3. a hard block on closing the window while a paper is open,
//   4. a native bridge the page uses to mark the sitting active and to flush
//      answers on blur/lock/suspend,
//   5. a durable sitting marker that reports a forced exit on the next launch,
//   6. native activity (refused close, blocked shortcut/popup/second launch)
//      forwarded to the same proctoring catalogue the page uses.
//
// The web app decides which routes are exam-only (client/src/utils/examShell.js)
// because React Router never triggers a document navigation. This process keeps
// the trusted boundary: only the school's origin may load, and no second window
// may open.
//
// True OS lockdown (Alt+Tab, Win, Ctrl+Alt+Del) still comes from Windows
// Assigned Access / Shell Launcher; see desktop/README.md.

const {
  app, BrowserWindow, globalShortcut, ipcMain, powerMonitor, session, safeStorage, protocol
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { decodeEvidenceDataUrl } = require('./cameraPayload');
const {
  buildSignedHeaders, normalizeExamKey, isValidExamKey, normalizeDeviceId, newDeviceId
} = require('./shellAuth');
const {
  normalizeServerUrl, isSameOrigin, buildStartUrl, buildExamResumeUrl, buildProbeUrl
} = require('./policy');
const {
  normalizeSittingMeta, makeSittingMarker, touchMarker, markExit, buildExitReport
} = require('./report');
const { isBlockedShortcut } = require('./shortcuts');

// In-memory partition: cookies and localStorage die with the app, so the next
// student on a shared lab PC always types their own credentials. The exam can
// still be resumed after a login because the server owns the sitting.
const PARTITION = 'exam-shell';
const SETUP_FLAG = '--setup';

// The camera monitor runs in its own in-memory session so its permission grant
// can never be reused by the exam page, and a submitted paper leaves no camera
// permission behind.
const CAMERA_PARTITION = 'exam-camera';
const MODEL_SCHEME = 'exam-model';
const MODEL_DIR = path.join(__dirname, '..', 'models');
const CAMERA_EVIDENCE_PATH = '/api/exams/proctor/camera-evidence';
const CAMERA_EVENT_PATH = '/api/exams/proctor/events';

// Written while a paper is on screen. It survives a hard kill and is the proof
// that the app was closed without submitting; the next launch reports it.
const SITTING_FILE = 'active-sitting.json';
const EXIT_REPORT_PATH = '/api/exams/shell/exit-report';
const MARKER_TOUCH_MS = 3000;

// Register the bundled-model scheme before app ready. The hidden camera window
// fetches its model from here, so a lab PC needs no internet access for the
// detector and the model never depends on a third-party CDN staying online.
protocol.registerSchemesAsPrivileged([
  {
    scheme: MODEL_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
  }
]);

// While a paper is open the shell asks Windows to keep the window in front and
// registers the system-level combinations Chromium never delivers. Many of these
// are reserved by Windows and silenty fail to register; kiosk + always-on-top +
// refocus is the in-app fallback. True Alt+Tab/Win blocking still needs Assigned
// Access or Shell Launcher (see README).
const LOCK_SHORTCUTS = [
  'Alt+Tab',
  'Alt+Shift+Tab',
  'Alt+Esc',
  'Alt+Space',
  'Ctrl+Esc',
  'Alt+F4',
  'Ctrl+Shift+Esc',
  'Super',
  'Super+A',
  'Super+D',
  'Super+E',
  'Super+I',
  'Super+L',
  'Super+M',
  'Super+R',
  'Super+Tab',
  'Super+Space',
  'Super+X',
  'Super+Shift+S'
];

let mainWindow = null;
let setupWindow = null;
let examActive = false;
let lastMarkerTouch = 0;
let refocusTimer = null;
// A sitting left open by a power cut or hard kill. Captured before the forced
// exit is reported (reporting may delete the marker), then used once to restore
// the login and open the paper directly instead of the portal.
let resumeSitting = null;
let resumeToken = '';
// The camera monitor and the sitting it belongs to. The token stays in memory
// only and is used by the main process to attach evidence to that session.
let cameraWindow = null;
let cameraContext = null;
let cameraUnavailableReported = false;
let cameraCoveredReportedAt = 0;
let cameraUnavailableSessionId = '';
const registeredLockShortcuts = new Set();

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

function configFile() {
  return path.join(app.getPath('userData'), 'shell-config.json');
}

let configCache = null;

function readConfig() {
  if (configCache) return configCache;
  try {
    const saved = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
    configCache = saved && typeof saved === 'object' ? saved : {};
  } catch {
    configCache = {};
  }
  return configCache;
}

function writeConfig(patch) {
  const next = { ...readConfig(), ...patch };
  fs.mkdirSync(path.dirname(configFile()), { recursive: true });
  fs.writeFileSync(configFile(), JSON.stringify(next, null, 2), { mode: 0o600 });
  configCache = next;
  return next;
}

function readServerUrl() {
  const fromEnv = normalizeServerUrl(process.env.EXAM_SHELL_URL);
  if (fromEnv) return fromEnv;
  return normalizeServerUrl(readConfig().serverUrl);
}

// The gate key is optional. When the server sets EXAM_SHELL_REQUIRED=1, the
// shell must sign every exam request with the same key, entered once on the
// setup screen. It is kept out of the exam renderer; only the local setup screen
// reads it for editing. At rest it uses the same OS keyring as the sitting
// token, with a plain-text fallback only when that keyring is unavailable.
function readExamKey() {
  const fromEnv = normalizeExamKey(process.env.EXAM_SHELL_KEY);
  if (fromEnv) return fromEnv;
  const config = readConfig();
  const sealed = decryptToken(config.examKeyEnc);
  if (sealed) return normalizeExamKey(sealed);
  return normalizeExamKey(config.examKey);
}

function readDeviceId() {
  const saved = normalizeDeviceId(readConfig().deviceId);
  if (saved) return saved;
  const created = newDeviceId();
  try { writeConfig({ deviceId: created }); } catch { /* signing retries next launch */ }
  return created;
}

function saveConnection(url, examKey) {
  const patch = { serverUrl: url };
  if (examKey !== undefined) {
    const clean = normalizeExamKey(examKey);
    const sealed = encryptToken(clean);
    if (sealed) {
      patch.examKeyEnc = sealed;
      // Drop a key left by an older build that stored it in plain text.
      patch.examKey = '';
    } else {
      patch.examKey = clean;
      patch.examKeyEnc = null;
    }
  }
  return writeConfig(patch);
}

// ---------------------------------------------------------------------------
// Active-sitting marker (forced-exit reporting)
// ---------------------------------------------------------------------------

function sittingFile() {
  return path.join(app.getPath('userData'), SITTING_FILE);
}

function readSittingMarker() {
  try {
    const raw = JSON.parse(fs.readFileSync(sittingFile(), 'utf8'));
    return raw && typeof raw === 'object' && raw.sessionId ? raw : null;
  } catch {
    return null;
  }
}

function writeSittingMarker(marker) {
  if (!marker) return;
  try {
    fs.mkdirSync(path.dirname(sittingFile()), { recursive: true });
    fs.writeFileSync(sittingFile(), JSON.stringify(marker, null, 2), { mode: 0o600 });
  } catch {
    /* a full disk must not take the exam down; the server watchdog still runs */
  }
}

function clearSittingMarker() {
  try { fs.unlinkSync(sittingFile()); } catch { /* already gone */ }
}

// The token is the student's own exam credential. It is only kept so the next
// launch can report the forced exit before anyone signs in; DPAPI (safeStorage)
// ties it to this Windows account. If the OS keyring is unavailable the token is
// not stored at all and the page reports the marker after the student logs in.
function encryptToken(token) {
  if (typeof token !== 'string' || !token) return null;
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    return { enc: true, value: safeStorage.encryptString(token).toString('base64') };
  } catch {
    return null;
  }
}

function decryptToken(stored) {
  if (!stored || stored.enc !== true || typeof stored.value !== 'string') return '';
  try {
    if (!safeStorage.isEncryptionAvailable()) return '';
    return safeStorage.decryptString(Buffer.from(stored.value, 'base64'));
  } catch {
    return '';
  }
}

// Called when the page marks a paper open. A resume (same session) keeps the
// original start time and report id; a different sitting gets a fresh marker.
function startSitting(meta) {
  const clean = normalizeSittingMeta(meta);
  if (!clean) return;
  const existing = readSittingMarker();
  let marker;
  if (existing && existing.sessionId === clean.sessionId) {
    marker = {
      ...existing,
      examId: clean.examId || existing.examId,
      studentId: clean.studentId || existing.studentId,
      serverUrl: readServerUrl() || existing.serverUrl,
      appVersion: app.getVersion(),
      exitHint: '',
      exitAt: null
    };
    marker = touchMarker(marker);
  } else {
    marker = makeSittingMarker(clean, {
      serverUrl: readServerUrl(),
      appVersion: app.getVersion()
    });
  }
  const encrypted = encryptToken(meta && meta.authToken);
  if (encrypted) marker.authToken = encrypted;
  writeSittingMarker(marker);
  lastMarkerTouch = Date.now();
}

function touchSitting() {
  if (!examActive) return;
  const now = Date.now();
  if (now - lastMarkerTouch < MARKER_TOUCH_MS) return;
  lastMarkerTouch = now;
  const marker = readSittingMarker();
  if (!marker) return;
  writeSittingMarker(touchMarker(marker, now));
}

function markSittingExit(reason) {
  const marker = readSittingMarker();
  if (!marker) return;
  writeSittingMarker(markExit(marker, { reason }));
}

// Do not hand the auth token (or any other secret) to the renderer. The page
// only needs the identity fields to report the marker after login.
function pendingExitForPage() {
  if (examActive) return null;
  const marker = readSittingMarker();
  if (!marker) return null;
  const safe = { ...marker };
  delete safe.authToken;
  return safe;
}

function clearPendingExit(reportId) {
  const marker = readSittingMarker();
  if (!marker) return;
  if (reportId && marker.reportId && reportId !== marker.reportId) return;
  clearSittingMarker();
}

// Report a marker left by a previous run. Runs before the login window exists,
// so a force-killed exam is recorded even if the next student is someone else.
async function reportPendingExit() {
  if (examActive) return;
  const marker = readSittingMarker();
  if (!marker) return;
  const token = decryptToken(marker.authToken);
  if (!token) return; // the page will report it once the owner signs in
  const serverUrl = normalizeServerUrl(marker.serverUrl) || readServerUrl();
  const payload = buildExitReport(marker);
  if (!serverUrl || !payload) return;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${serverUrl}${EXIT_REPORT_PATH}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (res.ok) {
      clearPendingExit(marker.reportId);
      return;
    }
    // A deleted or never-created sitting has nowhere to attach the report; the
    // rest (401/403/5xx/offline) are worth retrying next launch.
    if (res.status === 404) clearPendingExit(marker.reportId);
  } catch {
    /* offline; the marker stays for the next launch */
  } finally {
    clearTimeout(timer);
  }
}

function kioskEnabled() {
  if (process.env.EXAM_SHELL_KIOSK === '0') return false;
  if (process.env.EXAM_SHELL_KIOSK === '1') return true;
  // A packaged build on a lab PC is kiosk by default. Dev runs stay windowed so
  // the shell can be worked on (EXAM_SHELL_KIOSK=1 forces it either way).
  return app.isPackaged;
}

function devToolsEnabled() {
  return !app.isPackaged || process.env.EXAM_SHELL_DEVTOOLS === '1';
}

// ---------------------------------------------------------------------------
// Camera monitor (phone detection)
// ---------------------------------------------------------------------------

// Camera monitoring is on by default in the packaged shell. A school can turn
// it off globally with EXAM_SHELL_CAMERA=0, or an exam can be unproctored
// (proctorEnabled=false), in which case no camera window is opened at all.
function cameraEnabled() {
  return process.env.EXAM_SHELL_CAMERA !== '0';
}

function signedHeadersFor(method, pathname) {
  const key = readExamKey();
  if (!key) return {};
  return buildSignedHeaders({
    key,
    deviceId: readDeviceId(),
    method,
    path: pathname
  });
}

// Serve the bundled detector model to the hidden camera window. Only files
// under desktop/models can be read, and a model path can never escape that
// directory. The scheme is registered as privileged above, before app ready.
// This is registered on the camera window's own session, not the default one:
// the monitor runs in an isolated partition and only needs the model there.
function registerModelProtocol(target) {
  target.handle(MODEL_SCHEME, async (request) => {
    try {
      const url = new URL(request.url);
      const rel = decodeURIComponent(url.pathname || '').replace(/^\/+/, '');
      if (!rel || rel.includes('..') || rel.includes('\\') || rel.includes('\0')) {
        return new Response('Not found', { status: 404 });
      }
      const root = path.resolve(MODEL_DIR);
      const file = path.resolve(root, rel);
      if (file !== root && !file.startsWith(root + path.sep)) {
        return new Response('Not found', { status: 404 });
      }
      const data = await fs.promises.readFile(file);
      const contentType = file.endsWith('.json') ? 'application/json' : 'application/octet-stream';
      return new Response(data, {
        status: 200,
        headers: {
          'content-type': contentType,
          // The hidden window is a file:// document; the model scheme is a
          // different origin. Only these static model bytes are exposed.
          'access-control-allow-origin': '*',
          'cache-control': 'no-store'
        }
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

// The camera partition is separate from the exam page. Only the hidden camera
// window may ask for video; it never gets microphone, display capture or screen
// sharing, and nothing in the exam page can reuse the grant.
function configureCameraSession() {
  const ses = session.fromPartition(CAMERA_PARTITION);
  registerModelProtocol(ses.protocol);
  const allows = (webContents, permission, details) => {
    if (permission !== 'media') return false;
    if (!cameraWindow || webContents !== cameraWindow.webContents) return false;
    const listed = details && (details.mediaTypes
      || (details.mediaType ? [details.mediaType] : []));
    const types = Array.isArray(listed) ? listed : [];
    return types.length === 0 || types.includes('video');
  };
  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    callback(allows(webContents, permission, details));
  });
  ses.setPermissionCheckHandler((webContents, permission, _origin, details) => {
    return allows(webContents, permission, details);
  });
  ses.on('will-download', (event) => event.preventDefault());
}

function createCameraWindow() {
  const win = new BrowserWindow({
    show: false,
    width: 640,
    height: 480,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'camera-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      devTools: devToolsEnabled(),
      backgroundThrottling: false,
      partition: CAMERA_PARTITION
    }
  });
  win.setMenuBarVisibility(false);
  // The monitor has no user-facing navigation. A compromised page must not be
  // able to turn it into a second window or browse away from the local file.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
  win.on('closed', () => {
    if (cameraWindow === win) cameraWindow = null;
  });
  win.loadFile(path.join(__dirname, 'camera.html')).catch(() => {
    /* the unavailable path is reported through the preload */
  });
  return win;
}

function stopCameraMonitor() {
  cameraContext = null;
  cameraUnavailableSessionId = '';
  const win = cameraWindow;
  cameraWindow = null;
  if (!win || win.isDestroyed()) return;
  try { win.webContents.send('exam-camera:stop'); } catch { /* closing anyway */ }
  try { win.destroy(); } catch { /* already gone */ }
}

function startCameraMonitor(meta) {
  if (!cameraEnabled()) return;
  if (!meta || meta.proctorEnabled === false) return;
  const clean = normalizeSittingMeta(meta);
  const token = typeof meta.authToken === 'string' ? meta.authToken : '';
  const serverUrl = readServerUrl();
  if (!clean || !token || !serverUrl) return;
  // A missing/broken camera or model is reported once per sitting. Retrying it
  // on every page state change would only produce noise.
  if (cameraUnavailableSessionId && cameraUnavailableSessionId === clean.sessionId) return;
  if (cameraWindow && !cameraWindow.isDestroyed() && cameraContext
    && cameraContext.sessionId === clean.sessionId) return;

  stopCameraMonitor();
  cameraContext = { ...clean, token, serverUrl };
  cameraUnavailableReported = false;
  cameraCoveredReportedAt = 0;
  cameraWindow = createCameraWindow();
}

// Upload one confirmed phone detection as a still image on the student's own
// sitting. The server records the proctoring event; the invigilator sees the
// image in the exam report. Nothing here decides a grade.
async function uploadPhoneEvidence(dataUrl, detection) {
  const ctx = cameraContext;
  if (!ctx || !ctx.token) return;
  const file = decodeEvidenceDataUrl(dataUrl);
  if (!file) return;

  const score = Number(detection && detection.score);
  const labels = Array.isArray(detection && detection.labels)
    ? detection.labels
      .filter((label) => typeof label === 'string' && label)
      .slice(0, 5)
      .map((label) => label.slice(0, 40))
    : [];

  const target = new URL(CAMERA_EVIDENCE_PATH, ctx.serverUrl);
  const form = new FormData();
  form.set('sessionId', ctx.sessionId);
  form.set('score', Number.isFinite(score) ? score.toFixed(3) : '');
  form.set('labels', JSON.stringify(labels));
  form.set('photo', new Blob([file.buffer], { type: file.contentType }), file.filename);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(target, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ctx.token}`,
        ...signedHeadersFor('POST', target.pathname)
      },
      body: form,
      signal: controller.signal
    });
    // The paper ended, was invalidated, or the login is no longer accepted.
    // Stop watching rather than upload against a dead sitting.
    if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 409) {
      stopCameraMonitor();
    }
  } catch {
    /* offline or aborted; the next confirmed detection retries */
  } finally {
    clearTimeout(timer);
  }
}

const CAMERA_COVER_DETAILS = {
  'camera-black': 'The camera view is black. The lens may be covered.',
  'camera-white': 'The camera view is blank white. The lens may be covered.',
  'camera-featureless': 'The camera view has no visible detail. The lens may be covered or blocked.',
  'camera-dark': 'The camera view is dark and featureless. The lens may be covered.',
  'camera-frozen': 'The camera image has stopped updating.',
  'camera-disconnected': 'The camera is disconnected or has been switched off.'
};

async function postCameraEvent(type, detail) {
  const ctx = cameraContext;
  if (!ctx || !ctx.token) return false;
  const target = new URL(CAMERA_EVENT_PATH, ctx.serverUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(target, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.token}`,
        ...signedHeadersFor('POST', target.pathname)
      },
      body: JSON.stringify({
        sessionId: ctx.sessionId,
        source: 'shell',
        events: [{ type, detail }]
      }),
      signal: controller.signal
    });
    if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 409) {
      stopCameraMonitor();
      return false;
    }
    return res.ok;
  } catch {
    // Offline; the next coverage check or phone detection tries again.
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function reportCameraUnavailable(reason) {
  if (cameraUnavailableReported) return;
  cameraUnavailableReported = true;
  await postCameraEvent(
    'camera_unavailable',
    `Camera monitoring is not available (${String(reason || 'unknown').slice(0, 80)}).`
  );
}

// The renderer repeats a persistent obstruction once a minute. A short main
// throttle stops duplicate sends from becoming duplicate proctoring events.
async function reportCameraCovered(rawReason) {
  if (!cameraContext || !cameraContext.token) return;
  const now = Date.now();
  if (now - cameraCoveredReportedAt < 5000) return;
  cameraCoveredReportedAt = now;
  const reason = typeof rawReason === 'string' ? rawReason.slice(0, 40) : 'camera-blocked';
  const detail = CAMERA_COVER_DETAILS[reason] || 'The camera view is blocked or unavailable.';
  await postCameraEvent('camera_covered', detail);
}

// ---------------------------------------------------------------------------
// Session hardening
// ---------------------------------------------------------------------------

function configureSession() {
  const ses = session.fromPartition(PARTITION);
  // The exam needs fullscreen (secure mode) and nothing else. Camera,
  // microphone, notifications, clipboard-read, geolocation and capture are all
  // refused rather than prompting a student who cannot consent to them.
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'fullscreen');
  });
  ses.setPermissionCheckHandler((_wc, permission) => permission === 'fullscreen');
  // No screen sharing, USB/HID/serial access or gamepad access from a paper.
  // The exam never needs them, and each is a possible capture/control channel.
  try {
    ses.setDisplayMediaRequestHandler((_request, callback) => callback({}));
  } catch {
    /* older Electron without the handler */
  }
  try {
    ses.setDevicePermissionHandler(() => false);
  } catch {
    /* older Electron without the handler */
  }
  // The paper is the only content this app ever shows.
  ses.on('will-download', (event) => event.preventDefault());

  // Sign requests to the school server when an exam key is configured. The
  // server-side gate (EXAM_SHELL_REQUIRED) rejects a normal browser that opens
  // the paper URL directly; the header is added in the main process, so page
  // JavaScript never sees the key. Requests to any other origin are untouched.
  ses.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details, callback) => {
    const key = readExamKey();
    const serverUrl = readServerUrl();
    if (!key || !serverUrl) return callback({ requestHeaders: details.requestHeaders });
    try {
      const target = new URL(details.url);
      const server = new URL(serverUrl);
      if (target.origin !== server.origin) return callback({ requestHeaders: details.requestHeaders });
      const signed = buildSignedHeaders({
        key,
        deviceId: readDeviceId(),
        method: details.method,
        path: target.pathname
      });
      return callback({ requestHeaders: { ...details.requestHeaders, ...signed } });
    } catch {
      return callback({ requestHeaders: details.requestHeaders });
    }
  });
}

// ---------------------------------------------------------------------------
// Window lifecycle
// ---------------------------------------------------------------------------

function sendLifecycle(kind) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('exam-shell:lifecycle', kind);
    }
  } catch {
    /* the window is going away; the next launch is a fresh login */
  }
}

// While a paper is open the window owns the screen: kiosk/fullscreen, above
// every other app, out of the taskbar, and not minimisable, resizable or
// closable. This is the in-app half of "do not open another app"; the OS half is
// Assigned Access / Shell Launcher. Everything is restored on submit, crash and
// exam deactivation so the machine is never trapped.
function setExamLockdown(active) {
  examActive = active === true;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const win = mainWindow;
  try {
    if (active) {
      win.setKiosk(true);
      win.setFullScreen(true);
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setSkipTaskbar(true);
      win.setClosable(false);
      win.setMinimizable(false);
      win.setMaximizable(false);
      win.setResizable(false);
      try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch { /* older Electron */ }
      win.moveTop();
      win.focus();
      registerLockShortcuts();
      scheduleExamFocus(0);
    } else {
      win.setAlwaysOnTop(false);
      win.setSkipTaskbar(false);
      win.setClosable(true);
      win.setMinimizable(true);
      win.setMaximizable(true);
      win.setResizable(true);
      try { win.setVisibleOnAllWorkspaces(false); } catch { /* older Electron */ }
      if (kioskEnabled()) {
        win.setKiosk(true);
      } else {
        win.setKiosk(false);
        win.setFullScreen(false);
      }
      unregisterLockShortcuts();
      if (refocusTimer) {
        clearTimeout(refocusTimer);
        refocusTimer = null;
      }
    }
  } catch {
    /* a platform without one of these setters still gets the close guard */
  }
}

// Pull the window back in front after an attempted app switch. The page still
// observes the blur and reports it; this only enforces the window position.
function enforceExamFocus() {
  if (!examActive || !mainWindow || mainWindow.isDestroyed()) return;
  const win = mainWindow;
  try {
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.show();
    if (kioskEnabled() && !win.isKiosk()) win.setKiosk(true);
    if (!win.isFullScreen()) win.setFullScreen(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
    win.focus();
  } catch {
    /* the next focus/blur event retries */
  }
}

function scheduleExamFocus(delay = 80) {
  if (!examActive) return;
  if (refocusTimer) clearTimeout(refocusTimer);
  refocusTimer = setTimeout(() => {
    refocusTimer = null;
    enforceExamFocus();
  }, delay);
}

function registerLockShortcuts() {
  for (const accelerator of LOCK_SHORTCUTS) {
    if (registeredLockShortcuts.has(accelerator)) continue;
    try {
      const ok = globalShortcut.register(accelerator, () => {
        sendLifecycle('shortcut-blocked');
        scheduleExamFocus(0);
      });
      if (ok) registeredLockShortcuts.add(accelerator);
    } catch {
      /* reserved by Windows; the in-app guard still applies */
    }
  }
}

function unregisterLockShortcuts() {
  for (const accelerator of registeredLockShortcuts) {
    try { globalShortcut.unregister(accelerator); } catch { /* already gone */ }
  }
  registeredLockShortcuts.clear();
}

// Capture the sitting from the previous run before reportPendingExit() may
// delete the marker. Only a decrypted token can restore the login: without the
// OS keyring the page still opens on /login and the server's resume-by-session
// lookup takes over after the student signs in.
function captureResumeSitting() {
  if (examActive) return;
  const marker = readSittingMarker();
  if (!marker) return;
  const examId = typeof marker.examId === 'string' ? marker.examId.trim() : '';
  const token = decryptToken(marker.authToken);
  if (!examId || !token) return;
  resumeSitting = { examId };
  resumeToken = token;
}

function clearResumeSitting() {
  resumeSitting = null;
  resumeToken = '';
}

// Put the student's own token back as the httpOnly cookie the web app expects.
// The partition is still memory-only, so nothing is written to disk beyond the
// encrypted marker and the next student on this PC gets a clean login screen.
async function primeResumeAuth(origin) {
  if (!resumeToken) return;
  try {
    const server = new URL(origin);
    await session.fromPartition(PARTITION).cookies.set({
      url: origin,
      name: 'token',
      value: resumeToken,
      httpOnly: true,
      secure: server.protocol === 'https:',
      sameSite: 'lax',
      path: '/'
    });
  } catch {
    /* fall back to the login screen; the sitting is still on the server */
  }
}

function loadApp(serverUrl) {
  const origin = normalizeServerUrl(serverUrl);
  if (!mainWindow || !origin) return;
  const resumeUrl = resumeSitting ? buildExamResumeUrl(origin, resumeSitting.examId) : '';
  const target = resumeUrl || buildStartUrl(origin);
  // Restore the cookie before the document asks /auth/me, otherwise the app
  // would briefly see a signed-out session and redirect to /login.
  primeResumeAuth(origin).finally(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.loadURL(target).catch(() => {
      /* did-fail-load swaps in the offline page */
    });
  });
}

function loadOffline(serverUrl, detail) {
  if (!mainWindow) return;
  mainWindow.loadFile(path.join(__dirname, 'offline.html'), {
    query: {
      server: normalizeServerUrl(serverUrl),
      detail: String(detail || '').slice(0, 160)
    }
  }).catch(() => {});
}

function createMainWindow(serverUrl) {
  const origin = normalizeServerUrl(serverUrl);
  if (!origin) {
    openSetup();
    return;
  }

  const kiosk = kioskEnabled();
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    kiosk,
    fullscreen: kiosk,
    autoHideMenuBar: true,
    backgroundColor: '#0f172a',
    title: 'Exam Center',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      partition: PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: devToolsEnabled(),
      spellcheck: false,
      safeDialogs: true,
      // Keep the countdown, heartbeat and five-second sync running even while
      // the OS has taken focus; Chromium otherwise throttles hidden timers.
      backgroundThrottling: false,
      // Dropping a file/link on the window must not navigate the paper away.
      navigateOnDragDrop: false,
      additionalArguments: [
        `--exam-shell-version=${app.getVersion()}`,
        ...(resumeSitting ? ['--exam-shell-resume-auth=1'] : [])
      ]
    }
  });

  mainWindow.removeMenu();
  // Keep the paper out of screenshots, screen shares and most recorders. This
  // is a strong deterrent, not a guarantee against external cameras.
  mainWindow.setContentProtection(true);

  const contents = mainWindow.webContents;

  // Only the school's own origin may replace the document. Links to anywhere
  // else are refused instead of opening a browser window.
  contents.on('will-navigate', (event, target) => {
    if (isSameOrigin(target, origin)) return;
    event.preventDefault();
    sendLifecycle('external-navigation-blocked');
  });
  contents.on('will-redirect', (event, target) => {
    if (isSameOrigin(target, origin)) return;
    event.preventDefault();
    sendLifecycle('external-navigation-blocked');
  });
  contents.setWindowOpenHandler(() => {
    sendLifecycle('popup-blocked');
    return { action: 'deny' };
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
  // No native right-click menu: it offers Back/Reload/Save/Inspect escape
  // hatches. The page still reports its own contextmenu observation.
  contents.on('context-menu', (event) => event.preventDefault());

  // Devtools and page reloads are escape hatches during a paper: a reload can
  // drop unflushed answers and devtools expose the state. Block both, plus
  // zoom shortcuts that could hide the timer, the Start menu and window cycles.
  // The Windows key / Alt+Tab never reach this event; globalShortcut and kiosk
  // handle those in setExamLockdown().
  contents.on('before-input-event', (event, input) => {
    if (!isBlockedShortcut(input)) return;
    event.preventDefault();
    sendLifecycle('shortcut-blocked');
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.show();
    if (examActive) setExamLockdown(true);
    else if (kiosk) mainWindow.focus();
  });

  // Every way the OS can take the paper away is followed by an attempt to put it
  // back. The page still observes and reports the switch; this only enforces the
  // window. `blur` also covers the Windows key and a click on another app.
  mainWindow.on('blur', () => {
    sendLifecycle('blur');
    scheduleExamFocus();
  });
  mainWindow.on('focus', () => sendLifecycle('focus'));
  mainWindow.on('minimize', (event) => {
    sendLifecycle('minimize');
    if (!examActive) return;
    try { event.preventDefault(); } catch { /* not cancellable on every OS */ }
    scheduleExamFocus(30);
  });
  mainWindow.on('hide', () => {
    sendLifecycle('hide');
    if (examActive) scheduleExamFocus(30);
  });
  mainWindow.on('restore', () => {
    if (examActive) scheduleExamFocus(0);
  });
  mainWindow.on('leave-full-screen', () => {
    if (examActive) scheduleExamFocus(0);
  });

  // "Stay in the exam until you submit" at the window level. The page marks the
  // sitting active only once the paper is on screen and clears it when it is
  // submitted. A renderer crash clears it too, so a broken page cannot trap the
  // machine forever; the server watchdog closes the sitting in that case.
  mainWindow.on('close', (event) => {
    if (!examActive) return;
    event.preventDefault();
    touchSitting();
    sendLifecycle('close-blocked');
  });

  // Windows shutdown/logoff cannot be postponed, so flush what is on screen and
  // let the server settle the sitting. The marker is kept deliberately: this is
  // still an exam that ended without a submit.
  mainWindow.on('query-session-end', () => {
    markSittingExit('system-shutdown');
    sendLifecycle('session-end');
    try {
      contents.send('exam-shell:flush');
    } catch {
      /* shutting down anyway */
    }
  });
  mainWindow.on('session-end', () => {
    setExamLockdown(false);
  });

  contents.on('render-process-gone', () => {
    // The page died with a paper open. Clear the in-memory guard so the window
    // is usable, but keep the marker so the next launch reports the crash.
    markSittingExit('renderer-crash');
    setExamLockdown(false);
  });

  contents.on('did-fail-load', (_event, errorCode, errorDescription, failedUrl, isMainFrame) => {
    if (!isMainFrame) return;
    if (errorCode === -3) return; // superseded by a newer navigation
    if (String(failedUrl || '').startsWith('file:')) return; // offline page itself
    loadOffline(origin, errorDescription);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    examActive = false;
    unregisterLockShortcuts();
    if (refocusTimer) {
      clearTimeout(refocusTimer);
      refocusTimer = null;
    }
  });

  loadApp(origin);
}

function focusMain() {
  if (setupWindow) {
    setupWindow.show();
    setupWindow.focus();
    return;
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
}

// ---------------------------------------------------------------------------
// First-run / reconfiguration
// ---------------------------------------------------------------------------

function openSetup() {
  if (setupWindow) {
    setupWindow.show();
    setupWindow.focus();
    return;
  }
  setupWindow = new BrowserWindow({
    width: 620,
    height: 540,
    resizable: false,
    minimizable: false,
    maximizable: false,
    show: false,
    backgroundColor: '#0f172a',
    title: 'Exam Center setup',
    webPreferences: {
      preload: path.join(__dirname, 'setup-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: devToolsEnabled()
    }
  });
  setupWindow.removeMenu();
  setupWindow.once('ready-to-show', () => {
    if (setupWindow && !setupWindow.isDestroyed()) setupWindow.show();
  });
  setupWindow.loadFile(path.join(__dirname, 'setup.html'), {
    query: { server: readServerUrl(), key: readExamKey() }
  }).catch(() => {});
  setupWindow.on('closed', () => {
    setupWindow = null;
    // Closing setup without a saved address and without a window leaves nothing
    // to interact with; quit rather than linger as an invisible process.
    if (!mainWindow) app.quit();
  });
}

async function serverResponds(origin) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(buildProbeUrl(origin), { signal: controller.signal });
    const body = await res.json().catch(() => null);
    return res.ok && !!body && body.status === 'ok';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function registerIpc() {
  ipcMain.handle('exam-shell:save-server', async (_event, raw, rawKey) => {
    // Backwards compatible with the older page that sent only the address.
    const payload = raw && typeof raw === 'object' ? raw : { url: raw, key: rawKey };
    const origin = normalizeServerUrl(payload.url);
    if (!origin) {
      return { ok: false, error: 'Enter the full address, for example https://exams.school.edu.et' };
    }
    if (!isValidExamKey(payload.key)) {
      return { ok: false, error: 'The exam key is too short. Ask IT for the full key.' };
    }
    if (!(await serverResponds(origin))) {
      return { ok: false, error: 'Could not reach an exam server at that address. Check it and the network.' };
    }
    saveConnection(origin, payload.key);
    // Create the app window before closing setup: setup's `closed` handler quits
    // when there is nothing else to show, and the first run must not exit.
    if (mainWindow) loadApp(origin);
    else createMainWindow(origin);
    if (setupWindow) setupWindow.close();
    return { ok: true };
  });

  ipcMain.on('exam-shell:close-setup', () => {
    if (setupWindow) setupWindow.close();
  });

  ipcMain.on('exam-shell:exam-active', (_event, payload) => {
    // Older pages send a bare boolean; the current page sends the sitting
    // identity alongside it so a forced exit can be reported on next launch.
    if (typeof payload === 'boolean') {
      setExamLockdown(payload === true);
      if (!examActive) {
        stopCameraMonitor();
        clearSittingMarker();
        clearResumeSitting();
      }
      return;
    }
    const active = !!(payload && payload.active === true);
    setExamLockdown(active);
    if (active) {
      startSitting(payload && payload.meta);
      startCameraMonitor(payload && payload.meta);
      // The page is on the paper now; a retry must no longer force this route.
      resumeSitting = null;
      resumeToken = '';
    } else {
      stopCameraMonitor();
      clearSittingMarker();
      clearResumeSitting();
    }
  });

  // The page syncs every few seconds. A cheap liveness stamp lets the exit
  // report say how long before the kill the paper was last known alive.
  ipcMain.on('exam-shell:alive', () => touchSitting());

  ipcMain.handle('exam-shell:pending-exit', () => pendingExitForPage());
  ipcMain.on('exam-shell:clear-exit', (_event, reportId) => clearPendingExit(reportId));

  // The preload asks once, on the first real page after a forced exit, for the
  // bearer token the web app normally keeps in localStorage. Handing it out
  // once and clearing it keeps a later navigation from replaying the login.
  ipcMain.on('exam-shell:resume-token', (event) => {
    event.returnValue = resumeToken || '';
    resumeToken = '';
  });

  // The hidden camera window is the only sender allowed to submit a detection.
  // Data is validated again in uploadPhoneEvidence before it leaves the app.
  ipcMain.on('exam-camera:phone', (event, payload) => {
    if (!cameraWindow || event.sender !== cameraWindow.webContents) return;
    if (!payload || typeof payload !== 'object') return;
    void uploadPhoneEvidence(payload.dataUrl, {
      score: payload.score,
      labels: payload.labels
    });
  });

  ipcMain.on('exam-camera:covered', (event, payload) => {
    if (!cameraWindow || event.sender !== cameraWindow.webContents) return;
    if (!payload || typeof payload !== 'object') return;
    void reportCameraCovered(payload.reason);
  });

  ipcMain.on('exam-camera:unavailable', (event, reason) => {
    if (!cameraWindow || event.sender !== cameraWindow.webContents) return;
    const sessionId = cameraContext && cameraContext.sessionId ? cameraContext.sessionId : '';
    void reportCameraUnavailable(reason).finally(() => {
      stopCameraMonitor();
      // Do not reopen the camera for this sitting again; the gap is already on
      // the invigilator's report.
      if (sessionId) cameraUnavailableSessionId = sessionId;
    });
  });

  ipcMain.on('exam-shell:retry', () => {
    const origin = readServerUrl();
    if (origin) loadApp(origin);
    else openSetup();
  });
}

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

function start() {
  app.whenReady().then(() => {
    configureSession();
    configureCameraSession();
    registerIpc();

    // Capture the sitting before the report clears the marker; a power failure
    // should reopen the paper, not leave the student on a portal where BnexusAI
    // could answer the questions they were stuck on.
    captureResumeSitting();

    // A marker from the previous run means the app went away with a paper
    // open. Report it before login, so it is never lost just because the next
    // student on this PC is someone else.
    void reportPendingExit();

    powerMonitor.on('lock-screen', () => sendLifecycle('screen-lock'));
    powerMonitor.on('suspend', () => sendLifecycle('suspend'));
    powerMonitor.on('resume', () => sendLifecycle('resume'));

    const origin = readServerUrl();
    if (process.argv.includes(SETUP_FLAG) || !origin) openSetup();
    else createMainWindow(origin);

    app.on('activate', () => {
      if (mainWindow || setupWindow) return;
      const current = readServerUrl();
      if (current) createMainWindow(current);
      else openSetup();
    });
  });

  // A student opening the app twice should focus the sitting that already
  // exists, not start a second WebView against the same paper.
  app.on('second-instance', (_event, argv) => {
    const run = () => {
      if (argv.includes(SETUP_FLAG)) openSetup();
      else {
        // A second launch is an attempt to get a second copy of the paper.
        // Tell the page so the invigilator's board records it, then focus the
        // sitting that is already open.
        sendLifecycle('second-instance');
        focusMain();
      }
    };
    if (app.isReady()) run();
    else app.whenReady().then(run);
  });

  app.on('before-quit', (event) => {
    if (!examActive) return;
    event.preventDefault();
    touchSitting();
    sendLifecycle('close-blocked');
  });

  app.on('will-quit', () => {
    stopCameraMonitor();
    unregisterLockShortcuts();
    try { globalShortcut.unregisterAll(); } catch { /* already shutting down */ }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  start();
}
