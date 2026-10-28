import { useState, useEffect } from 'react';
import api from '../../api';
import { useRoleFlags } from '../../utils/portal';
import '../../components/portal.css';
import '../pages.css';

const STATUS_TABS = ['pending', 'approved', 'rejected', 'incomplete', 'all'];
const STATUS_TAG = { pending: 'tag-amber', approved: 'tag-green', rejected: 'tag-red', incomplete: 'tag-blue' };
const STATUS_LABEL = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', incomplete: 'Incomplete' };

function fmtDate(d) { return d ? new Date(d).toLocaleString() : '—'; }
function money(p) { return p && p.amount ? `${p.amount} ${p.currency || ''}`.trim() : '—'; }

// Human wording for the stored email outcome of an approval.
function emailLabel(slot) {
  if (!slot || !slot.to) return 'no email on file';
  return slot.sent ? `sent to ${slot.to}` : `FAILED — ${slot.error || 'unknown error'}`;
}

function Field({ label, value }) {
  return (
    <div>
      <div className="text-muted" style={{ fontSize: 12, marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 500 }}>{value || '—'}</div>
    </div>
  );
}

export default function RegistrarAdmissions() {
  // Approving, rejecting and verifying payments are admissions decisions. The
  // director may read the queue but not act on it.
  const { canEditAdmissions } = useRoleFlags();
  const [status, setStatus] = useState('pending');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [msg, setMsg] = useState('');
  const [acting, setActing] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [rawText, setRawText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [emailNote, setEmailNote] = useState(null);

  const load = () => {
    setLoading(true);
    setMsg('');
    api.get('/registrar/registrations', { params: { status } })
      .then(res => setRows(res.data.registrations || []))
      .catch(e => setMsg(e.response?.data?.error || 'Failed to load registrations.'))
      .finally(() => setLoading(false));
  };
  useEffect(load, [status]);

  const approve = async (reg) => {
    if (!window.confirm(`Approve registration for ${reg.studentInfo?.fullName}?`)) return;
    setActing(reg._id); setMsg(''); setEmailNote(null);
    try {
      const res = await api.post(`/registrar/registrations/${reg._id}/approve`);
      const updated = res.data.registration;
      const emails = res.data.emails || updated.credentialEmails || {};
      const line = (label, slot) => {
        if (!slot) return `${label}: not attempted`;
        const who = slot.to || 'no email on file';
        return slot.sent ? `${label} (${who}): sent` : `${label} (${who}): FAILED${slot.error ? ` — ${slot.error}` : ''}`;
      };
      window.confirm(
        `Credentials created for ${updated.studentInfo?.fullName}:\n\n`
        + `Student ID: ${res.data.student?.studentId}\n`
        + `Parent Username: ${res.data.parent?.username}\n\n`
        + `Email delivery:\n${line('Student', emails.student)}\n${line('Parent', emails.parent)}`
      );
      const failed = [emails.student, emails.parent].filter(s => s && !s.sent);
      setEmailNote(failed.length
        ? { failed: true, text: `Approved, but the credentials email did not go out to: ${failed.map(s => s.to || 'no email on file').join(', ')}. ${failed[0].error || ''}`.trim() }
        : { failed: false, text: 'Login details were emailed to the student and parent.' });
      setRows(rows.map(r => r._id === reg._id ? updated : r));
      setSelected(updated);
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to approve registration.');
    }
    setActing('');
  };

  const reject = async (reg) => {
    const reason = window.prompt('Rejection reason:', '');
    if (reason === null) return;
    setActing(reg._id); setMsg('');
    try {
      const res = await api.post(`/registrar/registrations/${reg._id}/reject`, { reason });
      setRows(rows.map(r => r._id === reg._id ? res.data.registration : r));
      setSelected(res.data.registration);
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to reject registration.');
    }
    setActing('');
  };

  const uploadReceipt = async (reg) => {
    if (!receipt) { setMsg('Choose a receipt file first.'); return; }
    setUploading(true); setMsg('');
    try {
      const fd = new FormData();
      fd.append('receipt', receipt);
      if (rawText) fd.append('rawText', rawText);
      // Staff-authenticated endpoint: the applicant token lives in the
      // applicant's browser and is deliberately not available to staff.
      const res = await api.post(`/registrar/registrations/${reg._id}/receipt`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      const updated = res.data.registration;
      setRows(rows.map(r => r._id === reg._id ? updated : r));
      setSelected(updated);
      setReceipt(null);
      setRawText('');
      if (res.data.needsText) setMsg('Receipt uploaded. Paste the receipt text and upload again to auto-extract the reference/amount.');
      else setMsg('Receipt uploaded. Verify it below to mark the payment as paid.');
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to upload receipt.');
    }
    setUploading(false);
  };

  const verifyPayment = async (reg) => {
    if (!window.confirm(`Confirm you checked this receipt against the school's account? This marks the payment as paid and allows approval.`)) return;
    setActing(reg._id); setMsg('');
    try {
      const res = await api.post(`/registrar/registrations/${reg._id}/verify-payment`);
      const updated = res.data.registration;
      setRows(rows.map(r => r._id === reg._id ? updated : r));
      setSelected(updated);
      setMsg('Payment verified. The registration can now be approved.');
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to verify payment.');
    }
    setActing('');
  };

  const pay = selected?.payment || {};
  const showDecide = selected && (selected.status === 'pending' || selected.status === 'incomplete');

  return (
    <div className="page fade-in">
      <div className="page-head">
        <div className="portal-kicker">Registrar Workspace</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <h2 className="page-title" style={{ marginBottom: 0 }}>Admissions Queue</h2>
          {!canEditAdmissions && <span className="tag tag-blue">Read Only</span>}
        </div>
      </div>

      {msg && <div className="glass panel mb-4" style={{ borderColor: msg.includes('Failed') ? 'var(--danger)' : 'var(--accent)' }}>
        <div className={msg.includes('Failed') ? 'error-text' : 'success-text'}>{msg}</div>
      </div>}

      {emailNote && (
        <div className="glass panel mb-4" style={{ borderColor: emailNote.failed ? 'var(--amber)' : 'var(--accent)' }}>
          <div style={{ color: emailNote.failed ? 'var(--amber)' : 'var(--accent)', fontSize: 14 }}>{emailNote.text}</div>
        </div>
      )}

      <div className="glass panel mb-4">
        <div className="filters">
          {STATUS_TABS.map(s => (
            <button key={s} className={`btn btn-sm ${status === s ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setStatus(s)} style={{ textTransform: 'capitalize' }}>{s}</button>
          ))}
        </div>
        {loading ? <div className="spinner" /> : rows.length === 0 ? (
          <div className="empty">No registrations found.</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Student</th><th>Parent</th><th>Grade / Section / Stream</th><th>Submitted</th><th>Status</th><th>Payment</th><th>Generated</th></tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r._id} onClick={() => setSelected(r)} style={{ cursor: 'pointer' }}>
                    <td style={{ fontWeight: 600 }}>{r.studentInfo?.fullName || '—'}</td>
                    <td>{r.parentInfo?.fullName || '—'}</td>
                    <td>{r.grade ?? '—'} / {r.section || '—'} / {r.stream || '—'}</td>
                    <td>{fmtDate(r.createdAt)}</td>
                    <td><span className={`tag ${STATUS_TAG[r.status] || 'tag-blue'}`}>{STATUS_LABEL[r.status] || r.status}</span></td>
                    <td>
                      <div>{pay.method || r.payment?.method || '—'}</div>
                      <div className="text-muted" style={{ fontSize: 12 }}>{money(r.payment)} {r.payment?.reference ? `· ${r.payment.reference}` : ''}</div>
                      {r.payment?.required && !r.payment?.verified && (
                        <span className="tag tag-amber" style={{ marginTop: 4, display: 'inline-block' }}>
                          {r.payment?.duplicate ? 'Duplicate receipt' : 'Payment unverified'}
                        </span>
                      )}
                      {r.payment?.verified && <span className="tag tag-green" style={{ marginTop: 4, display: 'inline-block' }}>Payment verified</span>}
                    </td>
                    <td>
                      {r.status === 'approved' && r.generated ? (
                        <div style={{ fontSize: 12 }}>{r.generated.studentId}<br /><span className="text-muted">{r.generated.parentUsername}</span></div>
                      ) : r.status === 'rejected' && r.rejectionReason ? (
                        <span className="text-muted" style={{ fontSize: 12 }} title={r.rejectionReason}>Rejected</span>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <div className="glass panel mb-4">
          <div className="flex items-center justify-between mb-3">
            <div className="panel-title" style={{ marginBottom: 0 }}>Registration Detail — {selected.studentInfo?.fullName}</div>
            {showDecide && canEditAdmissions && (
              <div className="flex gap-2">
                <button className="btn btn-primary btn-sm" onClick={() => approve(selected)} disabled={acting === selected._id}>
                  {acting === selected._id ? 'Working...' : 'Approve'}
                </button>
                {selected.status !== 'approved' && (
                  <button className="btn btn-danger btn-sm" onClick={() => reject(selected)} disabled={acting === selected._id}>Reject</button>
                )}
              </div>
            )}
          </div>

          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, marginBottom: 16 }}>
            <Field label="Student Full Name" value={selected.studentInfo?.fullName} />
            <Field label="Student Email" value={selected.studentInfo?.email} />
            <Field label="Student Age" value={selected.studentInfo?.age} />
            <Field label="Student Phone" value={selected.studentInfo?.phone} />
            <Field label="Student Fayda ID" value={selected.studentInfo?.faydaId} />
            {selected.studentInfo?.faydaIdPath && (
              <div className="text-muted" style={{ fontSize: 12 }}>Fayda file: <a href={selected.studentInfo.faydaIdPath} target="_blank" rel="noreferrer">View</a></div>
            )}
            <Field label="Parent Full Name" value={selected.parentInfo?.fullName} />
            <Field label="Parent Email" value={selected.parentInfo?.email} />
            <Field label="Parent Phone" value={selected.parentInfo?.phone} />
            <Field label="Parent Occupation" value={selected.parentInfo?.occupation} />
            <Field label="Parent Age" value={selected.parentInfo?.age} />
            <Field label="Parent Fayda ID" value={selected.parentInfo?.faydaId} />
            {selected.parentInfo?.faydaIdPath && (
              <div className="text-muted" style={{ fontSize: 12 }}>Fayda file: <a href={selected.parentInfo.faydaIdPath} target="_blank" rel="noreferrer">View</a></div>
            )}
            <Field label="Grade" value={selected.grade} />
            <Field label="Section" value={selected.section} />
            <Field label="Stream" value={selected.stream} />
            <Field label="Academic Year" value={selected.academicYear} />
            <Field label="Submitted" value={fmtDate(selected.createdAt)} />
          </div>

          <div className="panel-title" style={{ fontSize: 14 }}>Payment</div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 16, marginBottom: 12 }}>
            <Field label="Verified" value={pay.verified ? `Yes — ${pay.verifiedBy || 'staff'}${pay.verifiedAt ? ` on ${fmtDate(pay.verifiedAt)}` : ''}` : 'Not verified'} />
            <Field label="Paid" value={pay.paid ? 'Yes' : 'No'} />
            <Field label="Method" value={pay.method} />
            <Field label="Amount" value={money(pay)} />
            <Field label="Reference" value={pay.reference} />
            <Field label="Receipt" value={pay.receiptPath ? <a href={pay.receiptPath} target="_blank" rel="noreferrer">View</a> : '—'} />
            <Field label="Duplicate" value={pay.duplicateOf ? `Yes (${pay.duplicateOf})` : 'No'} />
          </div>

          {pay.required && !pay.verified && canEditAdmissions && (
            <div className="glass panel mb-3" style={{ borderColor: 'var(--amber)' }}>
              <div className="panel-title" style={{ fontSize: 14 }}>Payment Verification</div>
              <div className="text-muted" style={{ fontSize: 13, marginBottom: 10 }}>
                {pay.duplicate
                  ? 'This receipt is already attached to another applicant and cannot be verified. Ask for a different receipt.'
                  : pay.receiptPath
                    ? 'Check the receipt against the school account, then verify it. Approval stays locked until you do.'
                    : 'This school requires payment. Upload the applicant receipt, then verify it.'}
              </div>
              <button
                className="btn btn-success btn-sm"
                onClick={() => verifyPayment(selected)}
                disabled={acting === selected._id || !pay.receiptPath || !!pay.duplicate}
              >
                {acting === selected._id ? 'Working...' : 'Verify Payment'}
              </button>
            </div>
          )}

          {selected.status === 'rejected' && (
            <div className="glass panel mb-3" style={{ borderColor: 'var(--danger)' }}>
              <div className="panel-title" style={{ fontSize: 14, color: 'var(--danger)' }}>Rejection Reason</div>
              <div style={{ fontSize: 14 }}>{selected.rejectionReason || '—'}</div>
            </div>
          )}

          {selected.status === 'approved' && selected.generated && (
            <div className="glass panel mb-3" style={{ borderColor: 'var(--accent)' }}>
              <div className="panel-title" style={{ fontSize: 14 }}>Generated Accounts</div>
              <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16 }}>
                <Field label="Student ID" value={selected.generated.studentId} />
                <Field label="Student Username" value={selected.generated.studentUsername} />
                <Field label="Parent Username" value={selected.generated.parentUsername} />
              </div>
              {selected.credentialEmails && (
                <div className="text-muted" style={{ fontSize: 12, marginTop: 10 }}>
                  Credentials email · Student: {emailLabel(selected.credentialEmails.student)} · Parent: {emailLabel(selected.credentialEmails.parent)}
                </div>
              )}
            </div>
          )}

          {selected.status === 'pending' && !pay.verified && canEditAdmissions && (
            <div className="glass panel mb-3" style={{ borderColor: 'var(--card-border)' }}>
              <div className="panel-title" style={{ fontSize: 14 }}>Upload Receipt</div>
              <div className="flex gap-3" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <div style={{ minWidth: 220, flex: 1 }}>
                  <label className="lb">Receipt File</label>
                  <input type="file" accept=".jpg,.jpeg,.png,.pdf" onChange={e => setReceipt(e.target.files[0] || null)} />
                </div>
                <div style={{ minWidth: 260, flex: 1 }}>
                  <label className="lb">Receipt Text (for auto-extraction, optional)</label>
                  <textarea rows={3} value={rawText} onChange={e => setRawText(e.target.value)} placeholder="Paste receipt text to extract amount / reference" />
                </div>
                <button className="btn btn-amber btn-sm" onClick={() => uploadReceipt(selected)} disabled={uploading}>{uploading ? 'Uploading...' : 'Upload Receipt'}</button>
              </div>
            </div>
          )}

          {selected.studentInfo?.photoPath && <a href={selected.studentInfo.photoPath} target="_blank" rel="noreferrer">Student photo</a>}
          {selected.parentInfo?.photoPath && <span> · <a href={selected.parentInfo.photoPath} target="_blank" rel="noreferrer">Parent photo</a></span>}
        </div>
      )}

      <div className="glass panel">
        <div className="panel-title">Payment Verification</div>
        <div className="text-muted" style={{ fontSize: 13 }}>
          Registration payment rules (mode, amount, bank details) live in{' '}
          <a href="/registrar/payment-settings" style={{ textDecoration: 'underline' }}>Payment Settings</a>.
        </div>
      </div>
    </div>
  );
}