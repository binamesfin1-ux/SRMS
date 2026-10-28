import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import NotificationPreferences from '../../components/NotificationPreferences';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import '../pages.css';

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

// Human label for the printout's status line.
function idCardStatus(card) {
  if (!card) return { label: 'No school card on file yet', tone: 'muted' };
  if (card.status === 'active') {
    return {
      tone: 'ok',
      label: `Active · expires ${card.expiresAt ? new Date(card.expiresAt).toLocaleDateString() : '—'}`
    };
  }
  if (card.status === 'expired') {
    return {
      tone: 'bad',
      label: `Expired ${card.expiresAt ? new Date(card.expiresAt).toLocaleDateString() : ''}`
    };
  }
  return { tone: 'bad', label: String(card.status || 'inactive').toUpperCase() };
}

// One student ID card as a standalone printable page — school name, photo,
// name, class, the student's ID number and the QR code itself.
function idCardSheetHtml(d) {
  const esc = escHtml;
  const s = d.student || {};
  const cardState = idCardStatus(d.card);
  const photo = s.photo
    ? `<img src="${esc(s.photo)}" alt="" />`
    : `<div class="ph">${esc((s.firstName || '?')[0])}${esc((s.lastName || '')[0])}</div>`;
  const sub = [
    s.grade != null ? `Grade ${esc(s.grade)}` : '',
    s.section ? esc(s.section) : '',
    s.stream ? esc(s.stream) : ''
  ].filter(Boolean).join(' · ');
  const statusLine = d.card
    ? `Card status: ${esc(cardState.label)}`
    : 'No school-issued card on file — this printout still carries the QR and works at the meal station.';

  return `<!doctype html><html><head><meta charset="utf-8" /><title>ID Card</title>
<style>
  @page { size: auto; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; margin: 0; color: #111827; }
  .wrap { display: flex; flex-direction: column; align-items: center; gap: 6mm; padding: 8mm 0; }
  .card { width: 85mm; height: 54mm; border-radius: 4mm; overflow: hidden; background: #fff;
          border: 0.4mm solid #e5e7eb; display: flex; flex-direction: column; }
  .band { height: 4mm; background: linear-gradient(90deg, #2563eb, #6366f1); }
  .top { display: flex; gap: 3mm; padding: 3mm 4mm 0; flex: 1; min-width: 0; }
  .ph-wrap, .ph, .ph-wrap img { width: 18mm; height: 24mm; border-radius: 2mm; object-fit: cover; background: #e5e7eb; }
  .ph { display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 6mm; color: #6b7280; }
  .meta { min-width: 0; }
  .school { font-size: 2.2mm; text-transform: uppercase; letter-spacing: .4mm; color: #6b7280; }
  .name { font-size: 4.4mm; font-weight: 700; margin-top: .8mm; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub { font-size: 3mm; color: #374151; }
  .sid { font-size: 2.8mm; color: #6b7280; margin-top: .6mm; font-family: ui-monospace, Menlo, monospace; }
  .foot { display: flex; align-items: center; gap: 3mm; padding: 0 4mm 3mm; }
  .qrslot { width: 17mm; height: 17mm; border: 0.3mm dashed #cbd5e1; border-radius: 1.5mm; display: flex; align-items: center; justify-content: center; }
  .qrslot svg { width: 15mm; height: 15mm; display: block; }
  .code { font-family: ui-monospace, Menlo, monospace; font-size: 3.4mm; letter-spacing: .4mm; }
  .note { font-size: 2.8mm; color: #6b7280; text-align: center; max-width: 85mm; }
</style></head><body><div class="wrap">
  <div class="card">
    <div class="band"></div>
    <div class="top">
      ${photo}
      <div class="meta">
        <div class="school">${esc(d.schoolName || 'School ID Card')}</div>
        <div class="name">${esc(s.name || `${s.firstName || ''} ${s.lastName || ''}`)}</div>
        <div class="sub">${sub}</div>
        <div class="sid">ID · ${esc(s.studentId)}</div>
      </div>
    </div>
    <div class="foot">
      <div class="qrslot">${d.qr || ''}</div>
      <div class="code">${esc(s.studentId)}</div>
    </div>
  </div>
  <div class="note">${esc(statusLine)}</div>
</div></body></html>`;
}

// Open the sheet in an off-screen frame and hand it to the print dialog,
// without navigating away from the app.
function printIdCard(d) {
  const frame = document.createElement('iframe');
  frame.style.position = 'fixed';
  frame.style.right = '0';
  frame.style.bottom = '0';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  document.body.appendChild(frame);

  const doc = frame.contentDocument;
  doc.open();
  doc.write(idCardSheetHtml(d));
  doc.close();

  setTimeout(() => {
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => document.body.removeChild(frame), 1000);
  }, 300);
}

export default function Profile() {
  const { setSession } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ 
    first_name: '', 
    last_name: '', 
    student_id: '',
    bio: '',
    emergencyContacts: [],
    medicalInfo: { allergies: '', medications: '', conditions: '', bloodType: '' },
    previousSchool: { name: '', address: '', attendedFrom: '', attendedTo: '', leavingReason: '' }
  });
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [privacy, setPrivacy] = useState(false);
  const [privacySaving, setPrivacySaving] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [activeTab, setActiveTab] = useState('profile');
  const [historyData, setHistoryData] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [idCard, setIdCard] = useState(null);   // { schoolName, student, card, qr }
  const [idError, setIdError] = useState('');
  const [idLoading, setIdLoading] = useState(false);

  const loadIdCard = () => {
    setIdLoading(true);
    setIdError('');
    api.get('/cards/me')
      .then((res) => setIdCard(res.data))
      .catch((err) => setIdError(err.response?.data?.error || 'Could not load your ID card.'))
      .finally(() => setIdLoading(false));
  };

  const load = () => {
    setLoading(true);
    api.get('/student/profile')
      .then((res) => {
        setData(res.data);
        const s = res.data?.student || {};
        setEditForm({ 
          first_name: s.first_name || '', 
          last_name: s.last_name || '', 
          student_id: s.student_id || '',
          bio: s.bio || '',
          emergencyContacts: s.emergencyContacts || [],
          medicalInfo: s.medicalInfo || { allergies: '', medications: '', conditions: '', bloodType: '' },
          previousSchool: s.previousSchool || { name: '', address: '', attendedFrom: '', attendedTo: '', leavingReason: '' }
        });
        setPrivacy(!!s.isPrivate);
        if (s.academicHistory) setHistoryData(s.academicHistory);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    api.get('/cards/me')
      .then((res) => setIdCard(res.data))
      .catch((err) => setIdError(err.response?.data?.error || 'Could not load your ID card.'));
  }, []);

  useEffect(() => {
    if (activeTab === 'history' && !historyData.length) {
      setHistoryLoading(true);
      api.get('/student/academic-history')
        .then((res) => setHistoryData(res.data.academicHistory || []))
        .catch(() => setHistoryData([]))
        .finally(() => setHistoryLoading(false));
    }
  }, [activeTab, historyData.length]);

  const handlePhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError('');
    if (file.size > 5 * 1024 * 1024) { setPhotoError('Image is too large (max 5 MB).'); e.target.value = ''; return; }
    const reader = new FileReader();
    reader.onload = async () => {
      setPhotoUploading(true);
      try {
        await api.put('/student/profile/photo', { image: reader.result });
        // Keep the shell's "Me" avatar in step with the photo we just saved,
        // so it updates without a re-login.
        setSession((s) => (s ? { ...s, profile_image: reader.result } : s));
        load();
      } catch (err) {
        setPhotoError(err.response?.data?.error || 'Failed to upload photo.');
      } finally {
        setPhotoUploading(false);
        e.target.value = '';
      }
    };
    reader.readAsDataURL(file);
  };

  const saveProfile = async () => {
    setEditError('');
    setEditSaving(true);
    try {
      await api.put('/student/profile', editForm);
      setEditOpen(false);
      load();
    } catch (err) {
      setEditError(err.response?.data?.error || 'Failed to update profile.');
    } finally {
      setEditSaving(false);
    }
  };

  const togglePrivacy = async () => {
    setPrivacySaving(true);
    try {
      await api.put('/student/profile/privacy', { isPrivate: !privacy });
      setPrivacy((p) => !p);
    } catch {} finally {
      setPrivacySaving(false);
    }
  };

  if (loading) return <div className="page"><div className="spinner" /></div>;
  if (!data) return <div className="page"><div className="empty">Failed to load profile.</div></div>;

  const student = data.student || {};
  const warnings = data.warnings || [];
  const initials = `${(student.first_name || '')[0] || ''}${(student.last_name || '')[0] || ''}`.toUpperCase();
  const score = student.behaviorScore ?? null;
  const risk = (student.riskLevel || 'safe').toLowerCase();

  const riskColor = { safe: '#10b981', watch: '#f59e0b', high: '#f97316', critical: '#ef4444' }[risk] || '#10b981';
  const riskLabel = { safe: 'Safe', watch: 'Watch', high: 'High Risk', critical: 'Critical' }[risk] || 'Safe';

  const circumference = 2 * Math.PI * 50;
  const offset = score != null ? circumference - (score / 100) * circumference : circumference;

  const warnColor = (level) => {
    const l = (level || '').toLowerCase();
    if (l === 'critical') return 'var(--danger)';
    if (l === 'high') return '#f97316';
    if (l === 'medium' || l === 'warning') return 'var(--amber)';
    return 'var(--primary)';
  };

  return (
    <div className="page fade-in">
      <h2 className="page-title">My Profile</h2>

      <div className="flex gap-2 mb-4" style={{ flexWrap: 'wrap' }}>
        {[
          { key: 'profile', label: 'Profile' },
          { key: 'emergency', label: 'Emergency Contacts' },
          { key: 'medical', label: 'Medical Info' },
          { key: 'history', label: 'Academic History' }
        ].map((t) => (
          <button
            key={t.key}
            className={`btn btn-sm ${activeTab === t.key ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setActiveTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'profile' && (<>
      <div className="glass profile-card">
        <div className="profile-cover" />
        <div className="profile-header">
          <div className="profile-avatar">
            {student.profile_image
              ? <img src={student.profile_image} alt="Profile" />
              : <span>{initials || '?'}</span>}
          </div>
          <div className="profile-actions">
            <label className="btn btn-outline btn-sm">
              {photoUploading ? 'Uploading…' : 'Edit Photo'}
              <input
                type="file"
                accept="image/jpeg,image/jpg,image/png,image/webp"
                style={{ display: 'none' }}
                onChange={handlePhoto}
                disabled={photoUploading}
              />
            </label>
            <button className="btn btn-primary btn-sm" onClick={() => setEditOpen(true)}>Edit Profile</button>
          </div>
        </div>
        <div className="profile-content">
          <h2 className="profile-name">{student.first_name} {student.last_name}</h2>
          <div className="profile-handle">@{(student.student_id || '').toString().replace(/\s+/g, '') || 'student'}</div>
          {student.bio && <p className="profile-bio">{student.bio}</p>}
          <div className="profile-meta">
            {student.grade != null && <span className="profile-meta-pill"><strong>Grade</strong> {student.grade}{student.section ? ` - ${student.section}` : ''}</span>}
            {student.stream && <span className="profile-meta-pill"><strong>Stream</strong> {student.stream}</span>}
            <span className={`profile-meta-pill ${student.suspended ? 'pill-danger' : 'pill-success'}`}>
              <strong>Status</strong> {student.suspended ? 'Suspended' : 'Active'}
            </span>
          </div>
        </div>
        {photoError && <div className="error-text" style={{ padding: '0 24px 16px' }}>{photoError}</div>}
      </div>

      <div className="profile-stats glass">
        <div className="profile-stat">
          <strong>{score != null ? score : '--'}</strong>
          <span>Behavior</span>
        </div>
        <div className="profile-stat">
          <strong>{warnings.length}</strong>
          <span>Warnings</span>
        </div>
        <div className="profile-stat">
          <strong>{student.status || 'Active'}</strong>
          <span>Account</span>
        </div>
        <div className="profile-stat">
          <strong>{riskLabel}</strong>
          <span>Risk</span>
        </div>
      </div>

      <div className="glass card mt-4">
        <div>
          <div className="flex justify-between items-center">
            <div style={{ fontWeight: 700, fontSize: 15 }}>My ID Card</div>
            {idCard && (
              <button className="btn btn-primary btn-sm" onClick={() => printIdCard(idCard)}>
                Print ID Card
              </button>
            )}
          </div>
          <div className="text-muted" style={{ fontSize: 13, marginTop: 2 }}>
            Scans at the meal station. Print it or save it as a PDF — the printout includes your
            QR code and details.
          </div>
        </div>

        {idLoading ? (
          <div className="spinner" style={{ padding: 20 }} />
        ) : idCard ? (
          <div className="flex gap-4 mt-3" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
            {/* Mini preview of the printed card. */}
            <div style={{
              width: 272, borderRadius: 16, overflow: 'hidden',
              background: '#fff', color: '#111827',
              border: '1px solid rgba(255,255,255,.18)',
              boxShadow: '0 6px 20px rgba(0,0,0,.25)'
            }}>
              <div style={{ height: 8, background: 'linear-gradient(90deg,#2563eb,#6366f1)' }} />
              <div style={{ display: 'flex', gap: 12, padding: 14 }}>
                {idCard.student.photo ? (
                  <img src={idCard.student.photo} alt="" style={{ width: 72, height: 88, borderRadius: 10, objectFit: 'cover', background: '#e5e7eb' }} />
                ) : (
                  <div style={{ width: 72, height: 88, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#e5e7eb', color: '#6b7280', fontWeight: 800, fontSize: 26 }}>
                    {(idCard.student.firstName || '?')[0]}{(idCard.student.lastName || '')[0]}
                  </div>
                )}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase', color: '#6b7280', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {idCard.schoolName || 'School ID Card'}
                  </div>
                  <div style={{ fontSize: 17, fontWeight: 800, lineHeight: 1.2, marginTop: 2 }}>
                    {idCard.student.name}
                  </div>
                  <div style={{ fontSize: 12, color: '#374151', marginTop: 3 }}>
                    Grade {idCard.student.grade}
                    {idCard.student.section ? ` · ${idCard.student.section}` : ''}
                    {idCard.student.stream ? ` · ${idCard.student.stream}` : ''}
                  </div>
                  <div style={{ fontSize: 11, color: '#6b7280', fontFamily: 'ui-monospace, Menlo, monospace', marginTop: 5 }}>
                    {idCard.student.studentId}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0 14px 14px' }}>
                <div style={{
                  width: 76, height: 76, borderRadius: 10,
                  border: '1px dashed #cbd5e1', display: 'flex', alignItems: 'center', justifyContent: 'center'
                }} dangerouslySetInnerHTML={{ __html: sanitizeHtml(idCard.qr) }} />
                <div style={{ fontSize: 11, fontFamily: 'ui-monospace, Menlo, monospace', letterSpacing: 1, color: '#374151', wordBreak: 'break-all' }}>
                  {idCard.student.studentId}
                </div>
              </div>
            </div>

            <div className="flex" style={{ flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}>
              {(() => {
                const st = idCardStatus(idCard.card);
                return (
                  <span className={`tag ${st.tone === 'ok' ? 'tag-green' : st.tone === 'bad' ? 'tag-red' : ''}`}>
                    {st.label}
                  </span>
                );
              })()}
              <span className="text-muted" style={{ fontSize: 12, maxWidth: 260 }}>
                {idCard.card
                  ? 'This is the card the school has on file for you.'
                  : 'The school has not issued a card yet, but the QR still works at the meal station.'}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex justify-between items-center mt-3" style={{ gap: 10 }}>
            <span className="text-muted" style={{ fontSize: 13 }}>{idError || 'Could not load your ID card.'}</span>
            <button className="btn btn-outline btn-sm" onClick={loadIdCard}>Retry</button>
          </div>
        )}
      </div>

      <div className="grid respons-grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 20 }}>
        <div className="glass card">
          <div className="flex justify-between items-center">
            <div className="panel-title" style={{ marginBottom: 0 }}>Behavior</div>
            <Link to="/student/behavior" className="btn btn-ghost btn-sm">View Behavior</Link>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', paddingTop: 8 }}>
            <svg width="150" height="150" viewBox="0 0 140 140">
              <circle cx="70" cy="70" r="50" fill="none" stroke="rgba(255,255,255,.08)" strokeWidth="10" />
              <circle
                cx="70" cy="70" r="50" fill="none"
                stroke={riskColor}
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={offset}
                transform="rotate(-90 70 70)"
                style={{ transition: 'stroke-dashoffset 1s ease' }}
              />
              <text x="70" y="66" textAnchor="middle" fill="var(--text-main)" fontSize="28" fontWeight="800" fontFamily="Outfit">
                {score != null ? score : '--'}
              </text>
              <text x="70" y="84" textAnchor="middle" fill="var(--text-muted)" fontSize="11">/ 100</text>
            </svg>
            <div style={{ marginTop: 10, fontSize: 14, fontWeight: 700, color: riskColor }}>{riskLabel}</div>
          </div>
        </div>

        <div className="glass card">
          <div className="panel-title">Recent Warnings</div>
          {warnings.length === 0 ? (
            <div className="text-muted" style={{ fontSize: 13, textAlign: 'center', padding: 20 }}>No warnings — keep it up!</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {warnings.slice(0, 5).map((w, i) => (
                <div key={i} style={{
                  padding: '8px 12px', borderRadius: 8, fontSize: 13,
                  background: 'rgba(255,255,255,.03)', borderLeft: `3px solid ${warnColor(w.level)}`
                }}>
                  <div className="flex justify-between items-center">
                    <span style={{ fontWeight: 600 }}>{w.title || w.reason || 'Warning'}</span>
                    {w.level && (
                      <span style={{ fontSize: 11, fontWeight: 700, color: warnColor(w.level) }}>
                        {(w.level || '').toUpperCase()}
                      </span>
                    )}
                  </div>
                  {w.message && <div className="text-muted" style={{ marginTop: 4 }}>{w.message}</div>}
                  {w.date && <div className="text-muted" style={{ fontSize: 11, marginTop: 2 }}>{new Date(w.date).toLocaleDateString()}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="glass card mt-4">
        <div className="flex justify-between items-center">
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Security</div>
            <div className="text-muted" style={{ fontSize: 13, marginTop: 2 }}>
              Keep your account secure by updating your password. Admins never see it.
            </div>
          </div>
          <Link to="/student/change-password" className="btn btn-outline btn-sm">
            Change Password
          </Link>
        </div>
      </div>

      <div className="glass card mt-4">
        <div className="flex justify-between items-center">
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Privacy Settings</div>
            <div className="text-muted" style={{ fontSize: 13, marginTop: 2 }}>
              {privacy ? 'Your profile is private. Other students cannot see your details.' : 'Your profile is public. Other students can see your name and ID.'}
            </div>
          </div>
          <button
            className={`btn btn-sm ${privacy ? 'btn-danger' : 'btn-success'}`}
            onClick={togglePrivacy}
            disabled={privacySaving}
          >
            {privacySaving ? 'Saving...' : privacy ? 'Make Public' : 'Make Private'}
          </button>
        </div>
      </div>

      <NotificationPreferences />
      </>)}

      {activeTab === 'emergency' && (
        <div className="glass card">
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 12 }}>Emergency Contacts</div>
          {(data?.student?.emergencyContacts || []).length === 0 ? (
            <div className="text-muted" style={{ fontSize: 13, textAlign: 'center', padding: 20 }}>No emergency contacts on file.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(data?.student?.emergencyContacts || []).map((c, i) => (
                <div key={i} style={{ padding: '10px 14px', borderRadius: 8, background: 'rgba(255,255,255,.03)', borderLeft: '3px solid var(--primary)' }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</div>
                  <div className="text-muted" style={{ fontSize: 13 }}>{c.relation} · {c.phone}{c.email ? ` · ${c.email}` : ''}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'medical' && (
        <div className="glass card">
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 12 }}>Medical Information</div>
          {(() => {
            const m = data?.student?.medicalInfo || {};
            const items = [
              { label: 'Blood Type', value: m.bloodType },
              { label: 'Allergies', value: m.allergies },
              { label: 'Medications', value: m.medications },
              { label: 'Conditions', value: m.conditions }
            ].filter(x => x.value);
            if (items.length === 0) return <div className="text-muted" style={{ fontSize: 13, textAlign: 'center', padding: 20 }}>No medical information on file.</div>;
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {items.map((item, i) => (
                  <div key={i} style={{ padding: '10px 14px', borderRadius: 8, background: 'rgba(255,255,255,.03)' }}>
                    <span className="text-muted" style={{ fontSize: 12 }}>{item.label}: </span>
                    <span style={{ fontSize: 14 }}>{item.value}</span>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      {activeTab === 'history' && (
        <div className="glass card">
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 12 }}>Academic History</div>
          {historyLoading ? (
            <div className="spinner" />
          ) : historyData.length === 0 ? (
            <div className="text-muted" style={{ fontSize: 13, textAlign: 'center', padding: 20 }}>No academic history recorded.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {historyData.map((h, i) => (
                <div key={i} style={{ padding: '10px 14px', borderRadius: 8, background: 'rgba(255,255,255,.03)', borderLeft: `3px solid ${h.type === 'promotion' ? 'var(--success)' : h.type === 'transfer' ? 'var(--primary)' : h.type === 'withdrawal' ? 'var(--danger)' : 'var(--text-muted)'}` }}>
                  <div className="flex justify-between items-center">
                    <span style={{ fontWeight: 600, fontSize: 14, textTransform: 'capitalize' }}>{h.type}</span>
                    <span className="text-muted" style={{ fontSize: 11 }}>{h.date ? new Date(h.date).toLocaleDateString() : ''}</span>
                  </div>
                  {(h.fromGrade != null || h.toGrade != null) && <div className="text-muted" style={{ fontSize: 13 }}>{h.fromGrade != null ? `Grade ${h.fromGrade}${h.fromSection ? `-${h.fromSection}` : ''}` : ''}{h.toGrade != null ? (h.fromGrade != null ? ' → ' : '') + `Grade ${h.toGrade}` : ''}</div>}
                  {h.reason && <div className="text-muted" style={{ fontSize: 13 }}>{h.reason}</div>}
                  {h.notes && <div className="text-muted" style={{ fontSize: 12, fontStyle: 'italic' }}>{h.notes}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {editOpen && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(0,0,0,.6)', backdropFilter: 'blur(4px)', padding: '20px'
        }}>
          <div className="glass card" style={{ width: 'min(900px, 95vw)', maxHeight: '90vh', overflowY: 'auto', padding: 28 }}>
            <div className="flex justify-between items-center mb-4">
              <h3 style={{ fontSize: 18, fontWeight: 700 }}>Edit Profile</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setEditOpen(false)} style={{ fontSize: 20, lineHeight: 1 }}>×</button>
            </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div>
          <label style={{ fontSize: 13, fontWeight: 600, marginBottom: 4, display: 'block' }}>First Name</label>
          <input value={editForm.first_name} onChange={(e) => setEditForm((f) => ({ ...f, first_name: e.target.value }))} />
        </div>
        <div>
          <label style={{ fontSize: 13, fontWeight: 600, marginBottom: 4, display: 'block' }}>Last Name</label>
          <input value={editForm.last_name} onChange={(e) => setEditForm((f) => ({ ...f, last_name: e.target.value }))} />
        </div>
        <div>
          <label style={{ fontSize: 13, fontWeight: 600, marginBottom: 4, display: 'block' }}>Student ID</label>
          <input value={editForm.student_id} onChange={(e) => setEditForm((f) => ({ ...f, student_id: e.target.value }))} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ fontSize: 13, fontWeight: 600, marginBottom: 4, display: 'block' }}>Bio (max 300)</label>
          <textarea rows="3" maxLength={300} value={editForm.bio || ''} onChange={(e) => setEditForm((f) => ({ ...f, bio: e.target.value }))} />
        </div>
      </div>

            <div style={{ marginTop: 16 }}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>Emergency Contacts</div>
              {(editForm.emergencyContacts || []).map((c, idx) => (
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr auto', gap: 8, marginBottom: 8 }}>
                  <input placeholder="Name" value={c.name || ''} onChange={(e) => {
                    const contacts = [...(editForm.emergencyContacts || [])];
                    contacts[idx] = { ...contacts[idx], name: e.target.value };
                    setEditForm(f => ({ ...f, emergencyContacts: contacts }));
                  }} />
                  <input placeholder="Relation" value={c.relation || ''} onChange={(e) => {
                    const contacts = [...(editForm.emergencyContacts || [])];
                    contacts[idx] = { ...contacts[idx], relation: e.target.value };
                    setEditForm(f => ({ ...f, emergencyContacts: contacts }));
                  }} />
                  <input placeholder="Phone" value={c.phone || ''} onChange={(e) => {
                    const contacts = [...(editForm.emergencyContacts || [])];
                    contacts[idx] = { ...contacts[idx], phone: e.target.value };
                    setEditForm(f => ({ ...f, emergencyContacts: contacts }));
                  }} />
                  <input placeholder="Email" value={c.email || ''} onChange={(e) => {
                    const contacts = [...(editForm.emergencyContacts || [])];
                    contacts[idx] = { ...contacts[idx], email: e.target.value };
                    setEditForm(f => ({ ...f, emergencyContacts: contacts }));
                  }} />
                  <button className="btn btn-ghost btn-sm" onClick={() => {
                    const contacts = [...(editForm.emergencyContacts || [])];
                    contacts.splice(idx, 1);
                    setEditForm(f => ({ ...f, emergencyContacts: contacts }));
                  }}>Remove</button>
                </div>
              ))}
              <button className="btn btn-outline btn-sm" onClick={() => {
                setEditForm(f => ({ ...f, emergencyContacts: [...(f.emergencyContacts || []), { name: '', relation: '', phone: '', email: '' }] }));
              }}>Add Contact</button>
            </div>

            <div style={{ marginTop: 16 }}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>Medical Information</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input placeholder="Blood Type" value={editForm.medicalInfo?.bloodType || ''} onChange={(e) => setEditForm(f => ({ ...f, medicalInfo: { ...f.medicalInfo, bloodType: e.target.value } }))} />
                <input placeholder="Allergies" value={editForm.medicalInfo?.allergies || ''} onChange={(e) => setEditForm(f => ({ ...f, medicalInfo: { ...f.medicalInfo, allergies: e.target.value } }))} />
                <input placeholder="Medications" value={editForm.medicalInfo?.medications || ''} onChange={(e) => setEditForm(f => ({ ...f, medicalInfo: { ...f.medicalInfo, medications: e.target.value } }))} />
                <input placeholder="Conditions" value={editForm.medicalInfo?.conditions || ''} onChange={(e) => setEditForm(f => ({ ...f, medicalInfo: { ...f.medicalInfo, conditions: e.target.value } }))} />
              </div>
            </div>

            {editError && <div className="error-text" style={{ marginTop: 12 }}>{editError}</div>}
            <div className="flex gap-2 mt-4">
              <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={saveProfile} disabled={editSaving}>
                {editSaving ? 'Saving...' : 'Save Changes'}
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setEditOpen(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
