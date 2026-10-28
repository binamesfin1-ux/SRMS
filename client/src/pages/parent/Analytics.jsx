import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../api';
import '../pages.css';

export default function ParentAnalytics() {
  const [params, setParams] = useSearchParams();
  const [children, setChildren] = useState([]);
  const [data, setData] = useState(null);
  const [studentId, setStudentId] = useState(params.get('student') || '');

  useEffect(() => {
    api.get('/family/children').then(res => {
      const list = (res.data.children || []).map(c => c.student).filter(Boolean);
      setChildren(list);
      if (!studentId && list.length) {
        const first = list[0].studentId;
        setStudentId(first);
        setParams({ student: first }, { replace: true });
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (studentId) {
      api.get('/analytics/subjects', { params: { studentId } })
        .then(res => setData(res.data))
        .catch(() => setData(null));
    }
  }, [studentId]);

  if (!data) return <div className="page fade-in"><div className="spinner" /></div>;

  const barWidth = (v) => v != null ? Math.max(0, Math.min(100, v)) : 0;

  return (
    <div className="page fade-in">
      <h2 className="page-title">Subject Analytics</h2>
      <div style={{ marginBottom: 16, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <label className="lb" style={{ marginRight: 4 }}>Child</label>
        <select value={studentId} onChange={(e) => { setStudentId(e.target.value); setParams({ student: e.target.value }, { replace: true }); }}>
          {children.map(c => <option key={c.studentId} value={c.studentId}>{c.firstName} {c.lastName} — {c.studentId}</option>)}
        </select>
      </div>

      {data.student && (
        <div className="glass panel" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div className="panel-title">{data.student.fullName}</div>
              <div className="text-muted" style={{ fontSize: 13 }}>Grade {data.student.grade} · {data.subject?.comparedYear || data.year}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--primary)' }}>{data.evaluationAvg != null ? data.evaluationAvg.toFixed(2) + '%' : '—'}</div>
              <div className="text-muted" style={{ fontSize: 12 }}>Evaluation Average</div>
            </div>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr><th>Subject</th><th>Sem 1</th><th>Sem 2</th><th>Evaluated</th><th>Pass Mark</th><th>Class Avg</th><th>Percentile</th><th>Status</th></tr>
          </thead>
          <tbody>
            {(data.subjects || []).map((s, i) => (
              <tr key={i}>
                <td>{s.name}{s.isEes ? ' ⭐' : ''}</td>
                <td>{s.sem1 != null ? s.sem1 : '—'}</td>
                <td>{s.sem2 != null ? s.sem2 : '—'}</td>
                <td style={{ fontWeight: 700 }}>{s.evaluated != null ? s.evaluated.toFixed(1) : '—'}</td>
                <td>{s.passMark}</td>
                <td>{s.classAverage != null ? s.classAverage.toFixed(1) : '—'}</td>
                <td>{s.percentile != null ? s.percentile + 'th' : '—'}</td>
                <td>
                  {s.status === 'Passing' ? <span style={{ color: '#22c55e' }}>Passing</span>
                    : s.status === 'Failing' ? <span style={{ color: '#ef4444' }}>Needs help</span> : <span className="text-muted">No data</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data.focusAreas && data.focusAreas.length > 0 && (
        <div className="glass panel" style={{ marginTop: 20 }}>
          <div className="panel-title">Focus Areas for Family</div>
          {data.focusAreas.map((f, i) => (
            <div key={i} style={{ marginBottom: 12 }}>
              <div className="flex justify-between" style={{ fontSize: 13, marginBottom: 4 }}>
                <span>{f.name}</span>
                <span style={{ fontWeight: 700 }}>{f.score != null ? f.score.toFixed(1) : '—'} · <span style={{ color: f.score < data.passMark ? '#ef4444' : '#f59e0b' }}>{f.note}</span></span>
              </div>
              <div style={{ height: 8, background: 'rgba(255,255,255,.06)', borderRadius: 999 }}>
                <div style={{ width: `${barWidth(f.score)}%`, height: '100%', background: f.score < data.passMark ? 'linear-gradient(90deg,#ef4444,#f59e0b)' : 'linear-gradient(90deg,#f59e0b,#22c55e)', borderRadius: 999 }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}