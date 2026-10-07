import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import api from '../../api';
import Icon from '../../components/Icon';
import SuperAdminLayout from '../../components/superadmin/SuperAdminLayout';
import '../pages.css';

const SUB_LABEL = {
  active: ['Subscribed', 'tag-green'],
  approaching_due: ['Due soon', 'tag-amber'],
  overdue: ['Overdue', 'tag-red'],
  suspended: ['Suspended', 'tag-red'],
  inactive: ['No plan', 'tag-amber']
};

function fmt(n) { return n == null ? '—' : Number(n).toLocaleString(); }
function fmtDate(d) { return d ? new Date(d).toLocaleDateString() : '—'; }

export default function SuperAdminDashboard() {
  const { session } = useAuth();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState(null);

  const [modal, setModal] = useState(null); // 'school' | 'director' | null
  const [confirmDelete, setConfirmDelete] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/superadmin/stats');
      setData(res.data);
    } catch (err) {
      setError(
        err.response?.status === 401
          ? 'Your session has expired. Sign out and sign in again.'
          : err.response?.data?.error || 'Could not load platform data. Check that the server is running.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const stats = data?.stats;
  // Memoised so the identity is stable: a fresh `|| []` literal on every render
  // would invalidate every downstream useMemo.
  const requests = useMemo(() => data?.requests || [], [data]);
  const schools = useMemo(() => data?.schools || [], [data]);
  const pending = useMemo(() => requests.filter((r) => r.status === 'pending'), [requests]);

  const visibleSchools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return schools.filter((s) => {
      if (filter === 'premium' && !s.isPremium) return false;
      if (filter === 'free' && s.isPremium) return false;
      if (filter === 'suspended' && !s.suspended) return false;
      if (!q) return true;
      return s.name.toLowerCase().includes(q);
    });
  }, [schools, query, filter]);

  const flash = (tone, text) => {
    setNotice({ tone, text });
    setTimeout(() => setNotice(null), 4000);
  };

  // Export exactly what the owner is looking at. Generating this on the client
  // means the file can never disagree with the active filters, and no new
  // endpoint (with its own pagination and auth surface) is needed.
  const exportCsv = () => {
    const escape = (v) => {
      const s = v === null || v === undefined ? '' : String(v);
      // Prefix formula-leading characters: a school named "=cmd()" would
      // otherwise execute when the file is opened in a spreadsheet.
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = ['School', 'Plan', 'Status', 'Students', 'Staff', 'Premium', 'Joined'];
    const lines = [header.map(escape).join(',')];
    for (const s of visibleSchools) {
      lines.push([
        s.name,
        SUB_LABEL[s.subscriptionStatus]?.[0] || s.subscriptionStatus || 'No plan',
        s.suspended ? 'Suspended' : 'Active',
        s.students ?? 0,
        s.staff ?? 0,
        s.isPremium ? 'Yes' : 'No',
        s.createdAt ? new Date(s.createdAt).toISOString().slice(0, 10) : ''
      ].map(escape).join(','));
    }
    // BOM so Excel detects UTF-8 and renders non-ASCII school names correctly.
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `schools-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    flash('success', `Exported ${visibleSchools.length} school${visibleSchools.length === 1 ? '' : 's'}.`);
  };

  const review = async (id, action) => {
    setBusyId(id);
    try {
      await api.post(`/superadmin/school-requests/${id}/${action}`);
      flash('info', `Request ${action === 'approve' ? 'approved — school and director created' : 'dismissed'}.`);
      await load();
    } catch (err) {
      flash('error', err.response?.data?.error || 'Could not update that request.');
    } finally {
      setBusyId(null);
    }
  };

  // The server refuses to delete a school that still holds records (409). Keep the
// dialog open and let the owner make an informed choice between suspending,
// cancelling, or permanently purging the school's data.
const deleteSchool = async (force = false) => {
    const target = force ? blocker : confirmDelete;
    const id = target?._id || target?.schoolId;
    if (!id) return;
    try {
      const res = await api.delete(`/superadmin/school/${id}`, force ? { data: { confirm: true } } : {});
      setConfirmDelete(null);
      setBlocker(null);
      flash('info', force
        ? 'School and all of its records permanently deleted.'
        : 'School deleted.');
      await load();
      if (res?.data?.dependents) {
        flash('info', 'Removed records: ' + Object.entries(res.data.dependents)
          .filter(([, n]) => n)
          .map(([k, n]) => `${n} ${k}`)
          .join(', ') + '.');
      }
    } catch (err) {
      if (err.response?.status === 409) {
        const d = err.response.data;
        const row = confirmDelete;
        setConfirmDelete(null);
        setBlocker({ name: row?.name, schoolId: row?._id, _id: row?._id, dependents: d.dependents || {}, hint: d.hint });
        return;
      }
      setConfirmDelete(null);
      flash('error', err.response?.data?.error || 'Could not delete that school.');
    }
  };

const [blocker, setBlocker] = useState(null);

const suspendInstead = async () => {
    const id = blocker?.schoolId;
    if (!id) return;
    try {
      await api.post(`/superadmin/schools/${id}/suspend`, { reason: 'Decommissioned from the platform' });
      flash('success', 'School suspended. Its records are untouched and can be reactivated.');
      setBlocker(null);
      await load();
    } catch (err) {
      flash('error', err.response?.data?.error || 'Could not suspend that school.');
    }
  };

  return (
    <SuperAdminLayout>
      <div className="sa-head">
        <div>
          <h1>Overview</h1>
          <p>Every school on the platform, its billing state, and the access requests waiting on you.</p>
        </div>
        <div className="flex gap-2">
          <button className="btn btn-outline btn-sm" onClick={() => setModal('director')} disabled={schools.length === 0}>
            <Icon name="award" size={14} /> New director
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => setModal('school')}>
            <Icon name="plus" size={14} /> Add school
          </button>
        </div>
      </div>

      {notice && (
        <div className={`sa-alert ${notice.tone === 'error' ? 'error' : 'info'}`} role="status">
          <Icon name={notice.tone === 'error' ? 'alert' : 'checkCircle'} size={16} />
          <span>{notice.text}</span>
        </div>
      )}

      {error && (
        <div className="sa-alert error" role="alert">
          <Icon name="alert" size={16} />
          <div>
            <div>{error}</div>
            <button className="btn btn-outline btn-sm" style={{ marginTop: 8 }} onClick={load}>Try again</button>
          </div>
        </div>
      )}

      {loading && !stats ? (
        <div className="spinner" />
      ) : stats && (
        <>
          <section className="sa-stats">
            <Stat icon="building" label="Schools" value={fmt(stats.schools)} hint={`${stats.newSchools30d} joined in 30 days`} />
            <Stat icon="crown" label="Premium" value={fmt(stats.premium)} hint={`${stats.free} on the free plan`} accent="amber" />
            <Stat icon="grad" label="Students" value={fmt(stats.students)} hint={`${fmt(stats.staff)} staff accounts`} accent="green" />
            <Stat icon="inbox" label="Pending requests" value={fmt(stats.pendingRequests)} hint={stats.pendingRequests ? 'Waiting for review' : 'All caught up'} accent={stats.pendingRequests ? 'amber' : ''} />
            <Stat icon="wallet" label="Subscribed" value={fmt(stats.subscribing)} hint={`${stats.suspended} suspended`} />
          </section>

          <Trend trend={data.trend} />

          <section className="glass panel mb-4">
            <div className="panel-title">
              Access requests
              {pending.length > 0 && <span className="tag tag-amber" style={{ marginLeft: 8 }}>{pending.length} pending</span>}
            </div>
            {requests.length === 0 ? (
              <div className="sa-empty">
                <Icon name="inbox" size={26} />
                No schools have requested access yet.
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>School</th><th>Contact</th><th>Requested admin</th><th>Region</th><th>Status</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {requests.slice(0, 8).map((r) => (
                      <tr key={r._id}>
                        <td style={{ fontWeight: 600 }}>{r.schoolName}</td>
                        <td className="text-muted" style={{ fontSize: 13 }}>
                          {r.contactName || '—'}
                          {r.contactEmail ? <><br />{r.contactEmail}</> : null}
                        </td>
                        <td className="text-muted" style={{ fontSize: 13 }}>
                          {r.adminFullName}
                          {r.adminUsername ? <><br />@{r.adminUsername}</> : null}
                        </td>
                        <td className="text-muted">{r.region || '—'}</td>
                        <td>
                          <span className={`tag ${r.status === 'approved' ? 'tag-green' : r.status === 'rejected' ? 'tag-red' : 'tag-amber'}`}>
                            {r.status}
                          </span>
                        </td>
                        <td>
                          {r.status === 'pending' ? (
                            <div className="flex gap-2">
                              <button className="btn btn-success btn-sm" disabled={busyId === r._id} onClick={() => review(r._id, 'approve')}>
                                Accept
                              </button>
                              <button className="btn btn-outline btn-sm" disabled={busyId === r._id} onClick={() => review(r._id, 'reject')}>
                                Dismiss
                              </button>
                            </div>
                          ) : (
                            <span className="text-muted" style={{ fontSize: 12 }}>{fmtDate(r.reviewedAt || r.createdAt)}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {pending.length > 0 && (
              <p className="text-muted" style={{ fontSize: 12, marginTop: 12 }}>
                Accepting a request creates the school together with a director account using the password the school supplied.
              </p>
            )}
          </section>

          <section className="glass panel">
            <div className="panel-title">Schools ({visibleSchools.length} of {schools.length})</div>
            <div className="sa-toolbar">
              <input
                placeholder="Search schools…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search schools"
              />
              <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter schools">
                <option value="all">All plans</option>
                <option value="premium">Premium</option>
                <option value="free">Free</option>
                <option value="suspended">Suspended</option>
              </select>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={exportCsv}
                disabled={visibleSchools.length === 0}
              >
                <Icon name="export" /> Export CSV ({visibleSchools.length})
              </button>
              <span className="text-muted" style={{ fontSize: 12 }}>
                Signed in as {session?.username}
              </span>
            </div>

            {schools.length === 0 ? (
              <div className="sa-empty">
                <Icon name="building" size={26} />
                <span>No schools yet. Add the first one to get started.</span>
                <button className="btn btn-primary btn-sm" onClick={() => setModal('school')}>Add school</button>
              </div>
            ) : visibleSchools.length === 0 ? (
              <div className="sa-empty">No schools match that search.</div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Name</th><th>Plan</th><th>Billing</th><th>Students</th><th>Joined</th><th />
                    </tr>
                  </thead>
                  <tbody>
                    {visibleSchools.map((s) => {
                      const [label, tag] = SUB_LABEL[s.subscriptionStatus] || SUB_LABEL.inactive;
                      return (
                        <tr key={s._id}>
                          <td style={{ fontWeight: 600 }}>
                            {s.name}
                            {s.suspended && <span className="tag tag-red" style={{ marginLeft: 8 }}>suspended</span>}
                          </td>
                          <td><span className={`tag ${s.isPremium ? 'tag-amber' : 'tag-blue'}`}>{s.isPremium ? 'Premium' : 'Free'}</span></td>
                          <td><span className={`tag ${tag}`}>{label}</span></td>
                          <td>{fmt(s.students)}</td>
                          <td className="text-muted">{fmtDate(s.createdAt)}</td>
                          <td style={{ textAlign: 'right' }}>
                            <button className="btn btn-outline btn-sm" onClick={() => setConfirmDelete(s)}>
                              <Icon name="trash" size={13} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {modal === 'school' && (
        <CreateSchoolModal
          onClose={() => setModal(null)}
          onDone={async (name) => { setModal(null); flash('info', `${name} created.`); await load(); }}
          onError={(msg) => flash('error', msg)}
        />
      )}
      {modal === 'director' && (
        <CreateDirectorModal
          schools={schools}
          onClose={() => setModal(null)}
          onDone={async (name) => { setModal(null); flash('info', `${name} can now sign in.`); await load(); }}
          onError={(msg) => flash('error', msg)}
        />
      )}
      {confirmDelete && (
        <div className="sa-modal-backdrop" onClick={() => setConfirmDelete(null)}>
          <div className="sa-modal" onClick={(e) => e.stopPropagation()}>
            <div className="panel-title">Delete {confirmDelete.name}?</div>
            <p className="text-muted" style={{ fontSize: 13.5 }}>
              {confirmDelete.students > 0 || confirmDelete.staff > 0 ? (
                <>
                  This school still holds {confirmDelete.students} student
                  {confirmDelete.students === 1 ? '' : 's'} and {confirmDelete.staff} staff member
                  {confirmDelete.staff === 1 ? '' : 's'}. Deleting will permanently destroy their
                  records, so suspending is usually the safer option.
                </>
              ) : (
                <>This school has no students or staff yet, so it can be removed safely.</>
              )}
            </p>
            <div className="flex gap-2" style={{ marginTop: 18, justifyContent: 'flex-end' }}>
              <button className="btn btn-outline btn-sm" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button className="btn btn-danger btn-sm" onClick={() => deleteSchool(false)}>Delete school</button>
            </div>
          </div>
        </div>
      )}

      {blocker && (
        <div className="sa-modal-backdrop" onClick={() => setBlocker(null)}>
          <div className="sa-modal" onClick={(e) => e.stopPropagation()}>
            <div className="panel-title">{blocker.name} still has records</div>
            <p className="text-muted" style={{ fontSize: 13.5 }}>
              {Object.entries(blocker.dependents).filter(([, n]) => n).map(([k, n]) => (
                <span key={k} style={{ marginRight: 14 }}><strong>{n}</strong> {k}</span>
              ))}
            </p>
            <p className="text-muted" style={{ fontSize: 13 }}>
              Suspending keeps every record and can be undone. Purging deletes students,
              staff, billing history and marks permanently.
            </p>
            <div className="flex gap-2" style={{ marginTop: 18, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button className="btn btn-outline btn-sm" onClick={() => setBlocker(null)}>Keep it</button>
              <button className="btn btn-primary btn-sm" onClick={suspendInstead}>Suspend instead</button>
              <button className="btn btn-danger btn-sm" onClick={() => deleteSchool(true)}>Purge everything</button>
            </div>
          </div>
        </div>
      )}
    </SuperAdminLayout>
  );
}

function Stat({ icon, label, value, hint, accent = '' }) {
  return (
    <div className="glass sa-stat">
      <span className={`sa-stat-accent ${accent}`} />
      <div className="sa-stat-label"><Icon name={icon} size={13} />{label}</div>
      <div className="sa-stat-value">{value}</div>
      <div className="sa-stat-hint">{hint}</div>
    </div>
  );
}

function Trend({ trend }) {
  if (!trend || !trend.length) return null;
  const max = Math.max(1, ...trend.map((t) => t.total));
  return (
    <section className="glass panel mb-4">
      <div className="panel-title">New schools over the last 6 months</div>
      <div className="sa-trend">
        {trend.map((t) => (
          <div className="sa-trend-col" key={t.label} title={`${t.total} new in ${t.label}`}>
            <span style={{ fontSize: 11.5, fontWeight: 700 }}>{t.total}</span>
            <div className="sa-trend-bar" style={{ height: `${Math.round((t.total / max) * 62)}px` }} />
            <span className="sa-trend-label">{t.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function ModalShell({ title, children, onClose }) {
  return (
    <div className="sa-modal-backdrop" onClick={onClose}>
      <div className="sa-modal" onClick={(e) => e.stopPropagation()}>
        <div className="panel-title">{title}</div>
        {children}
      </div>
    </div>
  );
}

function CreateSchoolModal({ onClose, onDone, onError }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await api.post('/superadmin/school', { name: name.trim() });
      await onDone(name.trim());
    } catch (err) {
      onError(err.response?.data?.error || 'Could not create that school.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Add a school" onClose={onClose}>
      <form className="sa-form-row" onSubmit={submit}>
        <div>
          <label className="lb" htmlFor="sa-new-school">School name</label>
          <input id="sa-new-school" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bluebell Academy" required autoFocus />
        </div>
        <div className="flex gap-2" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Creating…' : 'Create school'}</button>
        </div>
      </form>
    </ModalShell>
  );
}

function CreateDirectorModal({ schools, onClose, onDone, onError }) {
  const [form, setForm] = useState({ schoolId: '', fullName: '', username: '', password: '' });
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (form.password.length < 8) { onError('Director password must be at least 8 characters.'); return; }
    setBusy(true);
    try {
      await api.post('/superadmin/director', {
        schoolId: form.schoolId,
        username: form.username.trim(),
        fullName: form.fullName.trim(),
        password: form.password
      });
      await onDone(form.fullName.trim());
    } catch (err) {
      onError(err.response?.data?.error || 'Could not create that director.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Create a director account" onClose={onClose}>
      <form className="sa-form-row" onSubmit={submit}>
        <div>
          <label className="lb" htmlFor="sa-dir-school">School</label>
          <select id="sa-dir-school" value={form.schoolId} onChange={(e) => setForm({ ...form, schoolId: e.target.value })} required autoFocus>
            <option value="">Select a school</option>
            {schools.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <label className="lb" htmlFor="sa-dir-name">Full name</label>
          <input id="sa-dir-name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
        </div>
        <div>
          <label className="lb" htmlFor="sa-dir-user">Username</label>
          <input id="sa-dir-user" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required autoComplete="off" />
        </div>
        <div>
          <label className="lb" htmlFor="sa-dir-pass">Temporary password</label>
          <input id="sa-dir-pass" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required autoComplete="new-password" />
          <div className="text-muted" style={{ fontSize: 12, marginTop: 6 }}>At least 8 characters. They will be asked to change it on first sign-in.</div>
        </div>
        <div className="flex gap-2" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Creating…' : 'Create director'}</button>
        </div>
      </form>
    </ModalShell>
  );
}