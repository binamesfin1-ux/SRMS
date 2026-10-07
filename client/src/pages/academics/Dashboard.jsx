import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { useRoleFlags } from '../../utils/portal';
import '../../components/portal.css';
import '../pages.css';

function Stat({ label, value, hint }) {
  return (
    <div className="glass panel portal-stat">
      <span className="portal-stat-label">{label}</span>
      <span className="portal-stat-value">{value}</span>
      {hint && <span className="portal-stat-hint">{hint}</span>}
    </div>
  );
}

export default function AcademicsDashboard() {
  const { canEditCurriculum } = useRoleFlags();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/academics/overview')
      .then((res) => setData(res.data))
      .catch((e) => setError(e.response?.data?.error || 'Could not load the academic overview.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  if (error) {
    return (
      <div className="page fade-in">
        <div className="glass panel portal-alert">
          <div className="error-text">{error}</div>
        </div>
      </div>
    );
  }

  const { academicYear, counts, gradeScales, unassignedTeachers, openExams, terms } = data;
  const year = academicYear?.name || 'No academic year set';
  const needsAttention = (gradeScales?.missingGradeScales?.length || 0) + (unassignedTeachers?.length || 0);

  return (
    <div className="page fade-in">
      <div className="portal-page-head">
        <div>
          <div className="portal-kicker">Academics Workspace</div>
          <h2 className="page-title" style={{ marginBottom: 4 }}>Academic Overview</h2>
          <div className="text-muted" style={{ fontSize: 13 }}>
            Current year: <strong>{year}</strong>
            {terms?.length ? ` · ${terms.length} term${terms.length === 1 ? '' : 's'}` : ''}
          </div>
        </div>
        <Link to="structure" className="btn btn-primary">
          {canEditCurriculum ? 'Manage Structure' : 'View Structure'}
        </Link>
      </div>

      <div className="portal-stat-grid">
        <Stat label="Students" value={counts.students} />
        <Stat label="Subjects" value={counts.subjects} />
        <Stat label="Teaching Staff" value={counts.teachers} />
        <Stat label="Exams" value={counts.exams} />
        <Stat
          label="Marks Recorded"
          value={counts.marks}
          hint={`${counts.manualMarks} manual · ${counts.examMarks} from exams`}
        />
      </div>

      {needsAttention > 0 && (
        <div className="glass panel portal-alert mb-4">
          <div className="panel-title">Needs attention</div>
          {gradeScales?.missingGradeScales?.length > 0 && (
            <div className="portal-list-row">
              <span>
                No grade scale configured for grade{gradeScales.missingGradeScales.length > 1 ? 's' : ''}{' '}
                <strong>{gradeScales.missingGradeScales.join(', ')}</strong>. Students on those grades
                will not get a GPA in analytics.
              </span>
              <Link to="structure" className="btn btn-sm btn-outline">Fix</Link>
            </div>
          )}
          {unassignedTeachers?.length > 0 && (
            <div className="portal-list-row">
              <span>
                {unassignedTeachers.length} staff account{unassignedTeachers.length === 1 ? ' has' : 's have'} no
                subject or homeroom assignment yet:{' '}
                <strong>{unassignedTeachers.map((t) => t.fullName || t.username).join(', ')}</strong>
              </span>
              <Link to="coverage" className="btn btn-sm btn-outline">Review</Link>
            </div>
          )}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
        <div className="glass panel">
          <div className="panel-title">Open Exams</div>
          {!openExams?.length ? (
            <div className="empty">No pending or active exams.</div>
          ) : (
            openExams.map((ex) => (
              <div key={ex._id} className="portal-list-row">
                <div>
                  <div style={{ fontWeight: 600 }}>{ex.title}</div>
                  <div className="text-muted" style={{ fontSize: 12 }}>Grade {ex.gradeLevel}</div>
                </div>
                <span className={`tag ${ex.status === 'active' ? 'tag-green' : 'tag-amber'}`}>{ex.status}</span>
              </div>
            ))
          )}
        </div>

        <div className="glass panel">
          <div className="panel-title">Teaching Staff</div>
          {!data.teachers?.length ? (
            <div className="empty">No academic staff accounts yet.</div>
          ) : (
            data.teachers.map((t) => (
              <div key={t._id} className="portal-list-row">
                <div>
                  <div style={{ fontWeight: 600 }}>{t.fullName || t.username}</div>
                  <div className="text-muted" style={{ fontSize: 12 }}>{t.username}</div>
                </div>
                <div className="flex gap-2" style={{ alignItems: 'center' }}>
                  <span className={`tag ${t.isOnline ? 'tag-green' : 'tag-gray'}`}>{t.isOnline ? 'Online' : 'Offline'}</span>
                  {t.role === 'academics' && <span className="tag tag-blue">Coordinator</span>}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}