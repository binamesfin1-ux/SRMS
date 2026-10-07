import React, { createContext, useContext, useState, useEffect } from 'react';
import api, { fetchMe } from '../api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchMe()
      .then((res) => setSession(res.data.loggedIn ? res.data.session : null))
      .catch(() => setSession(null))
      .finally(() => setLoading(false));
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
