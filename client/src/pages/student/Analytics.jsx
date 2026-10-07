import { useState, useEffect } from 'react';
import api from '../../api';
import Icon from '../../components/Icon';
import '../pages.css';

export default function Analytics() {
  const [data, setData] = useState(null);
  const [board, setBoard] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get('/features/student/analytics'),
      api.get('/features/leaderboard')
    ]).then(([a, b]) => {
      setData(a.data);
      setBoard(b.data.leaderboard || []);
    }).catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  const barWidth = (val) => val != null ? Math.max(0, Math.min(100, val)) : 0;
  const rankColor = (r) => r === 1 ? '#ffd700' : r === 2 ? '#c0c0c0' : r === 3 ? '#cd7f32' : 'var(--text-main)';

  return (
    <div className="page fade-in">
      <h2 className="page-title">My Analytics & Leaderboard</h2>

      <div className="stat-cards" style={{ marginBottom: 24 }}>
        <div className="stat-card glass">
          <div className="stat-value" style={{ color: 'var(--secondary)' }}>{data?.overall != null ? Number(data.overall).toFixed(2) : '—'}</div>
          <div className="stat-label">Overall Average</div>
        </div>
        <div className="stat-card glass">
          <div className="stat-value" style={{ color: 'var(--primary)' }}>{data?.gpa != null ? data.gpa.toFixed(2) : '—'}</div>
          <div className="stat-label">GPA (4.0)</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }} className="respons-grid">
        <div className="glass panel">
          <div className="panel-title">Performance by Subject</div>
          {(!data?.subjectResult || data.subjectResult.length === 0) ? (
            <div className="empty">No grade data yet.</div>
          ) : (
            <div className="flex flex-col gap-3">
              {data.subjectResult.map((s, i) => (
                <div key={i}>
                  <div className="flex justify-between" style={{ fontSize: 13, marginBottom: 4 }}>
                    <span>{s.subject}</span>
                    <span style={{ fontWeight: 700 }}>{s.avg != null ? Number(s.avg).toFixed(1) + '%' : '—'} <span className="text-muted">(GPA {s.gpa.toFixed(1)})</span></span>
                  </div>
                  <div style={{ height: 8, background: 'rgba(255,255,255,.06)', borderRadius: 999 }}>
                    <div style={{ width: `${barWidth(s.avg)}%`, height: '100%', background: 'linear-gradient(90deg,var(--primary),var(--secondary))', borderRadius: 999 }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass panel">
          <div className="panel-title">Semester-wise Average</div>
          {(!data?.semesterAvgs || data.semesterAvgs.every(s => s.avg == null)) ? (
            <div className="empty">No semester data yet.</div>
          ) : (
            <div className="flex flex-col gap-3">
              {data.semesterAvgs.map((s) => s.avg == null ? null : (
                <div key={s.semester}>
                  <div className="flex justify-between" style={{ fontSize: 13, marginBottom: 4 }}>
                    <span>Semester {s.semester}</span>
                    <span style={{ fontWeight: 700 }}>{Number(s.avg).toFixed(1)}%</span>
                  </div>
                  <div style={{ height: 10, background: 'rgba(255,255,255,.06)', borderRadius: 999 }}>
                    <div style={{ width: `${barWidth(s.avg)}%`, height: '100%', background: 'linear-gradient(90deg,var(--accent),#10b981)', borderRadius: 999 }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="glass panel" style={{ marginTop: 20 }}>
        <div className="panel-title"><Icon name="trophy" size={16} style={{ verticalAlign: '-2px' }} /> Class Leaderboard</div>
        {board.length === 0 ? (
          <div className="empty">No classmates with grades yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Rank</th><th>Student</th><th>Average</th><th>GPA</th></tr>
              </thead>
              <tbody>
                {board.slice(0, 10).map((e) => (
                  <tr key={e.studentId} style={e.isMe ? { background: 'rgba(59,130,246,.12)' } : {}}>
                    <td style={{ fontWeight: 800, color: rankColor(e.rank) }}>{e.rank}</td>
                    <td>{e.name}{e.isMe ? ' (You)' : ''}</td>
                    <td>{e.avg != null ? Number(e.avg).toFixed(2) : '—'}</td>
                    <td>{e.avg != null ? (e.avg >= 90 ? '4.0' : e.avg >= 80 ? '3.0' : e.avg >= 70 ? '2.0' : e.avg >= 60 ? '1.0' : '0.0') : '—'}</td>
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
