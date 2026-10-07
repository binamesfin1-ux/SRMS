import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import '../pages.css';

export default function Profile() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ 
    first_name: '', 
    last_name: '', 
    student_id: '',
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
      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr 1fr', gap: 20 }}>
        <div className="glass card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 28 }}>
          {student.profile_image ? (
            <img
              src={student.profile_image}
              alt="Profile"
              style={{ width: 84, height: 84, borderRadius: '50%', objectFit: 'cover', marginBottom: 28 }}
            />
          ) : (
            <div style={{
              width: 84, height: 84, borderRadius: '50%',
              background: 'linear-gradient(135deg, var(--primary), var(--secondary))',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 28, fontWeight: 800, marginBottom: 28
            }}>
              {initials || '?'}
            </div>
          )}
          <label style={{
            marginTop: -20, marginBottom: 16, display: 'inline-block',
            background: 'var(--primary)', color: '#fff', fontSize: 12, fontWeight: 700,
            padding: '4px 12px', borderRadius: 8, cursor: 'pointer'
          }}>
            {photoUploading ? 'Uploading...' : 'Change Photo'}
            <input
              type="file"
              accept="image/jpeg,image/jpg,image/png,image/webp"
              style={{ display: 'none' }}
              onChange={handlePhoto}
              disabled={photoUploading}
            />
          </label>
          {photoError && <div className="error-text" style={{ marginBottom: 10 }}>{photoError}</div>}
          <div style={{ fontWeight: 700, fontSize: 18, textAlign: 'center' }}>
            {student.first_name} {student.last_name}
          </div>
          <div className="text-muted" style={{ fontSize: 13, marginTop: 4 }}>
            ID: {student.student_id}
          </div>
          <button className="btn btn-primary btn-sm mt-3" style={{ width: '100%' }} onClick={() => setEditOpen(true)}>
            Edit Profile
          </button>
        </div>

        <div className="glass card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 28 }}>
          <svg width="140" height="140" viewBox="0 0 140 140">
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
            <text x="70" y="66" textAnchor="middle" fill="var(--text-main)" fontSize="26" fontWeight="800" fontFamily="Outfit">
              {score != null ? score : '--'}
            </text>
            <text x="70" y="84" textAnchor="middle" fill="var(--text-muted)" fontSize="11">/ 100</text>
          </svg>
          <div style={{ marginTop: 8, fontSize: 14, fontWeight: 700, color: riskColor }}>{riskLabel}</div>
          <div className="mt-3" style={{ fontSize: 13, textAlign: 'center' }}>
            <span className="text-muted">Account: </span>
            {student.suspended ? (
              <span className="tag tag-red">Suspended</span>
            ) : (
              <span className="tag tag-green">Active</span>
            )}
          </div>
        </div>

        <div className="glass card" style={{ padding: 28 }}>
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
