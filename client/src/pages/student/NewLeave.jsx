import { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

const STATUS_META = {
  pending_approval: { color: '#f59e0b', label: 'Awaiting teacher approval' },
  pending_parent: { color: 'var(--text-muted)', label: 'Awaiting parent' },
  approved: { color: '#22c55e', label: 'Approved' },
  rejected: { color: '#ef4444', label: 'Rejected' },
  cancelled: { color: '#f59e0b', label: 'Cancelled' }
};

export default function NewLeave() {
  const [type, setType] = useState('reason');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [reason, setReason] = useState('');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);
  const [requests, setRequests] = useState([]);
  const [loadRequests, setLoadRequests] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    api.get('/absence/my')
      .then(res => setRequests(res.data.requests || []))
      .catch(() => setRequests([]))
      .finally(() => setLoadRequests(false));
  }, []);

  const refresh = () => {
    api.get('/absence/my')
      .then(res => setRequests(res.data.requests || []))
      .catch(() => {});
  };

  const handleFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { setError('Image must be under 5 MB.'); e.target.value = ''; return; }
    setFile(f);
    const reader = new FileReader();
    reader.onload = () => setPreview(reader.result);
    reader.readAsDataURL(f);
  };

  const removeFile = () => {
    setFile(null);
    setPreview('');
  };

  const submit = async () => {
    setError(null);
    setMsg(null);
    if (!fromDate || !toDate) {
      setError('Please choose a start and end date.');
      return;
    }
    if (toDate < fromDate) {
      setError('End date cannot be before the start date.');
      return;
    }
    if (!reason.trim()) {
      setError('Please provide a reason.');
      return;
    }
    if (type === 'sick_card' && !file) {
      setError('Please upload a photo of your sick card.');
      return;
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('type', type);
      fd.append('fromDate', fromDate);
      fd.append('toDate', toDate);
      fd.append('reason', reason);
      if (file) fd.append('sickCard', file);
      await api.post('/absence', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setMsg('Request submitted. Your homeroom teacher will review it.');
      setReason('');
      setFromDate('');
      setToDate('');
      setFile(null);
      setPreview('');
      setType('reason');
      await refresh();
    } catch (e) {
      setError(e.response?.data?.error || 'Could not submit your request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const statusBadge = (s) => {
    const meta = STATUS_META[s] || { color: null, label: s };
    return <span style={{ color: meta.color }}>{meta.label}</span>;
  };

  const typeLabel = (t) => {
    if (t === 'sick_card') return 'Sick Card';
    if (t === 'reason') return 'Reason';
    if (t === 'leave') return 'Leave';
    return 'Absence';
  };

  return (
    <div className="page fade-in">
      <h2 className="page-title">Request Leave / Absence</h2>

      <div className="glass panel" style={{ maxWidth: 560, marginBottom: 24 }}>
        <p className="text-muted" style={{ marginBottom: 16, fontSize: 13 }}>
          Submit a leave or absence request. Your homeroom teacher will review it directly.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label className="lb">Type</label>
            <select value={type} onChange={(e) => { setType(e.target.value); if (e.target.value === 'reason') { setFile(null); setPreview(''); } }}>
              <option value="reason">Reason (write your own)</option>
              <option value="sick_card">Sick Card (upload hospital card)</option>
            </select>
          </div>

          {type === 'sick_card' && (
            <div>
              <label className="lb">Upload Sick Card Photo</label>
              {!preview ? (
                <label style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  padding: 24, borderRadius: 8, border: '2px dashed rgba(255,255,255,.15)', cursor: 'pointer',
                  background: 'rgba(255,255,255,.03)', fontSize: 13, color: 'var(--text-muted)'
                }}>
                  <span style={{ fontSize: 28, marginBottom: 8 }}>📷</span>
                  Click to upload a photo of your sick card
                  <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleFile} />
                </label>
              ) : (
                <div style={{ position: 'relative', display: 'inline-block' }}>
                  <img src={preview} alt="Sick card preview" style={{ maxWidth: '100%', maxHeight: 200, borderRadius: 8, border: '1px solid rgba(255,255,255,.1)' }} />
                  <button className="btn btn-danger btn-sm" onClick={removeFile} style={{ position: 'absolute', top: 8, right: 8, padding: '2px 8px', fontSize: 11 }}>Remove</button>
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label className="lb">From</label>
              <input type="date" value={fromDate} min={today} onChange={(e) => setFromDate(e.target.value)} />
            </div>
            <div>
              <label className="lb">To</label>
              <input type="date" value={toDate} min={fromDate || today} onChange={(e) => setToDate(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="lb">Reason</label>
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={type === 'sick_card' ? 'Briefly describe your condition...' : 'Explain why you need this leave/absence'} />
          </div>

          {msg && <div style={{ color: '#22c55e', fontSize: 13 }}>{msg}</div>}
          {error && <div className="error-text">{error}</div>}

          <div>
            <button className="btn btn-primary" onClick={submit} disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Request'}
            </button>
          </div>
        </div>
      </div>

      <div className="glass panel">
        <div className="panel-title">My Requests</div>
        {loadRequests ? (
          <div className="spinner" />
        ) : requests.length === 0 ? (
          <div className="empty">No leave/absence requests yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Type</th><th>Dates</th><th>Reason</th><th>File</th><th>Status</th><th>Notes</th></tr>
              </thead>
              <tbody>
                {requests.map(r => (
                  <tr key={r._id}>
                    <td>{typeLabel(r.type)}</td>
                    <td>{new Date(r.fromDate).toLocaleDateString()} &rarr; {new Date(r.toDate).toLocaleDateString()}</td>
                    <td style={{ maxWidth: 200 }}>{r.reason}</td>
                    <td>
                      {r.filePath ? (
                        <a href={r.filePath} target="_blank" rel="noreferrer" style={{ color: 'var(--primary)', fontSize: 12 }}>View image</a>
                      ) : '—'}
                    </td>
                    <td>{statusBadge(r.status)}</td>
                    <td style={{ maxWidth: 200 }} className="text-muted">
                      {(r.staffRemarks || r.parentRemarks) ? (r.staffRemarks || r.parentRemarks) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
