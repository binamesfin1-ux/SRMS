import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import ExamActionButton from '../../components/ExamActionButton';
import ExamHistory from './ExamHistory';
import { untilText, formatWhen } from '../../utils/exam';
import '../pages.css';

export default function Exams() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState('available');

  useEffect(() => {
    api.get('/exams/available')
      .then((res) => setData(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  // A scheduled exam opens on the server's clock, not the browser's, so the
  // list has to be fetched again for a Start button to appear. The same tick
  // keeps the "opens in ..." countdown from going stale, so one interval does
  // both jobs.
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
      api.get('/exams/available').then((res) => setData(res.data)).catch(() => {});
    }, 30000);
    return () => clearInterval(id);
  }, []);

  const exams = data?.exams || [];

  // Everything the student has finished, and anything closed that they never
  // started, is history now — the exam list is for what is still ahead of them.
  const { upcoming, actionable } = useMemo(() => exams.reduce((acc, item) => {
    const exam = item.exam;
    const hasSession = !!item.session;
    if (hasSession || exam.status === 'active' || exam.status === 'pending') acc.actionable.push(item);
    else acc.upcoming.push(item);
    return acc;
  }, { upcoming: [], actionable: [] }), [exams]);

  const statusColor = (s) => {
    if (s === 'active') return 'tag-green';
    if (s === 'closed') return 'tag-red';
    return 'tag-amber';
  };

  const getResultLabel = (item) => {
    const { session, resultsReleased } = item;
    if (!session) return null;
    if (session.status === 'submitted' && !resultsReleased) {
      return (
        <div className="flex justify-between items-center mt-2" style={{ fontSize: 13 }}>
          <span className="text-muted">Your Result</span>
          <span className="tag tag-amber">Awaiting Release</span>
        </div>
      );
    }
    if (session.status === 'submitted' && session.score != null) {
      return (
        <div className="flex justify-between items-center mt-2" style={{ fontSize: 13 }}>
          <span className="text-muted">Your Result</span>
          <span style={{ fontWeight: 700, color: session.score >= 50 ? 'var(--accent)' : 'var(--danger)' }}>
            {session.score}%
          </span>
        </div>
      );
    }
    if (session.status === 'submitted' || session.status === 'grading') {
      return (
        <div className="flex justify-between items-center mt-2" style={{ fontSize: 13 }}>
          <span className="text-muted">Your Result</span>
          <span className="tag tag-amber">Grading...</span>
        </div>
      );
    }
    if (session.status === 'in_progress') {
      return (
        <div className="flex justify-between items-center mt-2" style={{ fontSize: 13 }}>
          <span className="text-muted">Your Result</span>
          <span className="tag tag-blue">In Progress</span>
        </div>
      );
    }
    return null;
  };

  if (loading) return <div className="page"><div className="spinner" /></div>;

  const tabs = (
    <div className="flex gap-2" style={{ marginBottom: 18 }}>
      <button
        className={`btn btn-sm ${tab === 'available' ? 'btn-primary' : 'btn-outline'}`}
        onClick={() => setTab('available')}
      >
        Available Exams
      </button>
      <button
        className={`btn btn-sm ${tab === 'history' ? 'btn-primary' : 'btn-outline'}`}
        onClick={() => setTab('history')}
      >
        My Results
      </button>
    </div>
  );

  // My Results lives here, under the exam page, rather than as its own top-nav
  // item — results only make sense next to the exams that produced them.
  if (tab === 'history') {
    return (
      <div className="page fade-in">
        <div className="page-head"><h2 className="page-title">My Exams</h2></div>
        {tabs}
        <ExamHistory embedded />
      </div>
    );
  }

  const cards = actionable;
  const nextUp = cards
    .filter(i => i.exam.status === 'pending' && i.exam.scheduledStart)
    .sort((a, b) => new Date(a.exam.scheduledStart) - new Date(b.exam.scheduledStart));

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title">My Exams</h2>
      </div>
      {tabs}

      {cards.some(i => i.session?.status === 'in_progress') && (() => {
        const active = cards.find(i => i.session?.status === 'in_progress');
        return (
          <Link
            to={`/student/exam-session/${active.exam._id}`}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              gap: 12, flexWrap: 'wrap', padding: '14px 20px', marginBottom: 20,
              borderRadius: 12, textDecoration: 'none',
              background: 'linear-gradient(135deg, rgba(245,158,11,.18), rgba(245,158,11,.06))',
              border: '1px solid rgba(245,158,11,.4)'
            }}
          >
            <div>
              <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--amber)', fontFamily: 'Outfit' }}>
⚠ You have an exam in progress
              </div>
              <div className="text-muted" style={{ fontSize: 13 }}>
                {active.exam.title} — your answers are saved. Resume where you left off {active.exam.status === 'active' ? 'now' : '(exam closed)'}.
              </div>
            </div>
            <span className="btn btn-amber btn-sm">Resume Exam →</span>
          </Link>
        );
      })()}

      {nextUp.length > 0 && (
        <div className="glass panel mb-4" style={{ borderColor: 'rgba(245,158,11,.4)' }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8, color: 'var(--amber)' }}>
            Scheduled
          </div>
          {nextUp.slice(0, 3).map(item => (
            <div key={item.exam._id} className="flex justify-between items-center" style={{ fontSize: 13, padding: '4px 0', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 600 }}>{item.exam.title}</span>
              <span className="text-muted">
                {formatWhen(item.exam.scheduledStart)} · {untilText(item.exam.scheduledStart, now)}
                {item.exam.scheduledEnd && ` · closes ${formatWhen(item.exam.scheduledEnd)}`}
              </span>
            </div>
          ))}
        </div>
      )}

      {cards.length === 0 ? (
        <div className="glass card empty">
          <div style={{ fontSize: 48, marginBottom: 12 }}>ðŸ“</div>
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>No Exams Available</div>
          <div className="text-muted" style={{ fontSize: 13 }}>
            Nothing is open for you right now. Exams you have already taken are kept in{' '}
            <button
              type="button"
              onClick={() => setTab('history')}
              style={{ color: 'var(--primary)', background: 'none', border: 'none', padding: 0, font: 'inherit', cursor: 'pointer' }}
            >
              My Results
            </button>.
          </div>
        </div>
      ) : (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 20 }}>
          {cards.map((item) => {
            const exam = item.exam;
            return (
              <div key={exam._id} className="glass card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="flex justify-between items-center">
                  <span className={`tag ${statusColor(exam.status)}`}>
                    {(exam.status || '').charAt(0).toUpperCase() + (exam.status || '').slice(1)}
                  </span>
                  {exam.semester && (
                    <span className="tag tag-blue">{exam.semester}{exam.academicYear ? ` ${exam.academicYear}` : ''}</span>
                  )}
                </div>
                <div style={{ fontWeight: 700, fontSize: 16 }}>{exam.title}</div>
                <div className="flex items-center gap-3 text-muted" style={{ fontSize: 13 }}>
                  <span>{exam.durationMinutes} min</span>
                  {exam.scheduledEnd && exam.status === 'active' && (
                    <>
                      <span>•</span>
                      <span title={formatWhen(exam.scheduledEnd)}>closes {untilText(exam.scheduledEnd, now)}</span>
                    </>
                  )}
                </div>
                {getResultLabel(item)}
                <div style={{ marginTop: 'auto', paddingTop: 8 }}>
                  <ExamActionButton item={item} now={now} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
