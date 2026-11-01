import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';
import BrandMark from '../components/BrandMark';
import './login.css';

const PLATFORM = '__superadmin__';

export default function ForgotPassword() {
  const navigate = useNavigate();
  const [mode, setMode] = useState('questions');

  const [schools, setSchools] = useState([]);
  const [schoolId, setSchoolId] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');

  const [step, setStep] = useState('start');
  const [challengeToken, setChallengeToken] = useState('');
  const [question, setQuestion] = useState('');
  const [questionIndex, setQuestionIndex] = useState(1);
  const [answer, setAnswer] = useState('');
  const [resetToken, setResetToken] = useState('');

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');

  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.get('/auth/schools')
      .then((res) => setSchools(res.data.schools || []))
      .catch(() => setSchools([]));
  }, []);

  const startRecovery = async (e) => {
    e.preventDefault();
    setError(''); setMsg(''); setLoading(true);
    try {
      const res = await api.post('/auth/recovery/start', {
        schoolId: schoolId === PLATFORM ? PLATFORM : schoolId,
        username: username.trim()
      });
      if (!res.data.available) {
        setMsg(res.data.message || 'Question-based recovery is not available for that account.');
        return;
      }
      setChallengeToken(res.data.challengeToken);
      setQuestion(res.data.questions[0]);
      setQuestionIndex(1);
      setStep('questions');
    } catch (err) {
      setError(err.response?.data?.error || 'Could not start recovery. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const submitAnswer = async (e) => {
    e.preventDefault();
    setError(''); setMsg(''); setLoading(true);
    try {
      const res = await api.post('/auth/recovery/answer', { challengeToken, answer });
      setAnswer('');
      if (res.data.complete) {
        setResetToken(res.data.resetToken);
        setStep('reset');
      } else {
        setChallengeToken(res.data.challengeToken);
        setQuestion(res.data.question);
        setQuestionIndex(res.data.step);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'That answer could not be verified. Please try again.');
      if (err.response?.data?.code === 'challenge_expired' || err.response?.data?.code === 'too_many_attempts') {
        setStep('start');
        setChallengeToken('');
      }
    } finally {
      setLoading(false);
    }
  };

  const resetPassword = async (e) => {
    e.preventDefault();
    setError(''); setMsg('');
    if (password !== confirm) { setError('The two passwords do not match.'); return; }
    if (password.length < 8) { setError('Choose a password of at least 8 characters.'); return; }
    setLoading(true);
    try {
      await api.post('/auth/recovery/reset', { resetToken, password, confirmPassword: confirm });
      setMsg('Your password has been reset. You can sign in now.');
      setTimeout(() => navigate('/login'), 1600);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not reset your password. Please start again.');
    } finally {
      setLoading(false);
    }
  };

  const sendEmailLink = async (e) => {
    e.preventDefault();
    setError(''); setMsg(''); setLoading(true);
    try {
      const res = await api.post('/auth/forgot-password', { email });
      setMsg(res.data.message || 'If that email is registered, a reset link has been sent.');
    } catch (err) {
      setError(err.response?.data?.error || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const shell = (title, subtitle, children) => (
    <div className="login-wrap">
      <div className="login-card glass" style={{ maxWidth: 470 }}>
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <BrandMark size={34} style={{ margin: '0 auto 10px' }} />
          <h1 className="login-title">EduOS</h1>
          <p className="text-muted">{title}</p>
          {subtitle && <p style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 6 }}>{subtitle}</p>}
        </div>
        {children}
        <div className="login-foot" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <button
            type="button"
            className="btn-link"
            style={{ background: 'none', border: 0, color: 'var(--primary)', cursor: 'pointer', padding: 0 }}
            onClick={() => { setMode(mode === 'questions' ? 'email' : 'questions'); setError(''); setMsg(''); setStep('start'); }}
          >
            {mode === 'questions' ? 'Use an emailed reset link instead' : 'Answer recovery questions instead'}
          </button>
          <Link to="/login">← Back to sign in</Link>
        </div>
      </div>
    </div>
  );

  if (mode === 'email') {
    return shell('Reset with an email link', 'Works for students, parents, school staff and the platform owner.', (
      <form onSubmit={sendEmailLink} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
          <div className="login-hint">Use the address the school recorded for your account.</div>
        </div>
        {error && <div className="error-text">{error}</div>}
        {msg && <div className="success-text">{msg}</div>}
        <button className="btn btn-primary btn-block" disabled={loading}>
          {loading ? 'Sending…' : 'Send reset link'}
        </button>
      </form>
    ));
  }

  if (step === 'questions') {
    return shell('Answer your recovery questions', 'One question at a time. All three must be correct.', (
      <form onSubmit={submitAnswer} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          {[1, 2, 3].map((n) => (
            <span
              key={n}
              aria-hidden="true"
              style={{
                height: 5, flex: 1, borderRadius: 99,
                background: n <= questionIndex ? 'var(--primary)' : 'var(--border)'
              }}
            />
          ))}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Question {questionIndex} of 3</div>
        <div>
          <label className="lb" htmlFor="recovery-answer">{question}</label>
          <input
            id="recovery-answer"
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            autoComplete="off"
            autoFocus
            required
          />
        </div>
        {error && <div className="error-text">{error}</div>}
        <button className="btn btn-primary btn-block" disabled={loading}>
          {loading ? 'Checking…' : 'Continue'}
        </button>
      </form>
    ));
  }

  if (step === 'reset') {
    return shell('Choose a new password', 'Your recovery answers were correct. This link works once.', (
      <form onSubmit={resetPassword} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <label className="lb" htmlFor="recovery-new">New password</label>
          <input id="recovery-new" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} required />
        </div>
        <div>
          <label className="lb" htmlFor="recovery-confirm">Confirm password</label>
          <input id="recovery-confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
        </div>
        {error && <div className="error-text">{error}</div>}
        {msg && <div className="success-text">{msg}</div>}
        <button className="btn btn-primary btn-block" disabled={loading}>
          {loading ? 'Resetting…' : 'Reset password'}
        </button>
      </form>
    ));
  }

  return shell('Recover your account', 'Choose your school and enter the username you use to sign in.', (
    <form onSubmit={startRecovery} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <label className="lb" htmlFor="recovery-school">School</label>
        <select id="recovery-school" value={schoolId} onChange={(e) => setSchoolId(e.target.value)} required>
          <option value="">Choose your school…</option>
          {schools.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          <option value={PLATFORM}>Platform owner</option>
        </select>
      </div>
      <div>
        <label className="lb" htmlFor="recovery-username">Username</label>
        <input
          id="recovery-username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          required
        />
        <div className="login-hint">Students can use their student ID or chosen username.</div>
      </div>
      {error && <div className="error-text">{error}</div>}
      {msg && <div className="success-text">{msg}</div>}
      <button className="btn btn-primary btn-block" disabled={loading}>
        {loading ? 'Checking…' : 'Continue'}
      </button>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0, textAlign: 'center' }}>
        No recovery questions set up? Use the emailed link option below, or ask your school office.
      </p>
    </form>
  ));
}
