import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRoleFlags } from '../../utils/portal';
import api from '../../api';
import '../pages.css';

// Bytes, and the same ceilings the server enforces. Checked here as well so a
// 40 MB phone photo is refused with a sentence instead of a failed upload.
// Mirrors PHOTO_MB / DOC_MB in server/src/utils/uploadLimits.js. Kept in step so the
// browser rejects an oversized file before spending the upload, and the server's 413
// (which fires if the browser check is bypassed) quotes the same number.
const MAX_PHOTO_MB = 5;
const MAX_DOC_MB = 10;

const DIETS = ['regular', 'vegetarian', 'vegan', 'halal', 'no-beef', 'no-pork', 'gluten-free', 'diabetic', 'other'];

// Same options the public wizard offers, so a Payment row reads identically no
// matter which door the student came through.
const PAY_METHODS = ['Receipt', 'Telebirr', 'CBE Birr', 'Bank Transfer', 'Mobile Banking'];

function mb(bytes) { return Math.round(bytes / (1024 * 1024) * 10) / 10; }

// Renders its own .form-field so it can sit directly in the form grid. `wide`
// spans two columns for the longer fields.
function FileField({ label, name, accept, maxMb, file, onPick, hint, wide }) {
  const tooBig = file && file.size > maxMb * 1024 * 1024;
  return (
    <div className={wide ? 'form-field half' : 'form-field'}>
      <label className="text-muted" style={{ fontSize: 12 }}>{label}</label>
      <input
        type="file"
        accept={accept}
        onChange={e => onPick(name, e.target.files[0] || null)}
      />
      {tooBig
        ? <span className="error-text" style={{ fontSize: 12 }}>{mb(file.size)} MB — too large, keep it under {maxMb} MB.</span>
        : file
          ? <span className="text-muted" style={{ fontSize: 12 }}>{file.name} · {mb(file.size)} MB</span>
          : hint
            ? <span className="text-muted" style={{ fontSize: 12 }}>{hint}</span>
            : null}
    </div>
  );
}

export default function AdminStudentAdd() {
  const { isRegistrar, base } = useRoleFlags();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    // --- student ---
    firstName: '', lastName: '', sex: 'M', age: '', phone: '', email: '',
    faydaId: '', allergies: '', diet: 'regular', dietNote: '',
    // --- grade ---
    grade: '', section: '', stream: '', academicYear: String(new Date().getFullYear()),
    // --- account ---
    studentId: '', password: '',
    // --- guardian ---
    guardianName: '', guardianPhone: '', guardianAge: '', guardianEmail: '',
    guardianOccupation: '', guardianFaydaId: '', parentPassword: '',
    // --- health / history (the wizard collects these on paper) ---
    medicalAllergies: '', medicalMedications: '', medicalConditions: '', bloodType: '',
    previousSchoolName: '', previousSchoolAddress: '', previousSchoolFrom: '', previousSchoolTo: '', leavingReason: '',
    // --- payment ---
    paymentMethod: '', paymentReference: '', paymentAmount: ''
  });
  const [files, setFiles] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // The school's own payment rules decide whether this section appears at all, so
  // they are read before rendering rather than hard-coded. Falls back to the same
  // default the wizard uses when a school has never saved settings.
  const [pay, setPay] = useState({ mode: 'optional', amount: 0, currency: 'ETB', receiptRequired: true, accountNumber: '' });

  useEffect(() => {
    let alive = true;
    api.get('/registrar/payment-settings')
      .then((res) => {
        if (!alive) return;
        const s = res.data?.settings;
        if (s) setPay(s);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  // Enrollment is admissions work. The registrar owns it outright; the director
  // can see the form but the server refuses their submission.
  if (!isRegistrar) {
    return (
      <div className="page fade-in">
        <div className="empty" style={{ paddingTop: 80 }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
          <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Admissions Only</div>
          <div className="text-muted">
            Only the registrar can enroll students. Ask the admissions office to add this student.
          </div>
        </div>
      </div>
    );
  }

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const pick = (name, file) => setFiles((prev) => ({ ...prev, [name]: file }));

  const showStream = Number(form.grade) > 10;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    // Photos are held to a smaller ceiling than scans and documents, so the cap
    // is per field rather than one number for the whole form.
    const DOC_FIELDS = ['reportCard', 'studentFayda', 'parentFayda', 'receipt'];
    const oversized = Object.entries(files).find(([field, f]) =>
      f && f.size > (DOC_FIELDS.includes(field) ? MAX_DOC_MB : MAX_PHOTO_MB) * 1024 * 1024
    );
    if (oversized) {
      setError(`"${oversized[1].name}" is too large. Photos must be under ${MAX_PHOTO_MB} MB and documents under ${MAX_DOC_MB} MB.`);
      return;
    }
    if (form.password && form.password.length < 6) {
      setError('The student password must be at least 6 characters.');
      return;
    }
    if (form.parentPassword && form.parentPassword.length < 6) {
      setError('The guardian password must be at least 6 characters.');
      return;
    }
    // Mirrors the server's rules so the registrar is told what is missing before a
    // round trip. The server still enforces both -- this is convenience, not the
    // gate.
    if (pay.mode === 'required') {
      if (!files.receipt) {
        setError('This school requires payment. Upload a receipt to continue.');
        return;
      }
      if (!String(form.paymentReference || '').trim()) {
        setError('Enter the receipt reference so the payment can be traced.');
        return;
      }
    }

    setLoading(true);
    try {
      const fd = new FormData();
      fd.append('firstName', form.firstName);
      fd.append('lastName', form.lastName);
      fd.append('sex', form.sex);
      fd.append('age', form.age);
      fd.append('phone', form.phone);
      fd.append('email', form.email);
      fd.append('faydaId', form.faydaId);
      fd.append('allergies', form.allergies);
      fd.append('diet', form.diet);
      fd.append('dietNote', form.dietNote);
      fd.append('grade', form.grade);
      fd.append('section', form.section);
      if (showStream) fd.append('stream', form.stream);
      fd.append('academicYear', form.academicYear);
      fd.append('studentId', form.studentId);
      fd.append('password', form.password);
      fd.append('guardianName', form.guardianName);
      fd.append('guardianPhone', form.guardianPhone);
      fd.append('guardianAge', form.guardianAge);
      fd.append('guardianEmail', form.guardianEmail);
      fd.append('guardianOccupation', form.guardianOccupation);
      fd.append('guardianFaydaId', form.guardianFaydaId);
      fd.append('parentPassword', form.parentPassword);
      if (pay.mode !== 'free') {
        if (form.paymentMethod) fd.append('paymentMethod', form.paymentMethod);
        if (form.paymentReference) fd.append('paymentReference', form.paymentReference);
        // Blank falls back to the school's configured fee, which is what the
        // wizard does too.
        if (form.paymentAmount) fd.append('paymentAmount', form.paymentAmount);
      }
      fd.append('medicalInfo', JSON.stringify({
        allergies: form.medicalAllergies,
        medications: form.medicalMedications,
        conditions: form.medicalConditions,
        bloodType: form.bloodType
      }));
      fd.append('previousSchool', JSON.stringify({
        name: form.previousSchoolName,
        address: form.previousSchoolAddress,
        attendedFrom: form.previousSchoolFrom,
        attendedTo: form.previousSchoolTo,
        leavingReason: form.leavingReason
      }));
      for (const [field, file] of Object.entries(files)) {
        if (file) fd.append(field, file);
      }

      const res = await api.post('/admin/students', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      const created = res.data.student;
      const parent = res.data.parent;

      // The registrar has to hand the family its credentials. Show them once,
      // here, rather than making the office look them up afterwards.
      const lines = [`Student ID: ${created.studentId}`];
      if (form.password) {
        lines.push(`Student password: ${form.password}`);
      } else {
        lines.push(`Student password: ${created.mustChangePassword ? 'school default, must be changed at first sign-in' : '—'}`);
      }
      if (parent) {
        lines.push('', `Guardian username: ${parent.username}`);
        if (form.parentPassword) lines.push(`Guardian password: ${form.parentPassword}`);
        else lines.push('Guardian password: generated, must be reset at first sign-in');
      }
      window.alert(`Student enrolled.\n\n${lines.join('\n')}`);
      navigate(`${base}/students`);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to add student.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>Enroll Student</h2>
      </div>

      <div className="text-muted mb-4" style={{ fontSize: 13, maxWidth: 760 }}>
        Everything the online registration form asks for, on one page. A family that
        walked in can be enrolled here without being sent home to fill in a web form.
      </div>

      <form onSubmit={handleSubmit}>
        <div className="glass panel mb-4">
          <div className="panel-title">Student</div>
          <div className="form-grid">
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>First Name *</label>
              <input name="firstName" value={form.firstName} onChange={handleChange} required />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Last Name *</label>
              <input name="lastName" value={form.lastName} onChange={handleChange} required />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Sex</label>
              <select name="sex" value={form.sex} onChange={handleChange}>
                <option value="M">Male</option>
                <option value="F">Female</option>
              </select>
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Age</label>
              <input name="age" type="number" min="5" max="25" value={form.age} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Phone</label>
              <input name="phone" value={form.phone} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Email</label>
              <input name="email" type="email" value={form.email} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Fayda ID</label>
              <input name="faydaId" value={form.faydaId} onChange={handleChange} />
            </div>
            <FileField
              label={`Student Photo (max ${MAX_PHOTO_MB} MB)`}
              name="studentPhoto"
              accept="image/*"
              maxMb={MAX_PHOTO_MB}
              file={files.studentPhoto}
              onPick={pick}
            />
            <FileField
              label={`Fayda ID Scan (max ${MAX_DOC_MB} MB)`}
              name="studentFayda"
              accept="image/*,.pdf"
              maxMb={MAX_DOC_MB}
              file={files.studentFayda}
              onPick={pick}
            />
            <FileField
              label={`Previous Report Card (max ${MAX_DOC_MB} MB)`}
              name="reportCard"
              accept="image/*,.pdf"
              maxMb={MAX_DOC_MB}
              file={files.reportCard}
              onPick={pick}
            />
          </div>
        </div>

        <div className="glass panel mb-4">
          <div className="panel-title">Grade, Section &amp; Stream</div>
          <div className="form-grid">
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Grade *</label>
              <select name="grade" value={form.grade} onChange={handleChange} required>
                <option value="">Select</option>
                {[7, 8, 9, 10, 11, 12].map(g => <option key={g} value={g}>Grade {g}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Section *</label>
              <input name="section" value={form.section} onChange={handleChange} required />
            </div>
            {showStream && (
              <div className="form-field">
                <label className="text-muted" style={{ fontSize: 12 }}>Stream *</label>
                <select name="stream" value={form.stream} onChange={handleChange} required>
                  <option value="">Select</option>
                  <option value="Social Science">Social Science</option>
                  <option value="Natural Science">Natural Science</option>
                </select>
              </div>
            )}
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Academic Year</label>
              <input name="academicYear" placeholder="e.g. 2026" value={form.academicYear} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Student ID (blank = issue one)</label>
              <input name="studentId" placeholder="Auto-generated if left blank" value={form.studentId} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Student Password (optional)</label>
              <input name="password" type="password" minLength={6} autoComplete="new-password"
                placeholder="Blank = school default, changed at first sign-in" value={form.password} onChange={handleChange} />
            </div>
          </div>
        </div>

        <div className="glass panel mb-4">
          <div className="panel-title">Parent / Guardian</div>
          <div className="text-muted mb-3" style={{ fontSize: 13 }}>
            A guardian name creates their family-portal account and links it to this student.
            Leave it blank if the family has no account yet.
          </div>
          <div className="form-grid">
            <div className="form-field half">
              <label className="text-muted" style={{ fontSize: 12 }}>Guardian Full Name</label>
              <input name="guardianName" value={form.guardianName} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Guardian Phone</label>
              <input name="guardianPhone" value={form.guardianPhone} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Guardian Age</label>
              <input name="guardianAge" type="number" min="18" max="100" value={form.guardianAge} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Guardian Email</label>
              <input name="guardianEmail" type="email" value={form.guardianEmail} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Occupation</label>
              <input name="guardianOccupation" value={form.guardianOccupation} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Guardian Fayda ID</label>
              <input name="guardianFaydaId" value={form.guardianFaydaId} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Guardian Password (optional)</label>
              <input name="parentPassword" type="password" minLength={6} autoComplete="new-password"
                placeholder="Blank = generated, reset at first sign-in" value={form.parentPassword} onChange={handleChange} />
            </div>
            <FileField
              label={`Guardian Photo (max ${MAX_PHOTO_MB} MB)`}
              name="parentPhoto"
              accept="image/*"
              maxMb={MAX_PHOTO_MB}
              file={files.parentPhoto}
              onPick={pick}
            />
            <FileField
              label={`Guardian Fayda Scan (max ${MAX_DOC_MB} MB)`}
              name="parentFayda"
              accept="image/*,.pdf"
              maxMb={MAX_DOC_MB}
              file={files.parentFayda}
              onPick={pick}
            />
          </div>
        </div>

        <div className="glass panel mb-4">
          <div className="panel-title">Health &amp; Previous School</div>
          <div className="form-grid">
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Diet</label>
              <select name="diet" value={form.diet} onChange={handleChange}>
                {DIETS.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div className="form-field half">
              <label className="text-muted" style={{ fontSize: 12 }}>Allergies (comma separated)</label>
              <input name="allergies" placeholder="e.g. peanuts, dust" value={form.allergies} onChange={handleChange} />
            </div>
            <div className="form-field half">
              <label className="text-muted" style={{ fontSize: 12 }}>Diet Notes</label>
              <input name="dietNote" value={form.dietNote} onChange={handleChange} />
            </div>
            <div className="form-field half">
              <label className="text-muted" style={{ fontSize: 12 }}>Medical Allergies</label>
              <input name="medicalAllergies" value={form.medicalAllergies} onChange={handleChange} />
            </div>
            <div className="form-field half">
              <label className="text-muted" style={{ fontSize: 12 }}>Medications</label>
              <input name="medicalMedications" value={form.medicalMedications} onChange={handleChange} />
            </div>
            <div className="form-field half">
              <label className="text-muted" style={{ fontSize: 12 }}>Medical Conditions</label>
              <input name="medicalConditions" value={form.medicalConditions} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Blood Type</label>
              <input name="bloodType" value={form.bloodType} onChange={handleChange} />
            </div>
            <div className="form-field half">
              <label className="text-muted" style={{ fontSize: 12 }}>Previous School</label>
              <input name="previousSchoolName" value={form.previousSchoolName} onChange={handleChange} />
            </div>
            <div className="form-field half">
              <label className="text-muted" style={{ fontSize: 12 }}>Previous School Address</label>
              <input name="previousSchoolAddress" value={form.previousSchoolAddress} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Attended From</label>
              <input name="previousSchoolFrom" type="date" value={form.previousSchoolFrom} onChange={handleChange} />
            </div>
            <div className="form-field">
              <label className="text-muted" style={{ fontSize: 12 }}>Attended To</label>
              <input name="previousSchoolTo" type="date" value={form.previousSchoolTo} onChange={handleChange} />
            </div>
            <div className="form-field half">
              <label className="text-muted" style={{ fontSize: 12 }}>Leaving Reason</label>
              <input name="leavingReason" value={form.leavingReason} onChange={handleChange} />
            </div>
          </div>
        </div>

        {/* Hidden entirely when the school charges nothing, so the registrar is not
            asked for payment that does not apply. */}
        {pay.mode !== 'free' && (
          <div className="glass panel mb-4">
            <div className="panel-title">
              Payment
              {pay.mode === 'required'
                ? <span className="tag tag-red" style={{ marginLeft: 10 }}>Required</span>
                : <span className="tag tag-amber" style={{ marginLeft: 10 }}>Optional</span>}
            </div>
            <div className="text-muted" style={{ fontSize: 12, marginBottom: 14 }}>
              {pay.mode === 'required'
                ? `This school requires ${pay.currency || 'ETB'} ${Number(pay.amount || 0).toLocaleString()} before enrolling a student.`
                : `This school charges ${pay.currency || 'ETB'} ${Number(pay.amount || 0).toLocaleString()}. Record the payment only if you collected it.`}
              {pay.accountNumber ? ` Account: ${pay.accountNumber}.` : ''}
            </div>
            <div className="form-grid">
              <div className="form-field">
                <label className="text-muted" style={{ fontSize: 12 }}>Method</label>
                <select name="paymentMethod" value={form.paymentMethod} onChange={handleChange}>
                  <option value="">Select...</option>
                  {PAY_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div className="form-field">
                <label className="text-muted" style={{ fontSize: 12 }}>
                  Receipt Reference{pay.mode === 'required' ? ' *' : ''}
                </label>
                <input
                  name="paymentReference"
                  placeholder="Transaction / receipt no."
                  value={form.paymentReference}
                  onChange={handleChange}
                />
              </div>
              <div className="form-field">
                <label className="text-muted" style={{ fontSize: 12 }}>
                  Amount Collected ({pay.currency || 'ETB'})
                </label>
                <input
                  name="paymentAmount"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder={String(pay.amount || 0)}
                  value={form.paymentAmount}
                  onChange={handleChange}
                />
              </div>
              <FileField
                label={`Payment Receipt (max ${MAX_DOC_MB} MB)`}
                name="receipt"
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                maxMb={MAX_DOC_MB}
                file={files.receipt}
                onPick={pick}
                wide
                hint={pay.mode === 'required' ? 'Required to enrol this student.' : 'Optional.'}
              />
            </div>
          </div>
        )}

        {error && <div className="glass panel mb-4" style={{ borderColor: 'var(--danger)' }}>
          <div className="error-text">{error}</div>
        </div>}

        <div className="form-actions">
          <button className="btn btn-primary" disabled={loading}>{loading ? 'Saving...' : 'Enroll Student'}</button>
          <button type="button" className="btn btn-ghost" onClick={() => navigate(`${base}/students`)}>Cancel</button>
        </div>
      </form>
    </div>
  );
}