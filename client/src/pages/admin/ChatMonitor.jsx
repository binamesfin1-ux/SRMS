import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../api';
import '../pages.css';

export default function ChatMonitor() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const token = params.get('token');

  const [tab, setTab] = useState(token ? 'detail' : 'alerts');
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    if (token) {
      setTab('detail');
      fetchDetail(token);
    } else {
      fetchAlerts();
    }
  }, [token]);

  const fetchAlerts = () => {
    setLoading(true);
    api.get('/admin/chat-monitor/alerts').then(res => {
      setAlerts(res.data.reports || []);
    }).catch(() => {}).finally(() => setLoading(false));
  };

  const fetchDetail = (t) => {
    setDetailLoading(true);
    setDetailError('');
    api.get('/admin/chat-monitor', { params: { token: t } }).then(res => {
      setDetail(res.data);
    }).catch(err => {
      setDetailError(err.response?.data?.error || 'Failed to load report.');
    }).finally(() => setDetailLoading(false));
  };

  const switchTab = (t) => {
    if (t === 'alerts') {
      navigate('/admin/chat-monitor');
      setTab('alerts');
      setDetail(null);
      fetchAlerts();
    } else {
      setTab(t);
    }
  };

  const viewReport = (t) => {
    navigate(`/admin/chat-monitor?token=${t}`);
  };

  const severityColor = (s) => {
    if (s === 'critical' || s === 'high') return 'tag-red';
    if (s === 'medium') return 'tag-amber';
    return 'tag-blue';
  };

  return (
    <div className="page">
      <h1 className="page-title">Chat Monitor</h1>

      <div className="flex gap-2 mb-4">
        <button className={`btn btn-sm ${tab === 'alerts' || tab === 'detail' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => switchTab('alerts')}>Alerts</button>
      </div>

      {tab === 'alerts' && (
        <>
          {loading ? <div className="spinner" /> : (
            <div className="glass panel">
              {alerts.length === 0 ? <div className="empty">No alerts.</div> : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr><th>Student</th><th>Classification</th><th>Severity</th><th>Date</th><th>Action</th></tr>
                    </thead>
                    <tbody>
                      {alerts.map(a => (
                        <tr key={a._id}>
                          <td style={{ fontWeight: 600 }}>{a.studentName || '—'}</td>
                          <td>{a.details?.classification || '—'}</td>
                          <td><span className={`tag ${severityColor(a.details?.severity)}`}>{a.details?.severity || '—'}</span></td>
                          <td className="text-muted">{new Date(a.createdAt).toLocaleString()}</td>
                          <td>
                            <button className="btn btn-sm btn-outline" onClick={() => viewReport(a.secureLinkToken)}>View</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {tab === 'detail' && (
        <>
          {detailLoading ? <div className="spinner" /> : detailError ? (
            <div className="glass panel empty" style={{ color: 'var(--danger)' }}>{detailError}</div>
          ) : detail && (
            <div className="glass panel" style={{ maxWidth: 700 }}>
              <div className="glass mb-4" style={{ padding: 14, background: 'rgba(239,68,68,.1)', borderLeft: '3px solid var(--danger)' }}>
                <p style={{ fontWeight: 700, color: 'var(--danger)', fontSize: 14 }}>⚠ Flagged Message Detected</p>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <span className="text-muted" style={{ fontSize: 12 }}>Student</span>
                  <p style={{ fontWeight: 600 }}>{detail.student?.firstName} {detail.student?.lastName} ({detail.student?.studentId})</p>
                </div>
                <div>
                  <span className="text-muted" style={{ fontSize: 12 }}>Classification</span>
                  <p><span className={`tag ${severityColor(detail.report?.details?.severity)}`}>{detail.report?.details?.classification || '—'}</span></p>
                </div>
                <div>
                  <span className="text-muted" style={{ fontSize: 12 }}>Severity</span>
                  <p><span className={`tag ${severityColor(detail.report?.details?.severity)}`}>{detail.report?.details?.severity || '—'}</span></p>
                </div>
                <div>
                  <span className="text-muted" style={{ fontSize: 12 }}>Message Content</span>
                  <div className="glass" style={{ padding: 14, marginTop: 4, borderLeft: '3px solid var(--danger)' }}>
                    <p style={{ fontSize: 14 }}>{detail.message}</p>
                  </div>
                </div>
                <div>
                  <span className="text-muted" style={{ fontSize: 12 }}>Date</span>
                  <p className="text-muted">{detail.report?.createdAt ? new Date(detail.report.createdAt).toLocaleString() : '—'}</p>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
