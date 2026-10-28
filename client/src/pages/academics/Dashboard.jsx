import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import Icon from '../../components/Icon';
import { useRoleFlags } from '../../utils/portal';
import DirectorAccessSettings from '../../components/DirectorAccessSettings';
import '../../components/portal.css';
import '../pages.css';
import './Dashboard.css';

function Stat({ icon, tone, label, value, hint }) {
  return (
    <article className="ad-stat">
      <span className={`ad-stat-icon ${tone || ''}`} aria-hidden="true">
        <Icon name={icon} size={18} />
      </span>
      <div className="ad-stat-copy">
        <span className="ad-stat-value">{value}</span>
        <span className="ad-stat-label">{label}</span>
        {hint && <span className="ad-stat-hint">{hint}</span>}
      </div>
    </article>
  );
}

function LoadingState() {
  return (
    <div className="ad-page page fade-in" aria-busy="true" aria-label="Loading the academic overview">
      <div className="ad-skeleton ad-skeleton-hero" />
      <div className="ad-stats">
        {[0, 1, 2, 3, 4].map((key) => <div className="ad-skeleton ad-skeleton-stat" key={key} />)}
      </div>
      <div className="ad-columns">
        <div className="ad-skeleton ad-skeleton-panel" />
        <div className="ad-skeleton ad-skeleton-panel" />
      </div>
    </div>
  );
}

function EmptyRow({ icon, title, hint }) {
  return (
    <div className="ad-empty">
      <Icon name={icon} size={18} />
      <div>
        <strong>{title}</strong>
        <span>{hint}</span>
      </div>
    </div>
  );
}

export default function AcademicsDashboard() {
  const { canEditCurriculum } = useRoleFlags();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.get('/academics/overview')
      .then((res) => { if (!cancelled) setData(res.data); })
      .catch((e) => {
        if (!cancelled) setError(e.response?.data?.error || 'Could not load the academic overview.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [reloadKey]);

  const retry = () => {
    setLoading(true);
    setError('');
    setReloadKey((key) => key + 1);
  };

  if (loading) return <LoadingState />;

  if (error) {
    return (
      <div className="page fade-in ad-page">
        <div className="glass panel ad-error">
          <span className="ad-error-icon" aria-hidden="true"><Icon name="alert" size={22} /></span>
          <div>
            <div className="ad-panel-title">The academic overview could not be loaded</div>
            <p className="text-muted">{error}</p>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={retry}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const {
    academicYear,
    counts = {},
    gradeScales,
    unassignedTeachers,
    openExams,
    terms,
    teachers
  } = data;

  const year = academicYear?.name || 'No academic year set';
  const needsAttention = (gradeScales?.missingGradeScales?.length || 0) + (unassignedTeachers?.length || 0);
  const marksHint = `${counts.manualMarks ?? 0} manual · ${counts.examMarks ?? 0} from exams`;

  return (
    <div className="ad-page page fade-in">
      <header className="ad-hero">
        <div className="ad-hero-copy">
          <span className="ad-kicker">Academics Workspace</span>
          <h1 className="ad-title">Academic Overview</h1>
          <p className="ad-subtitle">
            The coordinator&apos;s view of the year. Structure, coverage, assessment and the people
            who carry the curriculum, in one place.
          </p>
          <div className="ad-hero-meta">
            <span className="ad-meta-chip"><Icon name="calendar" size={13} /> {year}</span>
            {terms?.length > 0 && (
              <span className="ad-meta-chip">
                <Icon name="book" size={13} /> {terms.length} term{terms.length === 1 ? '' : 's'}
              </span>
            )}
            <span className={`ad-meta-chip ${needsAttention ? 'is-warning' : 'is-ok'}`}>
              <Icon name={needsAttention ? 'alert' : 'checkCircle'} size={13} />
              {needsAttention ? `${needsAttention} need attention` : 'Nothing outstanding'}
            </span>
          </div>
        </div>
        <div className="ad-hero-actions">
          <Link to="/academics/structure" className="btn btn-primary">
            <Icon name="layers" size={15} />
            {canEditCurriculum ? 'Manage Structure' : 'View Structure'}
          </Link>
          <Link to="/academics/coverage" className="btn btn-outline">
            <Icon name="checkCircle" size={15} /> Review Coverage
          </Link>
        </div>
      </header>

      <section className="ad-stats" aria-label="Academic summary">
        <Stat icon="users" tone="blue" label="Students" value={counts.students ?? 0} />
        <Stat icon="layers" tone="violet" label="Subjects" value={counts.subjects ?? 0} />
        <Stat icon="grad" tone="green" label="Teaching Staff" value={counts.teachers ?? 0} />
        <Stat icon="fileText" tone="amber" label="Exams" value={counts.exams ?? 0} />
        <Stat
          icon="clipboardList"
          tone="blue"
          label="Marks Recorded"
          value={counts.marks ?? 0}
          hint={marksHint}
        />
      </section>

      {needsAttention > 0 && (
        <section className="ad-attention" aria-label="Needs attention">
          <div className="ad-attention-head">
            <span className="ad-attention-icon" aria-hidden="true"><Icon name="alert" size={16} /></span>
            <div>
              <div className="ad-panel-title">Needs attention</div>
              <p>Small gaps that change what staff and families see.</p>
            </div>
          </div>
          <div className="ad-attention-list">
            {gradeScales?.missingGradeScales?.length > 0 && (
              <div className="ad-attention-row">
                <span>
                  No grade scale configured for grade{gradeScales.missingGradeScales.length > 1 ? 's' : ''}{' '}
                  <strong>{gradeScales.missingGradeScales.join(', ')}</strong>. Students on those grades
                  will not get a GPA in analytics.
                </span>
                <Link to="/academics/structure" className="btn btn-sm btn-outline">Fix</Link>
              </div>
            )}
            {unassignedTeachers?.length > 0 && (
              <div className="ad-attention-row">
                <span>
                  {unassignedTeachers.length} staff account{unassignedTeachers.length === 1 ? ' has' : 's have'} no
                  subject or homeroom assignment yet:{' '}
                  <strong>{unassignedTeachers.map((t) => t.fullName || t.username).join(', ')}</strong>
                </span>
                <Link to="/academics/coverage" className="btn btn-sm btn-outline">Review</Link>
              </div>
            )}
          </div>
        </section>
      )}

      <div className="ad-columns">
        <section className="glass panel ad-panel" aria-label="Open exams">
          <div className="ad-section-head">
            <div>
              <div className="ad-panel-title">Open Exams</div>
              <p className="ad-panel-sub">Pending and active assessment windows.</p>
            </div>
            <Link to="/academics/exams" className="ad-panel-link">All exams</Link>
          </div>
          {!openExams?.length ? (
            <EmptyRow
              icon="fileText"
              title="No open exams"
              hint="Pending or active exams will show up here."
            />
          ) : (
            <div className="ad-list">
              {openExams.map((exam) => (
                <div key={exam._id} className="ad-row">
                  <div className="ad-row-main">
                    <strong>{exam.title}</strong>
                    <small>Grade {exam.gradeLevel}</small>
                  </div>
                  <span className={`ad-status ${exam.status === 'active' ? 'live' : 'pending'}`}>
                    {exam.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="glass panel ad-panel" aria-label="Teaching staff">
          <div className="ad-section-head">
            <div>
              <div className="ad-panel-title">Teaching Staff</div>
              <p className="ad-panel-sub">Who is carrying the academic timetable.</p>
            </div>
            <Link to="/academics/teachers" className="ad-panel-link">School workers</Link>
          </div>
          {!teachers?.length ? (
            <EmptyRow
              icon="users"
              title="No academic staff yet"
              hint="Staff accounts can be created from School Workers."
            />
          ) : (
            <div className="ad-list">
              {teachers.map((teacher) => (
                <div key={teacher._id} className="ad-row">
                  <div className="ad-row-main ad-staff">
                    <span className="ad-avatar" aria-hidden="true">
                      {(teacher.fullName || teacher.username || '?').slice(0, 2).toUpperCase()}
                    </span>
                    <div>
                      <strong>{teacher.fullName || teacher.username}</strong>
                      <small>{teacher.username}</small>
                    </div>
                  </div>
                  <div className="ad-row-badges">
                    {teacher.role === 'academics' && <span className="ad-status coordinator">Coordinator</span>}
                    <span className={`ad-status ${teacher.isOnline ? 'live' : 'muted'}`}>
                      {teacher.isOnline ? 'Online' : 'Offline'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <DirectorAccessSettings workspace="academics" />
    </div>
  );
}
