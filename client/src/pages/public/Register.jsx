import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import '../pages.css';

const STEPS = [
  { n: 1, label: 'Student' },
  { n: 2, label: 'Parent' },
  { n: 3, label: 'Grade' },
  { n: 4, label: 'Account' },
  { n: 5, label: 'Payment' },
  { n: 6, label: 'Submit' }
];

function Field({ label, children }) {
  return (
    <div>
      <label className="lb">{label}</label>
      {children}
    </div>
  );
}

export default function Register() {
  const [schools, setSchools] = useState([]);
  const [schoolId, setSchoolId] = useState('');
  const [settings, setSettings] = useState(null);
  const [pg, setPg] = useState(1);
  const [regId, setRegId] = useState(() => sessionStorage.getItem('eduos_reg_id') || '');
  // The server issues a per-registration applicantToken on the first save and
  // requires it on every later step. It is kept in sessionStorage (not a
  // cookie) so a refresh or a payment redirect can resume the same draft.
  const [token, setToken] = useState(() => sessionStorage.getItem('eduos_applicant_token') || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(null);

  const [student, setStudent] = useState({ fullName: '', age: '', email: '', phone: '' });
  const [studentFayda, setStudentFayda] = useState(null);
  const [parent, setParent] = useState({ fullName: '', age: '', phone: '', email: '', occupation: '' });
  const [parentFayda, setParentFayda] = useState(null);
  const [gradeForm, setGradeForm] = useState({ grade: 9, section: 'A', stream: 'Natural Science', academicYear: String(new Date().getFullYear()) });
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [photo, setPhoto] = useState(null);
  const [reportCard, setReportCard] = useState(null);
  const [parentPhoto, setParentPhoto] = useState(null);

  const [payMethod, setPayMethod] = useState('Receipt');
  const [paid, setPaid] = useState(false);
  const [receiptPath, setReceiptPath] = useState('');
  const [needsText, setNeedsText] = useState(false);
  const [rawText, setRawText] = useState('');
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [receiptFile, setReceiptFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    api.get('/auth/schools').then(res => {
      const list = res.data.schools || [];
      setSchools(list);
      if (list.length) setSchoolId(list[0]._id);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!schoolId) return;
    api.get(`/registrar/settings/${schoolId}`).then(res => {
      setSettings(res.data.settings || null);
    }).catch(() => setSettings(null));
  }, [schoolId]);

  // Resume an in-progress draft after a refresh or an external bank redirect.
  useEffect(() => {
    if (!regId || !token) return;
    let cancelled = false;
    api.get(`/registrar/registration/${regId}`, { params: { applicantToken: token } })
      .then(res => {
        if (cancelled) return;
        const reg = res.data.registration;
        if (!reg || reg.status !== 'incomplete') {
          sessionStorage.removeItem('eduos_reg_id');
          sessionStorage.removeItem('eduos_applicant_token');
          setRegId('');
          setToken('');
          return;
        }
        setSchoolId(reg.schoolId);
        setStudent(s => ({ ...s, ...reg.studentInfo }));
        setParent(p => ({ ...p, ...reg.parentInfo }));
        setGradeForm(g => ({
          ...g,
          grade: reg.grade ?? g.grade,
          section: reg.section ?? g.section,
          stream: reg.stream ?? g.stream,
          academicYear: reg.academicYear ?? g.academicYear
        }));
        if (reg.payment && reg.payment.reference) setReference(reg.payment.reference);
        if (reg.payment && reg.payment.amount != null) setAmount(String(reg.payment.amount));
        setPg(Math.min(5, (reg.step || 2)));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [regId, token]);

  const paymentMode = settings ? settings.mode : null;
  const paymentRequired = paymentMode === 'required';

  const rememberRegistration = (reg, newToken) => {
    const t = newToken || token;
    if (t) {
      setToken(t);
      sessionStorage.setItem('eduos_applicant_token', t);
    }
    if (reg && reg._id) {
      setRegId(reg._id);
      sessionStorage.setItem('eduos_reg_id', reg._id);
    }
  };

  const saveJson = async (payload) => {
    setError('');
    const res = await api.post('/registrar/registration', {
      schoolId,
      ...(regId ? { existingId: regId, applicantToken: token } : {}),
      ...payload
    });
    const reg = res.data.registration;
    rememberRegistration(reg, res.data.applicantToken);
    return reg;
  };

  const uploadFile = async (name, file, existingId, step) => {
    const fd = new FormData();
    fd.append('schoolId', schoolId);
    if (existingId) {
      fd.append('existingId', existingId);
      fd.append('applicantToken', token);
    }
    fd.append(name, file);
    if (step) fd.append('step', String(step));
    const res = await api.post('/registrar/registration', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
    rememberRegistration(res.data.registration, res.data.applicantToken);
    return res.data.registration;
  };

  const step1 = async (e) => {
    e.preventDefault();
    if (!student.fullName) return setError('Student full name is required.');
    try {
      const reg = await saveJson({ step: '2', studentInfo: { ...student, age: student.age ? Number(student.age) : undefined } });
      const id = reg._id;
      if (photo) await uploadFile('studentPhoto', photo, id, 2);
      if (reportCard) await uploadFile('reportCard', reportCard, id, 2);
      if (studentFayda) await uploadFile('studentFayda', studentFayda, id, 2);
      setPg(2);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save student details.');
    }
  };

  const step2 = async (e) => {
    e.preventDefault();
    if (!parent.fullName) return setError('Parent/guardian full name is required.');
    try {
      const reg = await saveJson({ step: '3', parentInfo: { ...parent, age: parent.age ? Number(parent.age) : undefined } });
      const id = reg._id;
      if (parentPhoto) await uploadFile('parentPhoto', parentPhoto, id, 3);
      if (parentFayda) await uploadFile('parentFayda', parentFayda, id, 3);
      setPg(3);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save parent details.');
    }
  };

  const step3 = async (e) => {
    e.preventDefault();
    try {
      await saveJson({ step: '4', ...gradeForm, grade: Number(gradeForm.grade) });
      setPg(4);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save grade details.');
    }
  };

  const step4 = async (e) => {
    e.preventDefault();
    if (password.length < 6) return setError('Password must be at least 6 characters.');
    if (password !== confirm) return setError('Passwords do not match.');
    try {
      await saveJson({ step: '5', password });
      setPg(5);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save account details.');
    }
  };

  const uploadReceipt = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    setUploading(true);
    setNeedsText(false);
    try {
      const fd = new FormData();
      fd.append('method', payMethod);
      fd.append('applicantToken', token);
      if (receiptFile) fd.append('receipt', receiptFile);
      if (rawText) fd.append('rawText', rawText);
      if (reference) fd.append('reference', reference);
      const res = await api.post(`/registrar/registration/${regId}/payment`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      const p = res.data.registration ? res.data.registration.payment : {};
      setPaid(true);
      if (res.data.filePath) setReceiptPath(res.data.filePath);
      if (res.data.needsText) {
        setNeedsText(true);
      } else {
        if (p.amount) setAmount(String(p.amount));
        if (p.reference) setReference(p.reference);
        setPg(6);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to upload receipt.');
    }
    setSubmitting(false);
    setUploading(false);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await api.post(`/registrar/registration/${regId}/submit`, { applicantToken: token });
      setSuccess(res.data.registration);
      // The draft is spent once it is with the registrar; drop the local
      // session keys so a later visit starts a clean application.
      sessionStorage.removeItem('eduos_reg_id');
      sessionStorage.removeItem('eduos_applicant_token');
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to submit registration.');
    }
    setSubmitting(false);
  };

  const set = (fn) => (ev) => fn(ev.target.value);

  if (success) {
    return (
      <div className="page fade-in" style={{ maxWidth: 560, margin: '0 auto', paddingTop: 40 }}>
        <div className="glass panel">
          <h1 className="panel-title" style={{ textAlign: 'center', fontSize: 20 }}>Registration Submitted</h1>
          <div className="success-text" style={{ textAlign: 'center', marginBottom: 12 }}>Your request has been sent for review.</div>
          <p className="text-muted" style={{ textAlign: 'center', marginBottom: 18 }}>
            Request ID: <strong style={{ color: 'var(--text-main)' }}>{success._id}</strong> · Status: <strong style={{ color: 'var(--accent)' }}>{success.status}</strong>
          </p>
          <p className="text-muted" style={{ textAlign: 'center', fontSize: 13 }}>
            The school will review your registration and email your credentials once approved.
          </p>
          <div style={{ marginTop: 22, display: 'flex', justifyContent: 'center', gap: 12 }}>
            <Link to="/welcome" className="btn btn-ghost btn-sm">← Back to home</Link>
            <Link to="/login" className="btn btn-primary btn-sm">Go to sign in</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page fade-in" style={{ maxWidth: 600, margin: '0 auto', paddingTop: 30 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 14 }}>
        <h1 className="page-title">New Student Registration</h1>
        <Link to="/welcome" className="btn btn-ghost btn-sm">← Back</Link>
      </div>

      <div className="glass panel" style={{ marginBottom: 16, padding: 16 }}>
        <Field label="School">
          <select value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
            {schools.map(s => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
        </Field>
        {paymentMode && (
          <p className="text-muted" style={{ fontSize: 12, marginTop: 8 }}>
            Payment for this school: <strong>{paymentMode === 'required' ? 'Required' : paymentMode === 'free' ? 'Not required' : 'Optional'}</strong>
            {settings && settings.amount > 0 && ` · ${settings.amount} ${settings.currency || 'ETB'}`}
          </p>
        )}
      </div>

      <div style={{ display: 'flex', gap: 6, marginBottom: 20, flexWrap: 'wrap' }}>
        {STEPS.map(s => (
          <span
            key={s.n}
            style={{
              flex: 1, minWidth: 60, textAlign: 'center', padding: '6px 4px', borderRadius: 8,
              fontSize: 11, fontWeight: 600,
              background: s.n === pg ? 'linear-gradient(135deg, var(--primary), var(--secondary))' : 'rgba(255,255,255,.05)',
              color: s.n === pg ? '#fff' : 'var(--text-muted)'
            }}
          >
            {s.n}. {s.label}
          </span>
        ))}
      </div>

      {error && <div className="error-text" style={{ marginBottom: 14 }}>{error}</div>}

      {pg === 1 && (
        <form className="glass panel" onSubmit={step1} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="panel-title">Step 1 · Student Details</h2>
          <Field label="Full Name *">
            <input value={student.fullName} onChange={set(v => setStudent({ ...student, fullName: v }))} placeholder="Full name" required />
          </Field>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Age">
              <input type="number" value={student.age} onChange={set(v => setStudent({ ...student, age: v }))} placeholder="Age" />
            </Field>
            <Field label="Phone">
              <input value={student.phone} onChange={set(v => setStudent({ ...student, phone: v }))} placeholder="Phone" />
            </Field>
          </div>
          <Field label="Email">
            <input type="email" value={student.email} onChange={set(v => setStudent({ ...student, email: v }))} placeholder="Email" />
          </Field>
          <Field label="Fayda ID File (optional)">
            <input type="file" accept="image/*,.pdf,.doc,.docx" onChange={(e) => setStudentFayda(e.target.files[0] || null)} />
          </Field>
          <Field label="Student Photo (optional)">
            <input type="file" accept="image/*,.pdf,.doc,.docx" onChange={(e) => setPhoto(e.target.files[0] || null)} />
          </Field>
          <Field label="Previous Report Card (optional)">
            <input type="file" accept="image/*,.pdf,.doc,.docx" onChange={(e) => setReportCard(e.target.files[0] || null)} />
          </Field>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary">Next →</button>
          </div>
        </form>
      )}

      {pg === 2 && (
        <form className="glass panel" onSubmit={step2} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="panel-title">Step 2 · Parent / Guardian Details</h2>
          <Field label="Full Name *">
            <input value={parent.fullName} onChange={set(v => setParent({ ...parent, fullName: v }))} placeholder="Full name" required />
          </Field>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Phone">
              <input value={parent.phone} onChange={set(v => setParent({ ...parent, phone: v }))} placeholder="Phone" />
            </Field>
            <Field label="Age">
              <input type="number" value={parent.age} onChange={set(v => setParent({ ...parent, age: v }))} placeholder="Age" />
            </Field>
          </div>
          <Field label="Email">
            <input type="email" value={parent.email} onChange={set(v => setParent({ ...parent, email: v }))} placeholder="Email" />
          </Field>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Fayda ID File (optional)">
              <input type="file" accept="image/*,.pdf,.doc,.docx" onChange={(e) => setParentFayda(e.target.files[0] || null)} />
            </Field>
            <Field label="Occupation (optional)">
              <input value={parent.occupation} onChange={set(v => setParent({ ...parent, occupation: v }))} placeholder="Occupation" />
            </Field>
          </div>
          <Field label="Parent Photo (optional)">
            <input type="file" accept="image/*,.pdf,.doc,.docx" onChange={(e) => setParentPhoto(e.target.files[0] || null)} />
          </Field>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <button type="button" className="btn btn-ghost" onClick={() => setPg(1)}>← Back</button>
            <button type="submit" className="btn btn-primary">Next →</button>
          </div>
        </form>
      )}

      {pg === 3 && (
        <form className="glass panel" onSubmit={step3} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="panel-title">Step 3 · Grade, Section & Stream</h2>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Grade (9–12)">
              <select value={gradeForm.grade} onChange={(e) => setGradeForm({ ...gradeForm, grade: Number(e.target.value) })}>
                {[9, 10, 11, 12].map(g => <option key={g} value={g}>{g}</option>)}
              </select>
            </Field>
            <Field label="Section">
              <input value={gradeForm.section} onChange={set(v => setGradeForm({ ...gradeForm, section: v }))} placeholder="e.g. A" />
            </Field>
          </div>
          <Field label="Stream (for Grade 11–12)">
            <select value={gradeForm.stream} onChange={(e) => setGradeForm({ ...gradeForm, stream: e.target.value })}>
              <option value="Natural Science">Natural Science</option>
              <option value="Social Science">Social Science</option>
            </select>
          </Field>
          <Field label="Academic Year">
            <input value={gradeForm.academicYear} onChange={set(v => setGradeForm({ ...gradeForm, academicYear: v }))} />
          </Field>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <button type="button" className="btn btn-ghost" onClick={() => setPg(2)}>← Back</button>
            <button type="submit" className="btn btn-primary">Next →</button>
          </div>
        </form>
      )}

      {pg === 4 && (
        <form className="glass panel" onSubmit={step4} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="panel-title">Step 4 · Student Login Account</h2>
          <Field label="Password (min 6 characters)">
            <input type="password" value={password} onChange={set(setPassword)} placeholder="Create a password" autoComplete="new-password" />
          </Field>
          <Field label="Confirm Password">
            <input type="password" value={confirm} onChange={set(setConfirm)} placeholder="Confirm password" autoComplete="new-password" />
          </Field>
          <p className="text-muted" style={{ fontSize: 12 }}>
            This password will be used by the student to sign into the portal once the school approves this registration.
          </p>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <button type="button" className="btn btn-ghost" onClick={() => setPg(3)}>← Back</button>
            <button type="submit" className="btn btn-primary">Next →</button>
          </div>
        </form>
      )}

      {pg === 5 && (
        <form className="glass panel" onSubmit={uploadReceipt} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="panel-title">Step 5 · Payment {paymentRequired ? '(Required)' : '(Optional)'}</h2>
          {!paymentRequired && (
            <p className="text-muted" style={{ fontSize: 13 }}>
              Only complete this step if your school requires payment. You can skip it otherwise.
            </p>
          )}
          {paymentRequired && (
            <p className="text-muted" style={{ fontSize: 13 }}>
              This school requires a verified payment receipt to complete registration.
              {settings && ` Amount: ${settings.amount} ${settings.currency || 'ETB'}`}.
            </p>
          )}
          <Field label="Payment Method">
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              <option value="Receipt">Receipt</option>
              <option value="Telebirr">Telebirr</option>
              <option value="CBE Birr">CBE Birr</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Mobile Banking">Mobile Banking</option>
            </select>
          </Field>
          <Field label="Receipt Image/PDF">
            <input type="file" accept="image/*,.pdf" onChange={(e) => setReceiptFile(e.target.files[0] || null)} />
          </Field>
          <Field label="Reference (optional)">
            <input value={reference} onChange={set(setReference)} placeholder="Receipt reference number" />
          </Field>
          <Field label="Amount Paid (optional)">
            <input type="number" value={amount} onChange={set(setAmount)} placeholder="Amount" />
          </Field>
          {needsText && receiptPath && (
            <div>
              <p className="success-text" style={{ fontSize: 13, marginBottom: 6 }}>Receipt uploaded. It needs text verification — paste or type the receipt text below.</p>
              <Field label="Receipt Text">
                <textarea rows={4} value={rawText} onChange={(e) => setRawText(e.target.value)} placeholder="Paste the amount + reference text from the receipt" />
              </Field>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <button type="button" className="btn btn-ghost" onClick={() => setPg(4)}>← Back</button>
            <div style={{ display: 'flex', gap: 10 }}>
              {!paymentRequired && (
                <button type="button" className="btn btn-ghost" onClick={() => setPg(6)}>Skip</button>
              )}
              <button type="submit" className="btn btn-primary" disabled={uploading || submitting}>
                {uploading || submitting ? 'Uploading...' : needsText ? 'Verify & Continue' : 'Upload Receipt'}
              </button>
            </div>
          </div>
        </form>
      )}

      {pg === 6 && (
        <form className="glass panel" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="panel-title">Step 6 · Review & Submit</h2>
          <p className="text-muted" style={{ fontSize: 13 }}>
            Review your details before submitting. Once submitted, the school will review and email your credentials.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14 }}>
            <div><strong>School:</strong> {schools.find(s => s._id === schoolId)?.name || schoolId}</div>
            <div><strong>Student:</strong> {student.fullName || '—'} <span className="text-muted">(Grade {gradeForm.grade}</span>{gradeForm.grade > 10 ? `, ${gradeForm.stream})` : `, ${gradeForm.section})`}</div>
            <div><strong>Parent:</strong> {parent.fullName || '—'}</div>
            <div><strong>Academic Year:</strong> {gradeForm.academicYear}</div>
            {paymentMode && (
              <div>
                <strong>Payment:</strong> {paid ? `Verified receipt${reference ? ` · Ref: ${reference}` : ''}` : paymentRequired ? 'Missing — will be blocked' : 'Skipped / optional'}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <button type="button" className="btn btn-ghost" onClick={() => setPg(5)}>← Back</button>
            <button type="submit" className="btn btn-success" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Registration'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
