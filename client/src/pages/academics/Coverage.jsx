import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { useRoleFlags } from '../../utils/portal';
import '../../components/portal.css';
import '../pages.css';

const roleTag = (role) => {
  if (role === 'academics') return <span className="tag tag-blue">Coordinator</span>;
  if (role === 'homeroom_teacher') return <span className="tag tag-green">Homeroom</span>;
  return <span className="tag tag-amber">Subject</span>;
};

export default function AcademicsCoverage() {
  const { canEditCurriculum } = useRoleFlags();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');

  useEffect(() => {
    api.get('/academics/subject-coverage')
      .then((res) => setData(res.data))
      .catch((e) => setError(e.response?.data?.error || 'Could not load curriculum coverage.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;
  if (error) {
    return (
      <div className="page fade-in">
        <div className="glass panel portal-alert"><div className="error-text">{error}</div></div>
      </div>
    );
  }

  const subjects = data.subjects || [];
  const grades = [...new Set(subjects.map((s) => s.gradeLevel))].sort((a, b) => a - b);
  const visible = gradeFilter ? subjects.filter((s) => s.gradeLevel === Number(gradeFilter)) : subjects;

  return (
    <div className="page fade-in">
      <div className="portal-page-head">
        <div>
          <div className="portal-kicker">Academics Workspace</div>
          <h2 className="page-title" style={{ marginBottom: 4 }}>Curriculum Coverage</h2>
          <div className="text-muted" style={{ fontSize: 13 }}>
            Which subjects exist and who is teaching them.
          </div>
        </div>
        <Link to="/academics/subjects" className="btn btn-primary">
          {canEditCurriculum ? 'Manage Subjects' : 'View Subjects'}
        </Link>
      </div>

      {data.unstaffed?.length > 0 && (
        <div className="glass panel portal-alert mb-4">
          <div className="panel-title">Subjects with no teacher assigned</div>
          <div className="text-muted" style={{ fontSize: 13 }}>
            {data.unstaffed.join(', ')}
          </div>
        </div>
      )}

      <div className="glass panel mb-4">
        <div className="filters">
          <select value={gradeFilter} onChange={(e) => setGradeFilter(e.target.value)}>
            <option value="">All Grades</option>
            {grades.map((g) => <option key={g} value={g}>Grade {g}</option>)}
          </select>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="glass panel empty">
          No subjects yet.{' '}
          {canEditCurriculum
            ? <Link to="/academics/subjects" style={{ textDecoration: 'underline' }}>Add the first one</Link>
            : <span className="text-muted">Ask the academic coordinator to create one.</span>}
        </div>
      ) : (
        <div className="glass panel">
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Subject</th><th>Grade</th><th>Stream</th><th>Teachers</th></tr></thead>
              <tbody>
                {visible.map((s) => (
                  <tr key={s._id}>
                    <td style={{ fontWeight: 600 }}>{s.name}</td>
                    <td>Grade {s.gradeLevel}</td>
                    <td>{s.stream || '—'}</td>
                    <td>
                      {!s.teachers.length ? (
                        <span className="tag tag-red">Unstaffed</span>
                      ) : (
                        <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                          {s.teachers.map((t) => (
                            <span key={t._id} className="flex items-center gap-1" style={{ fontSize: 13 }}>
                              {roleTag(t.role)} {t.fullName || t.username}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}