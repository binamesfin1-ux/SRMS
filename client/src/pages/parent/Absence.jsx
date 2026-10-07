import { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

export default function ParentAbsence() {
  const [data, setData] = useState(null);

  useEffect(() => {
    api.get('/absence/family').then(res => setData(res.data)).catch(() => setData({ requests: [] }));
  }, []);

  const decide = async (id, decision) => {
    try {
      await api.post(`/absence/${id}/parent-decision`, { decision });
      const res = await api.get('/absence/family');
      setData(res.data);
    } catch  { /* surface */ }
  };

  const statusBadge = (s) => {
    const map = {
      pending_parent: ['text-muted', 'Waiting for parent'],
      pending_approval: ['text-muted', 'Parent approved · school pending'],
      approved: ['#22c55e', 'Approved'],
      rejected: ['#ef4444', 'Rejected'],
      cancelled: ['#f59e0b', 'Cancelled']
    };
    const [color, label] = map[s] || [null, s];
    return <span style={{ color }}>{label}</span>;
  };

  return (
    <div className="page fade-in">
      <h2 className="page-title">Leave & Absence Requests</h2>
      <p className="text-muted" style={{ marginBottom: 16 }}>
        Your child can request leave from the student portal. Approve it here — the school then makes the final decision.
      </p>
      {!data ? <div className="spinner" /> : data.requests.length === 0 ? <div className="empty">No absence/leave requests yet.</div> : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Student</th><th>Type</th><th>Dates</th><th>Reason</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {data.requests.map(r => (
                <tr key={r._id}>
                  <td>{r.studentName}</td>
                  <td>{r.type === 'leave' ? 'Leave' : 'Absence'}</td>
                  <td>{new Date(r.fromDate).toLocaleDateString()} → {new Date(r.toDate).toLocaleDateString()}</td>
                  <td style={{ maxWidth: 240 }}>{r.reason}</td>
                  <td>{statusBadge(r.status)}</td>
                  <td>
                    {r.status === 'pending_parent' ? (
                      <>
                        <button className="btn btn-sm btn-primary" onClick={() => decide(r._id, 'approve')}>Approve</button>{' '}
                        <button className="btn btn-sm btn-danger" onClick={() => decide(r._id, 'reject')}>Reject</button>
                      </>
                    ) : <span className="text-muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}