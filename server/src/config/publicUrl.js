// One obvious place to publish the app: paste the public URL your tunnel/host
// gives you into PUBLIC_URL.txt at the repo root (or set the PUBLIC_URL env
// var). The server reads it here and reuses it for payment callbacks, email
// links and CORS, so switching tunnel URLs is a one-line edit instead of
// touching several .env keys.
//
// Precedence: PUBLIC_URL env var > PUBLIC_BASE_URL env var > PUBLIC_URL.txt.
// The file is re-read on demand, so a value pasted while the server is running
// is picked up by the CORS check without a restart (regenerate callbacks/links
// by restarting so the derived env keys refresh).

const fs = require('fs');
const path = require('path');

const FILE = process.env.PUBLIC_URL_FILE ||
  path.join(__dirname, '..', '..', '..', 'PUBLIC_URL.txt');

// Dev origins keep `npm run dev` (Vite on :5173 against the API on :8080) working.
const DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

// A tunnel (ngrok) may front the Vite dev server rather than the API server.
// When it does, the browser is same-origin with Vite and CORS is not needed, but
// allowing the tunnel origin here keeps direct-to-API setups (and preflight
// probes) working too. Comma-separated, scheme optional.
function tunnelOrigins() {
  const raw = process.env.NGROK_HOST || process.env.Ngrok_domain || process.env.NGROK_DOMAIN || '';
  return raw
    .split(',')
    .map(host => host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, ''))
    .filter(Boolean)
    .flatMap(host => [`https://${host}`, `http://${host}`]);
}

function normalize(raw) {
  if (!raw) return '';
  const value = String(raw)
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'))
    .join('');
  if (!value) return '';
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  return withScheme.replace(/\/+$/, '');
}

let cache = { mtimeMs: 0, value: '' };

function fromFile() {
  try {
    const stat = fs.statSync(FILE);
    if (stat.mtimeMs !== cache.mtimeMs) {
      cache = { mtimeMs: stat.mtimeMs, value: normalize(fs.readFileSync(FILE, 'utf8')) };
    }
  } catch {
    cache = { mtimeMs: 0, value: '' };
  }
  return cache.value;
}

function getPublicUrl() {
  return normalize(process.env.PUBLIC_URL) ||
    normalize(process.env.PUBLIC_BASE_URL) ||
    fromFile();
}

// Mirror the resolved URL into the specific env keys the app already reads, so
// email links and the registration wizard all use it without each caller knowing
// where it came from. Explicit .env values always win.
function applyPublicUrl() {
  const url = getPublicUrl();
  if (!url) return '';
  const setIfEmpty = (key, value) => { if (!process.env[key]) process.env[key] = value; };
  setIfEmpty('APP_URL', url);
  return url;
}

function allowedOrigins() {
  const url = getPublicUrl();
  const origins = [...DEV_ORIGINS, ...tunnelOrigins()];
  if (url) origins.push(url);
  return [...new Set(origins)];
}

module.exports = { getPublicUrl, applyPublicUrl, allowedOrigins, FILE };
