import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import '../pages.css';

export default function ParentChangePassword() {
  const { session, setSession } = useAuth();
  const navigate = useNavigate();
  // Same forced-first-login rule as the student page. The old `pw_required`
  // session key was never written anywhere, so the hint was always shown.
  const forced = session?.must_change_password === true;
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    if (form.newPassword.length < 6) return setErr('New password must be at least 6 characters.');
    if (form.newPassword !== form.confirm) return setErr('Passwords do not match.');
    setBusy(true);
    try {
      const payload = forced
        ? { newPassword: form.newPassword }
        : { currentPassword: form.currentPassword, newPassword: form.newPassword };
      await api.post('/auth/parent/change-password', payload);
      setMsg('Password updated successfully.');
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
      // The server clears the flag in the database; mirror that here so the
      // restore redirect does not keep sending this parent back to this page.
      setSession({ ...session, must_change_password: false });
      setTimeout(() => navigate('/parent/dashboard'), 1200);
    } catch (e) {
      setErr(e.response?.data?.error || 'Failed to update password.');
    }
    setBusy(false);
  };

  return (
    <div className="page fade-in" style={{ maxWidth: 460 }}>
      <h2 className="page-title">Change Password</h2>
      {err && <div className="error-text">{err}</div>}
      {msg && <div className="success-text">{msg}</div>}
      <form onSubmit={submit} className="glass panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!forced && (
          <div>
            <label className="lb">Current Password</label>
            <input type="password" value={form.currentPassword} onChange={e => setForm({ ...form, currentPassword: e.target.value })} autoComplete="current-password" required />
          </div>
        )}
        <div>
          <label className="lb">New Password</label>
          <input type="password" value={form.newPassword} onChange={e => setForm({ ...form, newPassword: e.target.value })} autoComplete="new-password" />
        </div>
        <div>
          <label className="lb">Confirm New Password</label>
          <input type="password" value={form.confirm} onChange={e => setForm({ ...form, confirm: e.target.value })} autoComplete="new-password" />
        </div>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Saving…' : 'Update Password'}</button>
      </form>
    </div>
  );
}