import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import Icon from '../../components/Icon';
import { EnrollSection, EnrollFile, EnrollNav, EnrollProgress } from '../../components/enroll';
import { progressOf } from '../../components/enrollProgress';
import '../pages.css';
import '../enroll.css';

// Both the file picker and the school's payment settings need the same ceilings
// the server enforces, so an oversized upload is refused with a sentence before
// it spends the round trip. Mirrors PHOTO_MB / DOC_MB in
// server/src/utils/uploadLimits.js.
const MAX_PHOTO_MB = 5;
const MAX_DOC_MB = 10;

const PAY_METHODS = ['Receipt', 'Telebirr', 'CBE Birr', 'Bank Transfer', 'Mobile Banking'];

export default function Register() {
  const [schools, setSchools] = useState([]);
  const [schoolId, setSchoolId] = useState('');
  const [settings, setSettings] = useState(null);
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
  const [photo, setPhoto] = useState(null);
  const [reportCard, setReportCard] = useState(null);
  const [parentPhoto, setParentPhoto] = useState(null);

  const [payMethod, setPayMethod] = useState('Receipt');
  const [paid, setPaid] = useState(false);
  const [needsText, setNeedsText] = useState(false);
  const [rawText, setRawText] = useState('');
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [receiptFile, setReceiptFile] = useState(null);

  const forgetRegistration = () => {
    sessionStorage.removeItem('eduos_reg_id');
    sessionStorage.removeItem('eduos_applicant_token');
    setRegId('');
    setToken('');
  };

  useEffect(() => {
    api.get('/auth/schools').then(res => {
      const list = res.data.schools || [];
      setSchools(list);
      // Only seed a default when nothing is chosen yet. Writing list[0] blindly
      // pointed a resumed draft at the first school, so the very next save came
      // back as 403 "This registration belongs to a different school."
      if (list.length) setSchoolId(prev => prev || list[0]._id);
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
      })
      .catch(err => {
        if (cancelled) return;
        // 403 = token no longer matches, 404 = the draft is gone (registrar
        // cleaned it up). Either way the stored ids are dead weight: leaving
        // them made every later save fail against a registration that does not
        // exist. Anything else (offline, server hiccup) keeps the draft so the
        // applicant does not lose what they typed.
        const status = err.response?.status;
        if (status === 403 || status === 404) forgetRegistration();
      });
    return () => { cancelled = true; };
  }, [regId, token]);

  const paymentMode = settings ? settings.mode : null;
  const paymentRequired = paymentMode === 'required';
  // Nothing to collect when the school is free. Until the settings load we show
  // the section so the applicant is not surprised by it appearing mid-typing.
  const payShown = paymentMode !== 'free';
  // Streams only branch from Grade 11, so the field stays hidden below that.
  const showStream = Number(gradeForm.grade) > 10;

  const required = {
    'School': !!schoolId,
    'Student name': !!student.fullName.trim(),
    'Student email': !!student.email.trim(),
    'Parent name': !!parent.fullName.trim()
  };
  if (paymentRequired) required['Receipt'] = !!(receiptFile || paid || reference);
  const progress = progressOf(required);

  const navItems = [
    { id: 'sec-school', label: 'School', done: !!schoolId },
    { id: 'sec-student', label: 'Student', done: !!(student.fullName.trim() && student.email.trim()) },
    { id: 'sec-parent', label: 'Guardian', done: !!parent.fullName.trim() },
    { id: 'sec-grade', label: 'Grade', done: !!gradeForm.grade && !!gradeForm.section }
  ];
  if (payShown) navItems.push({ id: 'sec-payment', label: 'Payment', done: !paymentRequired || !!(receiptFile || paid || reference) });
  navItems.push({ id: 'sec-review', label: 'Review', done: progress.done === progress.total });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      let activeId = regId;
      let activeToken = token;

      const remember = (reg, newToken) => {
        const t = newToken || activeToken;
        if (t) { setToken(t); sessionStorage.setItem('eduos_applicant_token', t); }
        if (reg && reg._id) { setRegId(reg._id); sessionStorage.setItem('eduos_reg_id', reg._id); }
        activeToken = t;
        if (reg && reg._id) activeId = reg._id;
      };

      const persist = async (payload) => {
        try {
          const res = await api.post('/registrar/registration', {
            schoolId,
            ...(activeId ? { existingId: activeId, applicantToken: activeToken } : {}),
            ...payload
          });
          remember(res.data.registration, res.data.applicantToken);
          return res.data.registration;
        } catch (err) {
          // A stale draft pointed at another school would fail every save. Drop the
          // ids so the next attempt starts a fresh application instead of looping.
          if (err.response?.status === 403 && err.response?.data?.error?.includes('different school')) {
            forgetRegistration();
            throw new Error('That saved application belongs to a different school. Start a new application — nothing you typed on this screen was lost.');
          }
          throw err;
        }
      };

      const sendFile = async (name, file, step) => {
        const fd = new FormData();
        fd.append('schoolId', schoolId);
        if (activeId) {
          fd.append('existingId', activeId);
          fd.append('applicantToken', activeToken);
        }
        fd.append(name, file);
        if (step) fd.append('step', String(step));
        const res = await api.post('/registrar/registration', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
        remember(res.data.registration, res.data.applicantToken);
        return res.data.registration;
      };

      // On the receipt-text retry the details are already saved; only the
      // payment pass runs again, so typed values are never sent twice needlessly.
      if (!needsText) {
        if (!schoolId) throw new Error('Choose a school first.');
        if (!student.fullName.trim()) throw new Error('Student full name is required.');
        if (!student.email.trim()) throw new Error('Student email is required — the school sends the login details there after approval.');
        if (!parent.fullName.trim()) throw new Error('Parent/guardian full name is required.');

        await persist({ step: '2', studentInfo: { ...student, age: student.age ? Number(student.age) : undefined } });
        if (photo) await sendFile('studentPhoto', photo, 2);
        if (reportCard) await sendFile('reportCard', reportCard, 2);
        if (studentFayda) await sendFile('studentFayda', studentFayda, 2);

        await persist({ step: '3', parentInfo: { ...parent, age: parent.age ? Number(parent.age) : undefined } });
        if (parentPhoto) await sendFile('parentPhoto', parentPhoto, 3);
        if (parentFayda) await sendFile('parentFayda', parentFayda, 3);

        await persist({ step: '4', ...gradeForm, grade: Number(gradeForm.grade), stream: showStream ? gradeForm.stream : undefined });
      }

      if (payShown && (receiptFile || rawText || reference || paymentRequired)) {
        if (paymentRequired && !receiptFile && !paid && !reference) {
          throw new Error('This school requires a verified payment receipt. Attach your receipt to continue.');
        }
        const fd = new FormData();
        fd.append('method', payMethod);
        fd.append('applicantToken', activeToken);
        if (receiptFile) fd.append('receipt', receiptFile);
        if (rawText) fd.append('rawText', rawText);
        if (reference) fd.append('reference', reference);
        const res = await api.post(`/registrar/registration/${activeId}/payment`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
        const p = (res.data.registration && res.data.registration.payment) || {};
        if (res.data.needsText) {
          setNeedsText(true);
          setError('Receipt uploaded. It needs text verification — paste the amount and reference text from the receipt below, then submit again.');
          setSubmitting(false);
          return;
        }
        setPaid(true);
        if (p.amount) setAmount(String(p.amount));
        if (p.reference) setReference(p.reference);
        setNeedsText(false);
      }

      const res = await api.post(`/registrar/registration/${activeId}/submit`, { applicantToken: activeToken });
      setSuccess(res.data.registration);
      // The draft is spent once it is with the registrar; drop the local
      // session keys so a later visit starts a clean application.
      sessionStorage.removeItem('eduos_reg_id');
      sessionStorage.removeItem('eduos_applicant_token');
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to submit registration.');
    }
    setSubmitting(false);
  };

  if (success) {
    return (
      <div className="page fade-in" style={{ paddingTop: 40 }}>
        <div className="glass enroll-success">
          <div className="enroll-success-icon"><Icon name="checkCircle" size={34} /></div>
          <h1 className="enroll-hero-title" style={{ fontSize: 22 }}>Registration Submitted</h1>
          <p className="text-muted" style={{ marginTop: 10 }}>
            Your request has been sent for review.
          </p>
          <p className="text-muted" style={{ marginTop: 10, marginBottom: 20 }}>
            Request ID: <strong style={{ color: 'var(--text-main)' }}>{success._id}</strong> · Status:{' '}
            <strong style={{ color: 'var(--accent)' }}>{success.status}</strong>
          </p>
          <p className="text-muted" style={{ fontSize: 13, marginBottom: 22 }}>
            The school will review your registration and email your credentials once approved.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}>
            <Link to="/welcome" className="btn btn-ghost">← Back to home</Link>
            <Link to="/login" className="btn btn-primary">Go to sign in</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page fade-in">
      <div className="enroll-wrap">
        <header className="enroll-hero">
          <div className="enroll-hero-top">
            <div>
              <span className="enroll-hero-kicker">New Applicant</span>
              <h1 className="enroll-hero-title">Student Registration</h1>
              <p className="enroll-hero-sub">
                One form, top to bottom. Fill in each section and submit — the school
                reviews your application and emails the login details once approved.
              </p>
            </div>
            <Link to="/welcome" className="btn btn-ghost btn-sm">← Back</Link>
          </div>
          <EnrollProgress done={progress.done} total={progress.total} pct={progress.pct} label="Application completed" />
        </header>

        <div className="enroll-layout">
          <EnrollNav items={navItems} />

          <form onSubmit={submit} style={{ minWidth: 0 }}>
            <EnrollSection
              id="sec-school"
              icon="building"
              title="School"
              subtitle="Choose the school this application is for."
            >
              <div className="form-grid">
                <div className="form-field wide">
                  <label>School <span className="req">*</span></label>
                  <select
                    value={schoolId}
                    onChange={(e) => setSchoolId(e.target.value)}
                    disabled={!!regId}
                    style={regId ? { opacity: 0.65 } : undefined}
                  >
                    {schools.map(s => <option key={s._id} value={s._id}>{s.name}</option>)}
                  </select>
                  {regId && (
                    <div className="text-muted" style={{ fontSize: 12 }}>
                      The school is locked because this application has already been started.{' '}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: '2px 8px', fontSize: 12, display: 'inline' }}
                        onClick={() => { forgetRegistration(); setError(''); }}
                      >
                        Start a new application
                      </button>
                    </div>
                  )}
                </div>
              </div>
              {paymentMode && (
                <p className="text-muted" style={{ fontSize: 12, marginTop: 12 }}>
                  Payment for this school: <strong style={{ color: 'var(--text-main)' }}>
                    {paymentMode === 'required' ? 'Required' : paymentMode === 'free' ? 'Not required' : 'Optional'}
                  </strong>
                  {settings && settings.amount > 0 && ` · ${settings.amount} ${settings.currency || 'ETB'}`}
                </p>
              )}
            </EnrollSection>

            <EnrollSection
              id="sec-student"
              icon="user"
              title="Student Details"
              subtitle="The student's name and where the school can reach them."
            >
              <div className="form-grid">
                <div className="form-field">
                  <label>Full Name <span className="req">*</span></label>
                  <input value={student.fullName} onChange={(e) => setStudent({ ...student, fullName: e.target.value })} placeholder="Full name" required />
                </div>
                <div className="form-field">
                  <label>Age</label>
                  <input type="number" min="5" max="25" value={student.age} onChange={(e) => setStudent({ ...student, age: e.target.value })} placeholder="Age" />
                </div>
                <div className="form-field">
                  <label>Phone</label>
                  <input value={student.phone} onChange={(e) => setStudent({ ...student, phone: e.target.value })} placeholder="Phone" />
                </div>
                <div className="form-field">
                  <label>Email <span className="req">*</span></label>
                  <input type="email" value={student.email} onChange={(e) => setStudent({ ...student, email: e.target.value })} placeholder="Email" />
                </div>
                <EnrollFile
                  label={`Fayda ID (optional · max ${MAX_DOC_MB} MB)`}
                  name="studentFayda"
                  accept="image/*,.pdf,.doc,.docx"
                  maxMb={MAX_DOC_MB}
                  file={studentFayda}
                  onPick={(_, f) => setStudentFayda(f)}
                />
                <EnrollFile
                  label={`Student Photo (optional · max ${MAX_PHOTO_MB} MB)`}
                  name="studentPhoto"
                  accept="image/*,.pdf,.doc,.docx"
                  maxMb={MAX_PHOTO_MB}
                  file={photo}
                  onPick={(_, f) => setPhoto(f)}
                />
                <EnrollFile
                  label={`Previous Report Card (optional · max ${MAX_DOC_MB} MB)`}
                  name="reportCard"
                  accept="image/*,.pdf,.doc,.docx"
                  maxMb={MAX_DOC_MB}
                  file={reportCard}
                  onPick={(_, f) => setReportCard(f)}
                />
              </div>
            </EnrollSection>

            <EnrollSection
              id="sec-parent"
              icon="users"
              title="Parent / Guardian"
              subtitle="The family account is created from this and linked to the student."
            >
              <div className="form-grid">
                <div className="form-field">
                  <label>Full Name <span className="req">*</span></label>
                  <input value={parent.fullName} onChange={(e) => setParent({ ...parent, fullName: e.target.value })} placeholder="Full name" required />
                </div>
                <div className="form-field">
                  <label>Phone</label>
                  <input value={parent.phone} onChange={(e) => setParent({ ...parent, phone: e.target.value })} placeholder="Phone" />
                </div>
                <div className="form-field">
                  <label>Age</label>
                  <input type="number" min="18" max="100" value={parent.age} onChange={(e) => setParent({ ...parent, age: e.target.value })} placeholder="Age" />
                </div>
                <div className="form-field">
                  <label>Email</label>
                  <input type="email" value={parent.email} onChange={(e) => setParent({ ...parent, email: e.target.value })} placeholder="Email" />
                </div>
                <div className="form-field">
                  <label>Occupation (optional)</label>
                  <input value={parent.occupation} onChange={(e) => setParent({ ...parent, occupation: e.target.value })} placeholder="Occupation" />
                </div>
                <EnrollFile
                  label={`Fayda ID (optional · max ${MAX_DOC_MB} MB)`}
                  name="parentFayda"
                  accept="image/*,.pdf,.doc,.docx"
                  maxMb={MAX_DOC_MB}
                  file={parentFayda}
                  onPick={(_, f) => setParentFayda(f)}
                />
                <EnrollFile
                  label={`Parent Photo (optional · max ${MAX_PHOTO_MB} MB)`}
                  name="parentPhoto"
                  accept="image/*,.pdf,.doc,.docx"
                  maxMb={MAX_PHOTO_MB}
                  file={parentPhoto}
                  onPick={(_, f) => setParentPhoto(f)}
                />
              </div>
            </EnrollSection>

            <EnrollSection
              id="sec-grade"
              icon="grad"
              title="Grade, Section & Stream"
              subtitle="Where the student will be placed for the academic year."
            >
              <div className="form-grid">
                <div className="form-field">
                  <label>Grade (9–12)</label>
                  <select value={gradeForm.grade} onChange={(e) => setGradeForm({ ...gradeForm, grade: Number(e.target.value) })}>
                    {[9, 10, 11, 12].map(g => <option key={g} value={g}>{g}</option>)}
                  </select>
                </div>
                <div className="form-field">
                  <label>Section</label>
                  <input value={gradeForm.section} onChange={(e) => setGradeForm({ ...gradeForm, section: e.target.value })} placeholder="e.g. A" />
                </div>
                {showStream && (
                  <div className="form-field">
                    <label>Stream <span className="req">*</span></label>
                    <select value={gradeForm.stream} onChange={(e) => setGradeForm({ ...gradeForm, stream: e.target.value })}>
                      <option value="Natural Science">Natural Science</option>
                      <option value="Social Science">Social Science</option>
                    </select>
                  </div>
                )}
                <div className="form-field">
                  <label>Academic Year</label>
                  <input value={gradeForm.academicYear} onChange={(e) => setGradeForm({ ...gradeForm, academicYear: e.target.value })} />
                </div>
              </div>
            </EnrollSection>

            {payShown && (
              <EnrollSection
                id="sec-payment"
                icon="wallet"
                title={`Payment${paymentRequired ? ' (Required)' : ' (Optional)'}`}
                subtitle={paymentRequired
                  ? `This school requires a verified payment receipt to complete registration.${settings && settings.amount ? ` Amount: ${settings.amount} ${settings.currency || 'ETB'}.` : ''}`
                  : 'Only complete this step if your school requires payment. You can skip it otherwise.'}
                tag={paymentRequired
                  ? <span className="tag tag-red">Required</span>
                  : <span className="tag tag-amber">Optional</span>}
              >
                <div className="form-grid">
                  <div className="form-field">
                    <label>Payment Method</label>
                    <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                      {PAY_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                  <div className="form-field">
                    <label>Reference (optional)</label>
                    <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Receipt reference number" />
                  </div>
                  <div className="form-field">
                    <label>Amount Paid (optional)</label>
                    <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount" />
                  </div>
                  <EnrollFile
                    label={`Receipt Image / PDF (max ${MAX_DOC_MB} MB)`}
                    name="receipt"
                    accept="image/*,.pdf"
                    maxMb={MAX_DOC_MB}
                    file={receiptFile}
                    onPick={(_, f) => setReceiptFile(f)}
                    wide
                    hint={paymentRequired ? 'Required to complete registration.' : 'Optional.'}
                  />
                </div>
                {needsText && (
                  <div className="form-field" style={{ marginTop: 14 }}>
                    <label>Receipt Text</label>
                    <textarea rows={4} value={rawText} onChange={(e) => setRawText(e.target.value)} placeholder="Paste the amount + reference text from the receipt" />
                  </div>
                )}
              </EnrollSection>
            )}

            <EnrollSection
              id="sec-review"
              icon="checkCircle"
              title="Review & Submit"
              subtitle="Check everything is right, then send your application to the school."
            >
              <div className="enroll-summary">
                <div className="enroll-summary-item">
                  <span>School</span>
                  <strong>{schools.find(s => s._id === schoolId)?.name || '—'}</strong>
                </div>
                <div className="enroll-summary-item">
                  <span>Student</span>
                  <strong>{student.fullName || '—'}</strong>
                </div>
                <div className="enroll-summary-item">
                  <span>Parent / Guardian</span>
                  <strong>{parent.fullName || '—'}</strong>
                </div>
                <div className="enroll-summary-item">
                  <span>Grade</span>
                  <strong>
                    Grade {gradeForm.grade}{gradeForm.grade > 10 ? ` · ${gradeForm.stream}` : ` · Section ${gradeForm.section}`}
                  </strong>
                </div>
                <div className="enroll-summary-item">
                  <span>Academic Year</span>
                  <strong>{gradeForm.academicYear || '—'}</strong>
                </div>
                {payShown && (
                  <div className="enroll-summary-item">
                    <span>Payment</span>
                    <strong>
                      {paid ? `Receipt attached${reference ? ` · ${reference}` : ''}` : paymentRequired ? 'Missing — required' : 'Optional / skipped'}
                    </strong>
                  </div>
                )}
              </div>
              {error && <div className="alert alert-error" role="alert" style={{ marginTop: 16 }}>{error}</div>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
                <button type="submit" className="btn btn-primary btn-lg" disabled={submitting}>
                  {submitting ? 'Submitting...' : needsText ? 'Verify & Submit' : 'Submit Registration'}
                </button>
              </div>
            </EnrollSection>

            <div className="enroll-actions">
              <span className="enroll-actions-note">
                {progress.done === progress.total
                  ? 'Ready to submit.'
                  : `${progress.total - progress.done} required field${progress.total - progress.done === 1 ? '' : 's'} left.`}
              </span>
              <Link to="/welcome" className="btn btn-ghost">Cancel</Link>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Submitting...' : 'Submit Registration'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
