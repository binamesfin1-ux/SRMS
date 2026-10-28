import React, { createContext, useContext, useState, useEffect } from 'react';
import api, { fetchMe } from '../api';

const AuthContext = createContext(null);

// A dev cold start (or a brief network drop) can make the first /auth/me fail
// with a transport error while the API is still binding its port. That is not
// the same as "you are signed out", so retry transport failures with backoff
// before giving up. A real HTTP response (401, 403, 500) is authoritative and
// is never retried.
const BOOT_RETRY_MS = [0, 800, 1600, 3200, 6400];

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchSession() {
  let lastError;
  for (let attempt = 0; attempt < BOOT_RETRY_MS.length; attempt += 1) {
    if (BOOT_RETRY_MS[attempt]) await wait(BOOT_RETRY_MS[attempt]);
    try {
      const res = await fetchMe();
      return res.data.loggedIn ? res.data.session : null;
    } catch (error) {
      lastError = error;
      if (error.response) break;
    }
  }
  throw lastError;
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetchSession()
      .then((next) => { if (!cancelled) setSession(next); })
      .catch(() => { if (!cancelled) setSession(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const logout = async () => {
    try { await api.post('/auth/logout'); } catch { /* signing out locally regardless */ }
    setSession(null);
    // Login also stashes the JWT in localStorage for the Bearer-authenticated
    // requests (WebSocket handshake, call signalling). Clearing only the cookie
    // left that copy valid, so a signed-out user still authenticated on those
    // routes and the socket immediately re-registered them as online.
    try { localStorage.removeItem('token'); } catch { /* storage may be blocked */ }
    try { sessionStorage.clear(); } catch { /* storage may be blocked */ }
    // Full navigation rather than a router push: the app holds a live
    // WebSocket (CallSystem, BnexusChat) that a route change would not close.
    // Send people to the unified login page, not the marketing page — '/' is
    // bounced to /welcome by RootRedirect.
    window.location.href = '/login';
  };

  return (
    <AuthContext.Provider value={{ session, setSession, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
