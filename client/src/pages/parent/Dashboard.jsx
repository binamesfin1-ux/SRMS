import { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

export default function ParentDashboard() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    api.get('/family/children').then(res => setData(res.data)).catch(e => setErr(e.response?.data?.error || 'Failed to load.'));
  }, []);

  if (!data) return <div className="page fade-in"><div className="spinner" /></div>;

  const statusColor = (s) => s === 'Passed' ? '#22c55e' : s === 'Failed' ? '#ef4444' : 'var(--text-muted)';

  return (
    <div className="page fade-in">
      <h2 className="page-title">Family Dashboard</h2>
      {err && <div className="error-text">{err}</div>}

      {data.reports && data.reports.length > 0 && (
        <div className="glass panel" style={{ marginBottom: 20 }}>
          <div className="panel-title">Latest AI Progress Reports</div>
          {data.reports.slice(0, 3).map(r => (
            <div key={r._id} style={{ padding: '10px 0', borderBottom: '1px solid var(--card-border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <div>
                  <strong>{r.studentId}</strong> · Semester {r.semester} · {r.academicYear}
                </div>
                <a href={`#/parent/reports`} onClick={(e) => { e.preventDefault(); location.hash = '/parent/reports'; }}>
                  View report
                </a>
              </div>
            </div>
          ))}
        </div>
      )}

      {data.children && data.children.map(c => (
        <div className="glass panel" key={c.student.studentId} style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
            <div>
              <div className="panel-title" style={{ marginBottom: 2 }}>
                {c.student.firstName} {c.student.lastName}
              </div>
              <div className="text-muted" style={{ fontSize: 13 }}>
                {c.student.studentId} · Grade {c.student.grade}{c.student.section ? ` · Section ${c.student.section}` : ''}
                {c.student.stream ? ` · ${c.student.stream}` : ''}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 22, fontWeight: 800, color: statusColor(c.status) }}>
                {c.evaluationAvg != null ? c.evaluationAvg.toFixed(2) + '%' : '—'}
              </div>
              <div className="text-muted" style={{ fontSize: 12 }}>{c.status} (pass {c.passMark})</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10, marginBottom: 12 }}>
            <div className="stat-card glass"><div className="stat-value">{c.attendanceRate != null ? c.attendanceRate + '%' : '—'}</div><div className="stat-label">Attendance</div></div>
            <div className="stat-card glass"><div className="stat-value">{c.overallAvg != null ? c.overallAvg.toFixed(1) : '—'}</div><div className="stat-label">Overall Avg</div></div>
            <div className="stat-card glass"><div className="stat-value">{c.rows.filter(r => r.evaluated != null).length}</div><div className="stat-label">Subjects</div></div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Subject</th><th>Sem 1</th><th>Sem 2</th><th>Evaluated</th><th>Status</th></tr></thead>
              <tbody>
                {c.rows.map((r, i) => {
                  const ok = r.evaluated != null ? r.evaluated >= c.passMark : null;
                  return (
                    <tr key={i}>
                      <td>{r.name}{r.isEes ? ' ⭐' : ''}</td>
                      <td>{r.sem1 != null ? r.sem1 : '—'}</td>
                      <td>{r.sem2 != null ? r.sem2 : '—'}</td>
                      <td style={{ fontWeight: 700 }}>{r.evaluated != null ? r.evaluated.toFixed(1) : '—'}</td>
                      <td>{ok == null ? '—' : ok ? <span style={{ color: '#22c55e' }}>Pass</span> : <span style={{ color: '#ef4444' }}>Fail</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <a className="btn btn-ghost btn-sm" style={{ marginTop: 12 }} href={`#/parent/analytics?student=${c.student.studentId}`}
            onClick={(e) => { e.preventDefault(); location.hash = `/parent/analytics?student=${c.student.studentId}`; }}>
            View subject analytics →
          </a>
        </div>
      ))}

      {(!data.children || data.children.length === 0) && <div className="empty">No children linked to this account yet.</div>}
    </div>
  );
}