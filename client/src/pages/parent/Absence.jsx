import { useEffect, useState } from 'react';
import api from '../../api';
import './../pages.css';

export default function ParentAbsence() {
  const [requests, setRequests] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [drafts, setDrafts] = useState({});

  const loadAlerts = () => {
    api.get('/absence/attendance-alerts')
      .then((res) => setAlerts(res.data.alerts || []))
      .catch(() => {});
  };

  const loadRequests = () => {
    api.get('/absence/family')
      .then((res) => setRequests(res.data.requests || []))
      .catch(() => {});
  };

  useEffect(() => {
    loadRequests();
    loadAlerts();
  }, []);

  const acknowledge = async (id) => {
    await api.post(`/absence/attendance-alerts/${id}/acknowledge`, { reason: drafts[id] || '' })
      .catch(() => {});
    setDrafts((d) => ({ ...d, [id]: '' }));
    loadAlerts();
  };

  const fmtDate = (d) => (d ? new Date(d).toLocaleDateString() : '');

  const decision = async (id, value) => {
    await api.post(`/absence/${id}/parent-decision`, { decision: value }).catch(() => {});
    loadRequests();
  };

  const statusTag = (status) => {
    const map = {
      absent: { cls: 'tag-red', label: 'Absent' },
      late: { cls: 'tag-amber', label: 'Late' }
    };
    const s = map[status] || { cls: 'tag-blue', label: status };
    return <span className={`tag ${s.cls}`}>{s.label}</span>;
  };

  return (
    <div className="page fade-in">
      <h2 className="page-title">Leave &amp; Absence</h2>

      <div className="glass panel" style={{ marginBottom: 20 }}>
        <div className="panel-title">Attendance alerts</div>
        <div className="text-muted" style={{ fontSize: 13, marginBottom: 10 }}>
          When your child is marked absent or late, the alert appears here. Acknowledge it and add a
          reason if you have one.
        </div>
        {alerts.length === 0 ? (
          <div className="text-muted" style={{ fontSize: 13, textAlign: 'center', padding: 16 }}>No attendance alerts.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {alerts.map((a) => (
              <div key={a._id} style={{ padding: '10px 14px', borderRadius: 8, background: 'rgba(255,255,255,.03)', borderLeft: '3px solid var(--danger)' }}>
                <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <span style={{ fontWeight: 600 }}>{a.studentName}</span>{' '}
                    {statusTag(a.status)}{' '}
                    <span className="text-muted" style={{ fontSize: 12 }}>{a.date}</span>
                  </div>
                  {a.acknowledged
                    ? <span className="tag tag-green">Acknowledged</span>
                    : <span className="tag tag-yellow">Needs acknowledgement</span>}
                </div>
                {a.reason && <div className="text-muted" style={{ fontSize: 13, marginTop: 4 }}>School note: {a.reason}</div>}
                {a.acknowledged ? (
                  <div className="text-muted" style={{ fontSize: 12, marginTop: 4 }}>
                    You acknowledged on {a.acknowledgedAt ? new Date(a.acknowledgedAt).toLocaleString() : ''}
                    {a.parentReason ? ` · Your reason: ${a.parentReason}` : ''}
                  </div>
                ) : (
                  <div className="flex gap-2" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                    <input
                      value={drafts[a._id] || ''}
                      onChange={(e) => setDrafts((d) => ({ ...d, [a._id]: e.target.value }))}
                      placeholder="Reason (optional)"
                      style={{ flex: '1 1 220px' }}
                      maxLength={500}
                    />
                    <button className="btn btn-primary btn-sm" onClick={() => acknowledge(a._id)}>Acknowledge</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="glass panel">
        <div className="panel-title">Leave &amp; absence requests</div>
        <div className="text-muted" style={{ fontSize: 13, marginBottom: 10 }}>
          Leave your child has requested. Approve or decline it; the school makes the final decision.
        </div>
        {requests.length === 0 ? (
          <div className="text-muted" style={{ fontSize: 13, textAlign: 'center', padding: 16 }}>No requests.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {requests.map((r) => (
              <div key={r._id} style={{ padding: '10px 14px', borderRadius: 8, background: 'rgba(255,255,255,.03)', borderLeft: '3px solid var(--primary)' }}>
                <div className="flex justify-between items-center" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <span style={{ fontWeight: 600 }}>{r.studentName}</span>{' '}
                    <span className="text-muted" style={{ fontSize: 12 }}>
                      {r.requestTypeLabel || r.type}
                      {r.reasonCategoryLabel ? ` · ${r.reasonCategoryLabel}` : ''}
                      {' · '}{fmtDate(r.fromDate)}
                      {r.toDate && r.toDate !== r.fromDate ? ` - ${r.toDate}` : ''}
                    </span>
                  </div>
                  <span className={`tag ${r.status === 'rejected' ? 'tag-red' : r.status === 'approved' ? 'tag-green' : 'tag-yellow'}`}>
                    {String(r.status || '').replace(/_/g, ' ')}
                  </span>
                </div>
                {r.reason && <div className="text-muted" style={{ fontSize: 13, marginTop: 4 }}>{r.reason}</div>}
                {r.status === 'pending' && (
                  <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
                    <button className="btn btn-success btn-sm" onClick={() => decision(r._id, 'approve')}>Approve</button>
                    <button className="btn btn-danger btn-sm" onClick={() => decision(r._id, 'reject')}>Reject</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}