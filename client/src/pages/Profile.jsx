import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';
import { useAuth } from '../context/AuthContext';
import NotificationPreferences from '../components/NotificationPreferences';
import MyRatings from './admin/MyRatings';
import './pages.css';

const ROLE_LABELS = {
  admin: 'Director',
  academics: 'Academic Office',
  registrar: 'Registrar',
  homeroom_teacher: 'Homeroom Teacher',
  subject_teacher: 'Subject Teacher',
  cafeteria_manager: 'Cafeteria Manager',
  superadmin: 'Platform Owner',
  student: 'Student',
  parent: 'Family Member'
};

// One Profile page shared by every portal that does not already have its own
// (the student portal keeps its fuller page). The role is shown, never
// editable: staff cannot promote or demote themselves from here — role
// changes are the director's staff-management action.
export default function Profile() {
  const { setSession } = useAuth();
  const [profile, setProfile] = useState(null);
  const [fullName, setFullName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [contacts, setContacts] = useState([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    api.get('/profile')
      .then(res => {
        const p = res.data.profile;
        setProfile(p);
        setFullName(p.fullName || '');
        setFirstName(p.firstName || '');
        setLastName(p.lastName || '');
        setEmail(p.email || '');
        setPhone(p.phone || '');
        setAddress(p.address || '');
        setDateOfBirth(p.dateOfBirth ? String(p.dateOfBirth).slice(0, 10) : '');
        setContacts(Array.isArray(p.emergencyContacts) ? p.emergencyContacts.map(c => ({ ...c })) : []);
      })
      .catch(e => setErr(e.response?.data?.error || 'Could not load your profile.'));
  }, []);

  const applySession = (p) => {
    setSession(s => {
      if (!s) return s;
      const next = { ...s };
      if (p.portal === 'student') {
        next.first_name = p.firstName;
        next.last_name = p.lastName;
      } else if (p.fullName != null) {
        next.full_name = p.fullName;
      }
      next.profile_image = p.profileImage || '';
      return next;
    });
  };

  const saveName = async (e) => {
    e.preventDefault();
    setErr(''); setMsg('');
    setBusy(true);
    try {
      const payload = profile.portal === 'student'
        ? { firstName: firstName.trim(), lastName: lastName.trim() }
        : {
            fullName: fullName.trim(),
            email: email.trim(),
            phone: phone.trim(),
            address: address.trim(),
            dateOfBirth: dateOfBirth || null,
            emergencyContacts: contacts
          };
      const res = await api.put('/profile', payload);
      setProfile(res.data.profile);
      applySession(res.data.profile);
      setMsg('Details updated. The school leadership has been notified of the change.');
    } catch (e) {
      setErr(e.response?.data?.error || 'Could not save your details.');
    }
    setBusy(false);
  };

  const uploadPhoto = async (image) => {
    setErr(''); setMsg('');
    setBusy(true);
    try {
      const res = await api.put('/profile/photo', { image });
      setProfile(res.data.profile);
      applySession(res.data.profile);
      setMsg('Photo updated. The school leadership has been notified of the change.');
    } catch (e) {
      setErr(e.response?.data?.error || 'Could not upload the photo.');
    }
    setBusy(false);
  };

  const pickPhoto = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setErr('Image must be under 5MB.');
    const reader = new FileReader();
    reader.onload = () => uploadPhoto(reader.result);
    reader.readAsDataURL(file);
  };

  const removePhoto = () => uploadPhoto('');

  if (!profile) {
    return (
      <div className="page fade-in">
        <h2 className="page-title">Profile</h2>
        {err ? <div className="error-text">{err}</div> : <p className="text-muted">Loading…</p>}
      </div>
    );
  }

  const isStudent = profile.portal === 'student';
  const isStaff = profile.portal === 'admin';
  const displayName = isStudent
    ? `${profile.firstName} ${profile.lastName}`
    : (profile.fullName || '');
  const initials = displayName.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
  const pwLink = profile.portal === 'parent'
    ? { to: '/parent/change-password', label: 'Change password' }
    : profile.portal === 'superadmin'
      ? { to: '/superadmin/change-password', label: 'Change password' }
      : null;

  return (
    <div className="page fade-in">
      <h2 className="page-title">Profile</h2>
      {err && <div className="error-text">{err}</div>}
      {msg && <div className="success-text">{msg}</div>}

      {/* The same header every portal's profile uses: a cover band, the account
          photo overlapping its lower edge, identity beside it and the photo
          actions to the right. Kept in step with the student profile so one
          account type never gets a plainer screen than another. */}
      <div className="glass profile-card">
        <div className="profile-cover" />
        <div className="profile-header">
          <div className="profile-avatar">
            {profile.profileImage
              ? <img src={profile.profileImage} alt="Profile" />
              : <span>{initials}</span>}
          </div>
          <div className="profile-actions">
            <button type="button" className="btn btn-outline btn-sm" onClick={() => fileRef.current && fileRef.current.click()} disabled={busy}>
              {profile.profileImage ? 'Replace Photo' : 'Add Photo'}
            </button>
            {profile.profileImage && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={removePhoto} disabled={busy}>Remove</button>
            )}
          </div>
          <input
            ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp"
            style={{ display: 'none' }} onChange={pickPhoto}
          />
        </div>
        <div className="profile-content">
          <h2 className="profile-name">{displayName || 'Account'}</h2>
          <div className="profile-handle">@{profile.username || 'account'}</div>
          <div className="profile-meta">
            <span className="profile-meta-pill"><strong>Role</strong> {ROLE_LABELS[profile.role] || profile.role}</span>
            {isStaff && profile.email && <span className="profile-meta-pill"><strong>Email</strong> {profile.email}</span>}
            {isStaff && profile.phone && <span className="profile-meta-pill"><strong>Phone</strong> {profile.phone}</span>}
          </div>
        </div>
      </div>

      <div className="profile-stats glass">
        <div className="profile-stat">
          <strong>{ROLE_LABELS[profile.role] || profile.role}</strong>
          <span>Role</span>
        </div>
        <div className="profile-stat">
          <strong>{profile.username || '—'}</strong>
          <span>Username</span>
        </div>
        <div className="profile-stat">
          <strong>{contacts.length}</strong>
          <span>Emergency contacts</span>
        </div>
        <div className="profile-stat">
          <strong>{profile.profileImage ? 'Set' : 'None'}</strong>
          <span>Photo</span>
        </div>
      </div>

      <div className="glass card mt-4" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <div className="panel-title" style={{ marginBottom: 2 }}>Account details</div>
          <div className="text-muted" style={{ fontSize: 13 }}>JPG, PNG or WebP up to 5MB for photos.</div>
        </div>
        <form onSubmit={saveName} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {isStudent ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label className="lb">First name</label>
                <input value={firstName} onChange={e => setFirstName(e.target.value)} maxLength={50} required />
              </div>
              <div>
                <label className="lb">Last name</label>
                <input value={lastName} onChange={e => setLastName(e.target.value)} maxLength={50} required />
              </div>
            </div>
          ) : (
            <div>
              <label className="lb">Full name</label>
              <input value={fullName} onChange={e => setFullName(e.target.value)} maxLength={80} required />
            </div>
          )}
          <div>
            <label className="lb">Role</label>
            <input value={ROLE_LABELS[profile.role] || profile.role} disabled />
            {isStaff && (
              <div className="text-muted" style={{ fontSize: 12, marginTop: 4 }}>
                Your role is set by the school and can't be changed here.
              </div>
            )}
          </div>
          <div>
            <label className="lb">Username</label>
            <input value={profile.username || ''} disabled />
          </div>
          {isStaff && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label className="lb">Email</label>
                  <input type="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={120} />
                </div>
                <div>
                  <label className="lb">Phone</label>
                  <input value={phone} onChange={e => setPhone(e.target.value)} maxLength={30} />
                </div>
              </div>
              <div>
                <label className="lb">Date of birth</label>
                <input type="date" value={dateOfBirth} onChange={e => setDateOfBirth(e.target.value)} max={new Date().toISOString().slice(0, 10)} />
              </div>
              <div>
                <label className="lb">Address</label>
                <input value={address} onChange={e => setAddress(e.target.value)} maxLength={200} />
              </div>
              <div>
                <span className="lb" style={{ display: 'inline-block', marginBottom: 6 }}>Emergency contacts</span>
                {contacts.length === 0 && (
                  <p className="text-muted" style={{ fontSize: 13, margin: '0 0 8px' }}>No emergency contacts recorded.</p>
                )}
                {contacts.map((c, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 8, marginBottom: 8 }}>
                    <input placeholder="Name" value={c.name || ''}
                      onChange={e => setContacts(list => list.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                    <input placeholder="Relation" value={c.relation || ''}
                      onChange={e => setContacts(list => list.map((x, j) => j === i ? { ...x, relation: e.target.value } : x))} />
                    <input placeholder="Phone" value={c.phone || ''}
                      onChange={e => setContacts(list => list.map((x, j) => j === i ? { ...x, phone: e.target.value } : x))} />
                    <button type="button" className="btn btn-ghost btn-sm"
                      onClick={() => setContacts(list => list.filter((_, j) => j !== i))}>Remove</button>
                  </div>
                ))}
                <button type="button" className="btn btn-outline btn-sm mt-2"
                  onClick={() => setContacts(list => [...list, { name: '', relation: '', phone: '', isPrimary: list.length === 0 }])}>
                  Add contact
                </button>
              </div>
            </>
          )}
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        </form>

        {pwLink && (
          <div>
            <Link to={pwLink.to}>{pwLink.label}</Link>
          </div>
        )}
      </div>

      {profile.portal !== 'superadmin' && <NotificationPreferences />}

      {/* Ratings used to be a separate nav entry; they live on Profile now
          (item 4a) so a teacher sees their private averages where they expect. */}
      {isStaff && (
        <div className="mt-4">
          <h3 className="panel-title" style={{ margin: '18px 0 10px' }}>My Ratings</h3>
          <MyRatings embedded />
        </div>
      )}
    </div>
  );
}
