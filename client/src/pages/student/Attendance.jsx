import { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

export default function Attendance() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/features/attendance')
      .then((res) => setData(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  const { records = [], summary = {} } = data || {};
  const st = (s) => {
    const map = { present: ['Present', 'tag-green'], absent: ['Absent', 'tag-red'], late: ['Late', 'tag-amber'], excused: ['Excused', 'tag-blue'], granted_leave: ['Granted Leave', 'tag-green'], approved_absence: ['Approved Absence', 'tag-blue'] };
    const [label, tag] = map[s] || [s, 'tag-blue'];
    return <span className={`tag ${tag}`}>{label}</span>;
  };

  return (
    <div className="page fade-in">
      <h2 className="page-title">My Attendance</h2>

      <div className="stat-cards" style={{ marginBottom: 24 }}>
        <div className="stat-card glass">
          <div className="stat-value" style={{ color: 'var(--primary)' }}>{summary.attendanceRate != null ? `${summary.attendanceRate}%` : '—'}</div>
          <div className="stat-label">Attendance Rate</div>
        </div>
        <div className="stat-card glass">
          <div className="stat-value" style={{ color: 'var(--accent)' }}>{summary.total || 0}</div>
          <div className="stat-label">Total Records</div>
        </div>
        <div className="stat-card glass">
          <div className="stat-value" style={{ color: 'var(--success)' }}>{summary.present || 0}</div>
          <div className="stat-label">Present</div>
        </div>
        <div className="stat-card glass">
          <div className="stat-value" style={{ color: 'var(--danger)' }}>{summary.absent || 0}</div>
          <div className="stat-label">Absent</div>
        </div>
      </div>

      <div className="glass panel">
        <div className="panel-title">Recent Attendance</div>
        {records.length === 0 ? (
          <div className="empty">No attendance records yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Date</th><th>Status</th><th>Reason</th></tr>
              </thead>
              <tbody>
                {records.map((r, i) => (
                  <tr key={i}>
                    <td>{r.date}</td>
                    <td>{st(r.status)}</td>
                    <td>{r.reason || '—'}</td>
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
