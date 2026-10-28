import { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { assetUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import BrandMark from '../components/BrandMark';
import { staffLanding } from '../components/RootRedirect';
import './login.css';

// The platform owner is not school-scoped. This is the sentinel the API uses to
// mean "no school", so the same form can serve every role without a second
// page and without the owner having to pick a school from a list.
const PLATFORM = '__superadmin__';

export default function UnifiedLogin() {
  const [schools, setSchools] = useState([]);
  const [schoolQuery, setSchoolQuery] = useState('');
  const [form, setForm] = useState({ schoolId: PLATFORM, username: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showRequest, setShowRequest] = useState(false);
  const [reqForm, setReqForm] = useState({ schoolName: '', contactName: '', contactEmail: '', region: '', adminUsername: '', adminFullName: '', adminPassword: '', message: '' });
  const [reqMsg, setReqMsg] = useState('');
  const [reqErr, setReqErr] = useState('');
  const [reqLoading, setReqLoading] = useState(false);
  const { session, setSession } = useAuth();
  const navigate = useNavigate();

  const isPlatform = form.schoolId === PLATFORM;

  useEffect(() => {
    if (session) {
      if (session.portal === 'admin') {
        navigate(staffLanding(session));
      }
      else if (session.portal === 'student') {
        if (session.resumeExamId) navigate(`/student/exam-session/${session.resumeExamId}`);
        else if (session.is_suspended) navigate('/student/suspended');
        else navigate(session.must_change_password ? '/student/change-password' : '/student/dashboard');
      }
      else if (session.portal === 'parent') navigate(session.must_change_password ? '/parent/change-password' : '/parent/dashboard');
      else if (session.portal === 'superadmin') navigate(session.must_change_password ? '/superadmin/change-password' : '/superadmin/dashboard');
      return;
    }
    // No school is pre-selected: defaulting to the first school in the list
    // signed people in as nobody in particular and was the most common reason
    // for "my password is correct but it will not let me in".
    api.get('/auth/schools').then(res => {
      setSchools(res.data.schools || []);
    }).catch(() => {});
  }, []);

  const visibleSchools = useMemo(() => {
    const q = schoolQuery.trim().toLowerCase();
    if (!q) return schools;
    return schools.filter(s => s.name.toLowerCase().includes(q));
  }, [schools, schoolQuery]);

  // Heads the card with the school's own logo once one is selected, so people
  // can see they picked the right school before typing anything.
  const selectedSchool = isPlatform ? null : schools.find(s => s._id === form.schoolId);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.username.trim() || !form.password) {
      setError('Enter your username and password.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/auth/login', {
        // The platform owner sends the sentinel; everyone else sends a real
        // school id, so the server never has to guess which one they meant.
        schoolId: isPlatform ? '' : form.schoolId,
        username: form.username.trim(),
        password: form.password
      });
      const portal = res.data.portal;
      if (res.data.token) localStorage.setItem('token', res.data.token);

      if (portal === 'admin') {
        setSession({ portal: 'admin', ...res.data.admin, school_suspended: false });
        // The server owns this: a registrar lands on admissions, a home-room
        // teacher on their class, academics on their own dashboard.
        navigate(res.data.redirect || '/admin/dashboard');
      } else if (portal === 'student') {
        setSession({ portal: 'student', school_id: res.data.student.school_id, student_id: res.data.student.student_id, first_name: res.data.student.first_name, last_name: res.data.student.last_name, must_change_password: res.data.must_change_password, is_suspended: false, school_logo: res.data.student.school_logo || '', resumeExamId: res.data.resumeExamId });
        if (res.data.resumeExamId) navigate(`/student/exam-session/${res.data.resumeExamId}`);
        else navigate(res.data.must_change_password ? '/student/change-password' : '/student/dashboard');
      } else if (portal === 'parent') {
        setSession({
          portal: 'parent',
          school_id: res.data.parent.school_id,
          username: res.data.parent.username,
          first_name: (res.data.parent.full_name || '').split(' ')[0],
          last_name: (res.data.parent.full_name || '').split(' ').slice(1).join(' '),
          full_name: res.data.parent.full_name,
          student_ids: res.data.parent.student_ids || [],
          must_change_password: res.data.must_change_password,
          school_logo: res.data.parent.school_logo || ''
        });
        navigate(res.data.redirect || (res.data.must_change_password ? '/parent/change-password' : '/parent/dashboard'));
      } else {
        setSession({ portal: 'superadmin', ...res.data });
        navigate(res.data.must_change_password ? '/superadmin/change-password' : '/superadmin/dashboard');
      }
    } catch (err) {
      const data = err.response?.data || {};
      if (data.suspended) {
        setSession({ portal: 'student', school_id: form.schoolId, student_id: form.username, is_suspended: true });
        navigate('/student/suspended');
        return;
      }
      if (data.schoolSuspended) {
        setError(data.reason || 'This school is currently suspended. Please contact your school administrator.');
        setLoading(false);
        return;
      }
      setError(data.error || 'Sign in failed. Check your school, username and password, then try again.');
      // The most common mistake on this form: the school is still on the
      // platform option while a school account is being used. Say so, instead
      // of leaving them to guess why "correct" credentials fail.
      if (isPlatform && !data.error && !data.suspended && !data.schoolSuspended) {
        setError('Sign in failed. If this is a school account (director, staff, student or parent), select your school above first.');
      }
    } finally {
      setLoading(false);
    }
  };

  const submitSchoolRequest = async (e) => {
    e.preventDefault();
    setReqErr(''); setReqMsg(''); setReqLoading(true);
    try {
      await api.post('/auth/school-request', reqForm);
      setReqMsg('Your request has been submitted. The platform owner will review it and approve your school.');
      setShowRequest(false);
      setTimeout(() => { setReqMsg(''); }, 8000);
    } catch (err) {
      setReqErr(err.response?.data?.error || 'Failed to submit request.');
    }
    setReqLoading(false);
  };

  const inp = (setter) => ({ onChange: (e) => setter(e.target.value) });

  return (
    <div className="login-wrap">
      <div className="login-card glass">
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          {selectedSchool && selectedSchool.logo
            ? <img src={assetUrl(selectedSchool.logo)} alt={selectedSchool.name} className="login-school-logo" />
            : (
              <>
                <BrandMark size={34} style={{ margin: '0 auto 10px' }} />
                <h1 className="login-title">EduOS</h1>
              </>
            )}
          <p className="text-muted">One account per person. Sign in to continue.</p>
        </div>

        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label className="lb" htmlFor="login-school">School</label>
            <input
              value={schoolQuery}
              onChange={(e) => setSchoolQuery(e.target.value)}
              placeholder="Search schools…"
              autoComplete="off"
              spellCheck={false}
            />
            <select
              id="login-school"
              value={form.schoolId}
              onChange={(e) => setForm({ ...form, schoolId: e.target.value })}
              style={{ marginTop: 8 }}
            >
              <option value={PLATFORM}>— EduOS Platform (Platform Owner) —</option>
              {visibleSchools.map(s => <option key={s._id} value={s._id}>{s.name}</option>)}
            </select>
            <div className="login-hint">
              {isPlatform
                ? 'Left on “EduOS Platform”, so this signs in as the platform owner — no school required.'
                : 'Directors, academic staff, students and parents sign in with their school.'}
            </div>
            {!isPlatform && (
              <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 6 }} onClick={() => { setSchoolQuery(''); setForm({ ...form, schoolId: PLATFORM }); }}>
                Signing in as the platform owner instead
              </button>
            )}
          </div>

          <div>
            <label className="lb" htmlFor="login-username">Username or ID</label>
            <input
              id="login-username"
              placeholder="Director / staff username · Student ID · Parent username"
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              autoComplete="username"
              spellCheck={false}
            />
            <div className="login-hint">
              Use the username your school created for you, or your Student ID / parent username.
            </div>
          </div>

          <div>
            <label className="lb" htmlFor="login-password">Password</label>
            <input
              id="login-password"
              type="password"
              placeholder="Your password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              autoComplete="current-password"
            />
          </div>

          {error && <div className="error-text">{error}</div>}
          <button className="btn btn-primary btn-block" disabled={loading}>
            {loading ? 'Signing in…' : 'Sign In'}
          </button>
        </form>

        {reqMsg && <div className="success-text" style={{ marginTop: 12, textAlign: 'center' }}>{reqMsg}</div>}

        <div className="login-foot">
          <div className="login-links">
            <Link to="/forgot-password">Forgot password?</Link>
            <Link to="/register">New student? Register enrollment →</Link>
          </div>
          <button type="button" className="btn btn-ghost btn-sm btn-block" onClick={() => { setShowRequest(p => !p); setReqErr(''); }}>
            {showRequest ? 'Hide school request' : 'New school? Request access →'}
          </button>
          <Link to="/welcome" className="login-back">← Back to home</Link>
        </div>

        {showRequest && (
          <form onSubmit={submitSchoolRequest} style={{ marginTop: 16, borderTop: '1px solid var(--card-border)', paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 700, fontFamily: 'Outfit', fontSize: 15 }}>Request School Access</div>
            <div>
              <label className="lb">School Name *</label>
              <input placeholder="Your school name" value={reqForm.schoolName} {...inp(v => setReqForm({ ...reqForm, schoolName: v }))} required />
            </div>
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label className="lb">Contact Name</label>
                <input placeholder="Director/principal" value={reqForm.contactName} {...inp(v => setReqForm({ ...reqForm, contactName: v }))} />
              </div>
              <div>
                <label className="lb">Contact Email</label>
                <input type="email" placeholder="Email" value={reqForm.contactEmail} {...inp(v => setReqForm({ ...reqForm, contactEmail: v }))} />
              </div>
            </div>
            <div>
              <label className="lb">Region / City</label>
              <input placeholder="e.g. Addis Ababa" value={reqForm.region} {...inp(v => setReqForm({ ...reqForm, region: v }))} />
            </div>
            <div>
              <label className="lb">Director Username *</label>
              <input placeholder="The username the director will sign in with" value={reqForm.adminUsername} {...inp(v => setReqForm({ ...reqForm, adminUsername: v }))} required />
            </div>
            <div>
              <label className="lb">Director Full Name *</label>
              <input placeholder="Full name" value={reqForm.adminFullName} {...inp(v => setReqForm({ ...reqForm, adminFullName: v }))} required />
            </div>
            <div>
              <label className="lb">Director Password *</label>
              <input type="password" placeholder="Min 6 characters" value={reqForm.adminPassword} {...inp(v => setReqForm({ ...reqForm, adminPassword: v }))} required />
            </div>
            <div>
              <label className="lb">Message (optional)</label>
              <textarea rows={2} placeholder="Anything else we should know?" value={reqForm.message} {...inp(v => setReqForm({ ...reqForm, message: v }))} />
            </div>
            {reqErr && <div className="error-text">{reqErr}</div>}
            <button className="btn btn-primary btn-block" disabled={reqLoading}>{reqLoading ? 'Submitting…' : 'Submit Request'}</button>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
              After approval, your school and director account will be ready to use.
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
