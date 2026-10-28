import { useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import api from '../api';
import BrandMark from '../components/BrandMark';
import './login.css';

export default function ResetPassword() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setMsg('');
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    setLoading(true);
    try {
      const res = await api.post('/auth/reset-password', { token, newPassword: password });
      setMsg(res.data.message || 'Your password has been reset.');
      setTimeout(() => navigate('/login'), 1800);
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to reset password. Try again.');
    }
    setLoading(false);
  };

  return (
    <div className="login-wrap">
      <div className="login-card glass">
        <div style={{ textAlign: 'center', marginBottom: 22 }}>
          <BrandMark size={34} style={{ margin: '0 auto 10px' }} />
          <h1 className="login-title">EduOS</h1>
          <p className="text-muted">Choose a new password</p>
        </div>
        {!token ? (
          <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p className="error-text">This reset link is missing or invalid. Please request a new one.</p>
            <Link to="/forgot-password">Request a new reset link →</Link>
          </div>
        ) : (
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label className="lb">New Password</label>
              <input type="password" placeholder="Min 6 characters" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            <div>
              <label className="lb">Confirm Password</label>
              <input type="password" placeholder="Repeat new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            </div>
            {error && <div className="error-text">{error}</div>}
            {msg && <div className="success-text">{msg}</div>}
            <button className="btn btn-primary btn-block" disabled={loading}>
              {loading ? 'Resetting...' : 'Reset Password'}
            </button>
          </form>
        )}
        <div className="login-foot" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <Link to="/login">← Back to sign in</Link>
        </div>
      </div>
    </div>
  );
}
