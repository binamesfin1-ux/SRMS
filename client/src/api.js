import axios from 'axios';

const api = axios.create({
  baseURL: 'http://localhost:8080/api',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' }
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response && err.response.status === 401) {
      // optionally redirect later
    }
    // A suspended student (suspended after logging in) gets a 403 with
    // `suspended: true` from the backend on any student API call. Route them
    // to the suspended screen instead of leaving them on the dashboard.
    if (err.response && err.response.status === 403 && err.response.data && err.response.data.suspended) {
      if (window.location.pathname !== '/student/suspended') {
        window.location.href = '/student/suspended';
      }
    }
    return Promise.reject(err);
  }
);

export const WS_URL = 'ws://localhost:8080';

// Uploaded files are stored as root-relative paths ("/uploads/...") and are
// served by the API server, not the Vite dev server. Resolving such a path
// against the page origin therefore hits Vite's SPA fallback and lands the
// student back on the homepage. Anchor it to the API origin instead, derived
// from baseURL so the two can never drift apart.
export function assetUrl(filePath) {
  if (!filePath) return '';
  if (/^(https?:)?\/\//i.test(filePath) || filePath.startsWith('data:')) return filePath;
  const origin = api.defaults.baseURL.replace(/\/api\/?$/, '');
  return origin + (filePath.startsWith('/') ? filePath : `/${filePath}`);
}

export function fetchMe() {
  return api.get('/auth/me');
}

export default api;
