import { useState } from 'react';
import api from '../../api';
import '../pages.css';

export default function ParentChangePassword() {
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
      await api.post('/auth/parent/change-password', { currentPassword: form.currentPassword, newPassword: form.newPassword });
      setMsg('Password updated successfully.');
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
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
        <div>
          <label className="lb">Current Password {sessionStorage.getItem('pw_required') ? '' : '(leave blank on first login)'}</label>
          <input type="password" value={form.currentPassword} onChange={e => setForm({ ...form, currentPassword: e.target.value })} autoComplete="current-password" />
        </div>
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