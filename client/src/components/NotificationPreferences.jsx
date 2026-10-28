import { useEffect, useState } from 'react';
import api from '../api';

const CATEGORY_LABELS = {
  resources: 'Learning resources',
  absence: 'Absence & lateness',
  reports: 'Report cards',
  general: 'General announcements'
};

// Shared by every portal's profile page. Saves to /profile/notifications, which
// works from any signed-in session (the endpoint decodes whatever token is on
// the request).
export default function NotificationPreferences() {
  const [prefs, setPrefs] = useState(null);
  const [cats, setCats] = useState([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/profile/notifications')
      .then((res) => {
        setPrefs(res.data.preferences);
        setCats(res.data.categories || []);
      })
      .catch((e) => setErr(e.response?.data?.error || 'Could not load notification settings.'));
  }, []);

  const toggle = (key) => setPrefs((p) => ({ ...p, [key]: !p[key] }));
  const toggleCat = (key) => setPrefs((p) => ({
    ...p,
    categories: { ...p.categories, [key]: !p.categories[key] }
  }));

  const save = async () => {
    setErr(''); setMsg(''); setBusy(true);
    try {
      const res = await api.put('/profile/notifications', {
        emailEnabled: prefs.emailEnabled,
        inAppEnabled: prefs.inAppEnabled,
        categories: prefs.categories
      });
      setPrefs(res.data.preferences);
      setMsg('Notification settings saved.');
    } catch (e) {
      setErr(e.response?.data?.error || 'Could not save notification settings.');
    }
    setBusy(false);
  };

  if (!prefs) {
    return (
      <div className="glass card mt-4">
        <div style={{ fontWeight: 700, fontSize: 15 }}>Notifications</div>
        {err ? <div className="error-text" style={{ marginTop: 8 }}>{err}</div>
          : <div className="text-muted" style={{ fontSize: 13, marginTop: 6 }}>Loading…</div>}
      </div>
    );
  }

  return (
    <div className="glass card mt-4">
      <div style={{ fontWeight: 700, fontSize: 15 }}>Notifications</div>
      <div className="text-muted" style={{ fontSize: 13, marginTop: 2 }}>
        Choose how the school reaches you. Email is sent to {prefs.email || 'the address on your account'}.
      </div>
      {err && <div className="error-text" style={{ marginTop: 8 }}>{err}</div>}
      {msg && <div className="success-text" style={{ marginTop: 8 }}>{msg}</div>}

      <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
          <input type="checkbox" checked={prefs.inAppEnabled} onChange={() => toggle('inAppEnabled')} />
          <span style={{ fontSize: 14 }}>In-app notifications (bell)</span>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
          <input type="checkbox" checked={prefs.emailEnabled} onChange={() => toggle('emailEnabled')} />
          <span style={{ fontSize: 14 }}>Email notifications</span>
        </label>
      </div>

      <div style={{ marginTop: 16, fontWeight: 600, fontSize: 14 }}>Alert me about</div>
      <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {cats.map((key) => (
          <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={prefs.categories[key] !== false}
              onChange={() => toggleCat(key)}
            />
            <span style={{ fontSize: 14 }}>{CATEGORY_LABELS[key] || key}</span>
          </label>
        ))}
      </div>

      <button className="btn btn-primary btn-sm mt-4" onClick={save} disabled={busy}>
        {busy ? 'Saving…' : 'Save notification settings'}
      </button>
    </div>
  );
}