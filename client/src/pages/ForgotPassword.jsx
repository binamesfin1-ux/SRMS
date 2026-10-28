import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';
import BrandMark from '../components/BrandMark';
import './login.css';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setMsg(''); setLoading(true);
    try {
      const res = await api.post('/auth/forgot-password', { email });
      setMsg(res.data.message || 'If that email is registered, a reset link has been sent.');
      setEmail('');
    } catch (err) {
      setError(err.response?.data?.error || 'Something went wrong. Please try again.');
    }
    setLoading(false);
  };

  return (
    <div className="login-wrap">
      <div className="login-card glass">
        <div style={{ textAlign: 'center', marginBottom: 22 }}>
          <BrandMark size={34} style={{ margin: '0 auto 10px' }} />
          <h1 className="login-title">EduOS</h1>
          <p className="text-muted">Reset your password</p>
        </div>
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', textAlign: 'center' }}>
            Enter the email on your account and we will send a link to set a new password.
            Works for students, parents, school staff and the platform owner.
          </p>
          <div>
            <label className="lb" htmlFor="forgot-email">Email</label>
            <input
              id="forgot-email"
              type="email"
              placeholder="you@school.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
            <div className="login-hint">Use the address your school or the registrar recorded for you.</div>
          </div>
          {error && <div className="error-text">{error}</div>}
          {msg && <div className="success-text">{msg}</div>}
          <button className="btn btn-primary btn-block" disabled={loading}>
            {loading ? 'Sending...' : 'Send Reset Link'}
          </button>
        </form>
        <div className="login-foot" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <Link to="/login">← Back to sign in</Link>
        </div>
      </div>
    </div>
  );
}
