import { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import Icon from '../../components/Icon';
import { Spinner, EmptyState } from '../../components/ui/States';
import api from '../../api';
import '../pages.css';

function RankTable({ students }) {
  if (!students || students.length === 0) return <EmptyState title="No data" hint="No marks recorded yet for this group." />;
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead><tr><th>#</th><th>Student</th><th>Grade</th><th>Section</th><th>Avg %</th></tr></thead>
        <tbody>
          {students.map((s, i) => (
            <tr key={s.studentId || i}>
              <td style={{ fontWeight: 700 }}>{i + 1}</td>
              <td>{s.name}</td>
              <td>{s.grade ?? '—'}</td>
              <td>{s.section || '—'}</td>
              <td style={{ fontWeight: 600, color: 'var(--accent)' }}>{s.avg}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SchoolAnalysis({ analysis }) {
  if (!analysis) return null;
  return (
    <div className="mt-5">
      <h2 className="page-title">School Analysis</h2>
      <div className="text-muted" style={{ fontSize: 13, marginBottom: 16 }}>
        Based on recorded class marks {analysis.academicYear ? `(${analysis.academicYear})` : ''} — averages cover all sections combined.
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14, marginBottom: 20 }}>
        <div className="stat-card glass">
          <div className="stat-value" style={{ color: 'var(--amber)' }}>{analysis.highestMark ?? '—'}</div>
          <div className="stat-label">Highest Mark (School)</div>
        </div>
        <div className="stat-card glass">
          <div className="stat-value" style={{ color: 'var(--accent)' }}>{analysis.subjectAverages?.length ?? 0}</div>
          <div className="stat-label">Subjects Analyzed</div>
        </div>
        <div className="stat-card glass">
          <div className="stat-value" style={{ color: 'var(--primary)' }}>{analysis.topSchool?.length ?? 0}</div>
          <div className="stat-label">Top Scorers (School)</div>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 20 }}>
        <div className="glass panel">
          <div className="panel-title">Top 10 Scorers — School</div>
          <RankTable students={analysis.topSchool} />
        </div>

        <div className="glass panel">
          <div className="panel-title">Subject Averages</div>
          {analysis.subjectAverages && analysis.subjectAverages.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {analysis.subjectAverages.map(sa => (
                <div key={sa.name}>
                  <div className="flex justify-between" style={{ marginBottom: 4 }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{sa.name}</span>
                    <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--accent)' }}>{sa.average}%</span>
                  </div>
                  <div style={{ height: 8, background: 'rgba(255,255,255,.08)', borderRadius: 6, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${sa.average}%`, background: 'linear-gradient(90deg, var(--primary), var(--accent))', borderRadius: 6 }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon="fileText" title="No marks recorded yet" hint="Class marks will appear here once teachers enter them." />
          )}
        </div>
      </div>

      <div className="mt-4">
        <div className="panel-title" style={{ marginBottom: 12 }}>Top 10 Scorers — Per Grade</div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
          {analysis.topPerGrade && analysis.topPerGrade.length ? (
            analysis.topPerGrade.map(tg => (
              <div className="glass panel" key={tg.grade}>
                <div className="panel-title">Grade {tg.grade}</div>
                <RankTable students={tg.students} />
              </div>
            ))
          ) : (
            <div className="glass panel"><EmptyState title="No data" hint="Marks for individual grades will appear once recorded." /></div>
          )}
        </div>
      </div>

      <div className="mt-4">
        <div className="panel-title" style={{ marginBottom: 12 }}>Top 3 Scorers — Per Section</div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 20 }}>
          {analysis.topPerSection && analysis.topPerSection.length ? (
            analysis.topPerSection.map(ts => (
              <div className="glass panel" key={`${ts.grade}|${ts.section}`}>
                <div className="panel-title">Grade {ts.grade} — {ts.section}</div>
                <RankTable students={ts.students} />
              </div>
            ))
          ) : (
            <div className="glass panel"><EmptyState title="No data" hint="Marks for individual sections will appear once recorded." /></div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function TeacherDashboard() {
  const { session } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/dashboard')
      .then((res) => setData(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page"><Spinner /></div>;
  if (!data) return <div className="page"><EmptyState icon="alertTriangle" title="Failed to load dashboard." hint="Check that the server is running, then try again." /></div>;

  const roleLabel = session?.role === 'homeroom_teacher' ? 'Homeroom Teacher' : 'Subject Teacher';

  return (
    <div className="page fade-in">
      <h2 className="page-title">Welcome, {session?.full_name || roleLabel}</h2>
      <div style={{ fontSize: 14, color: 'var(--text-muted)', marginBottom: 24 }}>
        {roleLabel} Portal {data.role ? `— ${data.role}` : ''}
      </div>

      {data.academicYear && (
        <div className="glass card mb-4" style={{ background: 'linear-gradient(135deg, rgba(59,130,246,.2), rgba(139,92,246,.2))' }}>
          <div style={{ fontSize: 14, color: 'var(--text-muted)', marginBottom: 4 }}>Current Academic Year</div>
          <div style={{ fontSize: 22, fontWeight: 700, fontFamily: 'Outfit' }}>{data.academicYear}</div>
        </div>
      )}

      <div className="stat-cards">
        <div className="stat-card glass" style={{ '--stat-accent': 'var(--primary)' }}>
          <span className="stat-icon"><Icon name="users" size={20} /></span>
          <div className="stat-value" style={{ color: 'var(--primary)' }}>{data.students ?? 0}</div>
          <div className="stat-label">Students</div>
        </div>
        <div className="stat-card glass" style={{ '--stat-accent': 'var(--secondary)' }}>
          <span className="stat-icon"><Icon name="book" size={20} /></span>
          <div className="stat-value" style={{ color: 'var(--secondary)' }}>{data.subjects ?? 0}</div>
          <div className="stat-label">Subjects</div>
        </div>
        <div className="stat-card glass" style={{ '--stat-accent': 'var(--accent)' }}>
          <span className="stat-icon"><Icon name="checkCircle" size={20} /></span>
          <div className="stat-value" style={{ color: 'var(--accent)' }}>{data.marks ?? 0}</div>
          <div className="stat-label">Marks Recorded</div>
        </div>
        <div className="stat-card glass" style={{ '--stat-accent': 'var(--amber)' }}>
          <span className="stat-icon"><Icon name="fileText" size={20} /></span>
          <div className="stat-value" style={{ color: 'var(--amber)' }}>{data.exams ?? 0}</div>
          <div className="stat-label">Exams</div>
        </div>
      </div>

      <SchoolAnalysis analysis={data.analysis} />
    </div>
  );
}
