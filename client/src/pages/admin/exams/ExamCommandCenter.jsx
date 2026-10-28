import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import api, { WS_URL } from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { useRoleFlags } from '../../../utils/portal';
import Icon from '../../../components/Icon';
import { labelOf, severityOf, severityTone, sourceLabel } from '../../../utils/proctor';
import '../../pages.css';
import './examOversight.css';

function EType({ type }) {
  const sev = severityOf(type);
  const { background, color } = severityTone(sev);
  return <span className="exam-ov-chip" style={{ background, color, borderColor: 'transparent' }}>{labelOf(type)}</span>;
}

function TimelineView({ timeline, loading, onRefresh }) {
  if (loading) return <div className="spinner" />;
  if (timeline.length === 0) return <div className="exam-ov-empty">No proctoring events recorded yet.</div>;
  return (
    <div>
      <div className="exam-ov-panel__header" style={{ padding: '18px 26px' }}>
        <div>
          <h3 className="exam-ov-panel__title" style={{ fontSize: 16 }}>Proctoring Timeline</h3>
          <p className="exam-ov-panel__subtitle">Chronological audit trail across all sessions</p>
        </div>
        <button className="exam-ov-btn" onClick={onRefresh}><Icon name="refresh" size={14} /> Refresh</button>
      </div>
      <div className="exam-ov-list">
        {timeline.map((ev, idx) => (
          <div className="exam-ov-list__item" key={idx}>
            <div className="exam-ov-card__item-text">
              <span className="exam-ov-card__item-title">{ev.name || ev.studentId} · {labelOf(ev.type)}</span>
              <span className="exam-ov-card__item-sub">{ev.studentId}{ev.grade ? ` · Grade ${ev.grade}` : ''}{ev.section ? ` · Sec ${ev.section}` : ''} · {sourceLabel(ev.source)} · {ev.at ? new Date(ev.at).toLocaleString() : '—'}</span>
              {(ev.detail || ev.note) && <span className="exam-ov-card__item-sub">{ev.detail || ev.note}</span>}
            </div>
            <EType type={ev.type} />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ExamCommandCenter() {
  const { examId } = useParams();
  const { session: authSession } = useAuth();
  const { base } = useRoleFlags();
  const [tab, setTab] = useState(examId ? 'live' : 'print');

  const [exam, setExam] = useState(null);
  const [board, setBoard] = useState([]);
  const [counts, setCounts] = useState({ total: 0, inProgress: 0, submitted: 0, withViolations: 0 });
  const [loading, setLoading] = useState(!!examId);
  const [lastSync, setLastSync] = useState(null);
  const [toast, setToast] = useState(null);
  const [online, setOnline] = useState(false);
  const [proctorTab, setProctorTab] = useState('board');
  const [timeline, setTimeline] = useState([]);
  const [timelineLoading, setTimelineLoading] = useState(false);

  const wsRef = useRef(null);
  const toastTimer = useRef(null);
  const examLoaded = useRef(false);

  const showToast = useCallback((msg, kind = 'alert') => {
    setToast({ msg, kind });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  }, []);

  const fetchLive = useCallback(() => {
    if (!examId) return;
    api.get(`/admin/exams/${examId}/live`)
      .then(res => {
        examLoaded.current = true;
        setExam(res.data.exam);
        setBoard(res.data.board || []);
        setCounts(res.data.counts || {});
        setLastSync(new Date());
      })
      .catch(e => {
        if (!examLoaded.current && e.response?.status === 404) setExam({ notFound: true });
      })
      .finally(() => setLoading(false));
  }, [examId]);

  useEffect(() => {
    if (examId) {
      fetchLive();
      const iv = setInterval(fetchLive, 4000);
      return () => clearInterval(iv);
    }
  }, [fetchLive, examId]);

  useEffect(() => {
    if (!examId) return;
    const token = localStorage.getItem('token') || authSession?.token || '';
    const ws = new WebSocket(`${WS_URL}?token=${token}&portal=admin`);
    wsRef.current = ws;
    ws.onopen = () => setOnline(true);
    ws.onclose = () => setOnline(false);
    ws.onerror = () => setOnline(false);
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === 'cheat_alert' && msg.examId === examId) {
          showToast(
            `${msg.studentId} — ${labelOf(msg.event)} (violation #${msg.flags}${msg.score != null ? ' · score ' + msg.score + '%' : ''})`,
            'alert'
          );
          fetchLive();
        } else if (msg.type === 'exam_live_update' && msg.examId === examId) {
          fetchLive();
        }
      } catch {}
    };
    return () => { try { ws.close(); } catch {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId, fetchLive, showToast]);

  const fetchTimeline = useCallback(() => {
    if (!examId) return;
    setTimelineLoading(true);
    api.get(`/admin/exams/${examId}/proctor-report`)
      .then(res => {
        const events = (res.data.sessions || []).flatMap(s => (s.events || []).map(ev => ({ ...ev, name: s.name, studentId: s.studentId, grade: s.grade, section: s.section, sessionId: s.sessionId })));
        events.sort((a, b) => new Date(b.at) - new Date(a.at));
        setTimeline(events);
      })
      .catch(() => setTimeline([]))
      .finally(() => setTimelineLoading(false));
  }, [examId]);

  const flagSession = async (row) => {
    if (!window.confirm(`Flag ${row.studentName || row.studentId} for a live-displayed violation?`)) return;
    try {
      await api.post(`/admin/exams/${examId}/live/flag`, { sessionId: row.sessionId, note: 'flagged by invigilator' });
      showToast(`Flagged ${row.studentName || row.studentId} — discipline evidence added`, 'ok');
      fetchLive();
    } catch (e) {
      alert(e.response?.data?.error || 'Failed to flag.');
    }
  };

  const [exams, setExams] = useState([]);
  const [students, setStudents] = useState([]);
  const [selectedExam, setSelectedExam] = useState(examId || '');
  const [grade, setGrade] = useState('');
  const [section, setSection] = useState('');
  const [results, setResults] = useState([]);
  const [examTitle, setExamTitle] = useState('');
  const [printLoading, setPrintLoading] = useState(false);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get('/admin/exams'),
      api.get('/admin/class-list')
    ]).then(([exRes, clRes]) => {
      setExams(exRes.data.exams || []);
      setStudents(clRes.data.students || []);
    }).catch(() => {}).finally(() => setFetching(false));
  }, []);

  const grades = [...new Set(students.map(s => s.grade))].sort((a, b) => a - b);
  const sections = [...new Set(students.filter(s => !grade || s.grade === Number(grade)).map(s => s.section))].sort();

  const generate = async () => {
    if (!selectedExam || !grade || !section) return;
    setPrintLoading(true);
    try {
      const res = await api.get(`/admin/exams/${selectedExam}/results`);
      const allResults = res.data.results || [];
      const gradeNum = Number(grade);
      const filtered = allResults.filter(r => {
        const st = students.find(s => s.studentId === r.student || s.studentId === r.studentId);
        return st && st.grade === gradeNum && st.section === section;
      });
      setResults(filtered);
      setExamTitle(res.data.exam?.title || 'Exam');
    } catch {} finally { setPrintLoading(false); }
  };

  const handlePrint = () => { window.print(); };

  const severity = row => row.cheatFlags === 0 ? 'ok' : row.cheatFlags <= 3 ? 'warn' : 'danger';

  return (
    <div className="exam-ov-page">
      {toast && (
        <div style={{
          position: 'fixed', top: 18, right: 18, zIndex: 9999, maxWidth: 380,
          padding: '14px 20px', borderRadius: 999, boxShadow: '0 20px 40px rgba(0,0,0,.5)',
          background: toast.kind === 'ok' ? 'linear-gradient(90deg, rgba(16,185,129,.95), rgba(5,150,105,.95))' : 'linear-gradient(90deg, rgba(239,68,68,.95), rgba(220,38,38,.95))',
          color: '#fff', fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 10
        }}>
          <Icon name={toast.kind === 'ok' ? 'check' : 'shield'} size={16} /> {toast.msg}
        </div>
      )}

      <header className="exam-ov-hero">
        <div className="exam-ov-hero__content">
          <span className="exam-ov-kicker">Command Center</span>
          <h1 className="exam-ov-hero__title">Exam Proctoring &amp; Class Results</h1>
          <p className="exam-ov-hero__subtitle">
            Unified premium workspace for live invigilation, proctoring audit trail, and clean class-wide result printing.
          </p>
          <div className="exam-ov-hero__meta">
            {examId && exam && (
              <>
                <div className="exam-ov-meta-pill">
                  <span className="exam-ov-meta-pill__label">Exam</span>
                  <span className="exam-ov-meta-pill__value">{exam.title}</span>
                </div>
                <div className="exam-ov-meta-pill">
                  <span className="exam-ov-meta-pill__label">Connection</span>
                  <span className="exam-ov-meta-pill__value">{online ? 'Real-time connected' : 'Reconnecting...'}</span>
                </div>
                {lastSync && <div className="exam-ov-meta-pill"><span className="exam-ov-meta-pill__label">Updated</span><span className="exam-ov-meta-pill__value">{lastSync.toLocaleTimeString()}</span></div>}
              </>
            )}
          </div>
        </div>
        <div className="exam-ov-actions">
          <Link to={`${base}/exams`} className="exam-ov-btn"><Icon name="arrowLeft" size={14} /> Back to Exams</Link>
          {examId && <button className="exam-ov-btn" onClick={fetchLive}><Icon name="refresh" size={14} /> Refresh Live</button>}
          {tab === 'print' && results.length > 0 && <button className="exam-ov-btn" onClick={handlePrint}><Icon name="fileText" size={14} /> Print Class Sheet</button>}
        </div>
      </header>

      <nav className="exam-ov-tabs">
        {examId && <button className={`exam-ov-tab ${tab === 'live' ? 'is-active' : ''}`} onClick={() => setTab('live')}><Icon name="activity" size={14} /> Live Proctoring</button>}
        <button className={`exam-ov-tab ${tab === 'print' ? 'is-active' : ''}`} onClick={() => setTab('print')}><Icon name="printer" size={14} /> Print Class Results</button>
      </nav>

      {tab === 'live' && examId && (
        <>
          <section className="exam-ov-stats">
            <article className="exam-ov-stat">
              <span className="exam-ov-stat__label">Total Sessions</span>
              <span className="exam-ov-stat__value">{counts.total}</span>
              <span className="exam-ov-stat__detail">Students assigned</span>
            </article>
            <article className="exam-ov-stat">
              <span className="exam-ov-stat__label">In Progress</span>
              <span className="exam-ov-stat__value" style={{ color: '#60a5fa' }}>{counts.inProgress}</span>
              <span className="exam-ov-stat__detail">Actively writing</span>
            </article>
            <article className="exam-ov-stat">
              <span className="exam-ov-stat__label">Submitted</span>
              <span className="exam-ov-stat__value" style={{ color: '#34d399' }}>{counts.submitted}</span>
              <span className="exam-ov-stat__detail">Completed</span>
            </article>
            <article className="exam-ov-stat">
              <span className="exam-ov-stat__label">With Violations</span>
              <span className="exam-ov-stat__value" style={{ color: counts.withViolations ? '#f87171' : 'var(--text-muted)' }}>{counts.withViolations}</span>
              <span className="exam-ov-stat__detail">Require review</span>
            </article>
          </section>

          <nav className="exam-ov-tabs">
            <button className={`exam-ov-tab ${proctorTab === 'board' ? 'is-active' : ''}`} onClick={() => setProctorTab('board')}><Icon name="users" size={14} /> Live Board</button>
            <button className={`exam-ov-tab ${proctorTab === 'timeline' ? 'is-active' : ''}`} onClick={() => { setProctorTab('timeline'); fetchTimeline(); }}><Icon name="fileText" size={14} /> Proctoring Timeline</button>
          </nav>

          <section className="exam-ov-panel">
            {proctorTab === 'timeline' ? (
              <TimelineView timeline={timeline} loading={timelineLoading} onRefresh={fetchTimeline} />
            ) : loading ? (
              <div className="spinner" />
            ) : board.length === 0 ? (
              <div className="exam-ov-empty">No students have started this exam yet. Scores update live as they answer.</div>
            ) : (
              <div className="exam-ov-table-wrap">
                <table className="exam-ov-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Status</th>
                      <th>Live Score</th>
                      <th>Answered</th>
                      <th>Elapsed</th>
                      <th>Calculator</th>
                      <th>Violations</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {board.map(row => {
                      const sev = severity(row);
                      return (
                        <tr key={row.sessionId} style={{ background: sev === 'danger' ? 'rgba(239,68,68,.08)' : sev === 'warn' ? 'rgba(245,158,11,.06)' : 'none' }}>
                          <td>
                            <div className="exam-ov-table__title">{row.studentName || row.studentId}</div>
                            <div className="exam-ov-table__sub">{row.studentId}{row.grade ? ` · Grade ${row.grade}` : ''}{row.section ? ` · Sec ${row.section}` : ''}</div>
                          </td>
                          <td>{row.status === 'in_progress' ? <span className="exam-ov-chip exam-ov-chip--green">LIVE</span> : <span className="exam-ov-chip exam-ov-chip--gray">Submitted</span>}</td>
                          <td>
                            {row.total > 0 ? (
                              <div>
                                <span style={{ fontWeight: 800, fontSize: 16, color: row.score >= 50 ? '#34d399' : '#f87171' }}>{row.score}%</span>
                                <span className="exam-ov-table__sub">  {row.earned}/{row.total} pts</span>
                              </div>
                            ) : <span className="exam-ov-table__sub">—</span>}
                          </td>
                          <td><span style={{ fontWeight: 600 }}>{row.answered}</span> / {row.total}</td>
                          <td className="exam-ov-table__sub">{row.elapsed || '—'}</td>
                          <td>
                            {row.calculatorUnlocked ? <span className="exam-ov-chip exam-ov-chip--amber">Unlocked ({row.calculatorUnlocks || 0})</span> : <span className="exam-ov-chip exam-ov-chip--gray">Locked</span>}
                          </td>
                          <td>
                            <span className={`exam-ov-chip ${row.cheatFlags > 3 ? 'exam-ov-chip--red' : row.cheatFlags > 0 ? 'exam-ov-chip--amber' : 'exam-ov-chip--green'}`}>
                              {row.cheatFlags || 0} {row.cheatFlags === 1 ? 'flag' : 'flags'}
                            </span>
                          </td>
                          <td><button className="exam-ov-btn" onClick={() => flagSession(row)}><Icon name="shield" size={14} /> Flag</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {tab === 'print' && (
        <>
          <section className="exam-ov-panel">
            <header className="exam-ov-panel__header">
              <div>
                <h2 className="exam-ov-panel__title">Generate Class Results Sheet</h2>
                <p className="exam-ov-panel__subtitle">Select exam, grade and section to create a clean printable report</p>
              </div>
            </header>
            <div style={{ padding: '20px 26px', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'end' }}>
              <div className="exam-ov-filter">
                <span className="exam-ov-filter__label">Exam</span>
                <select className="exam-ov-filter__select" value={selectedExam} onChange={e => setSelectedExam(e.target.value)}>
                  <option value="">Select Exam</option>
                  {exams.map(ex => <option key={ex._id} value={ex._id}>{ex.title}</option>)}
                </select>
              </div>
              <div className="exam-ov-filter">
                <span className="exam-ov-filter__label">Grade</span>
                <select className="exam-ov-filter__select" value={grade} onChange={e => { setGrade(e.target.value); setSection(''); }}>
                  <option value="">All Grades</option>
                  {grades.map(g => <option key={g} value={g}>Grade {g}</option>)}
                </select>
              </div>
              <div className="exam-ov-filter">
                <span className="exam-ov-filter__label">Section</span>
                <select className="exam-ov-filter__select" value={section} onChange={e => setSection(e.target.value)}>
                  <option value="">All Sections</option>
                  {sections.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <button className="exam-ov-btn" onClick={generate} disabled={printLoading || !selectedExam || !grade || !section}>
                <Icon name="search" size={14} /> {printLoading ? 'Generating...' : 'Generate Sheet'}
              </button>
            </div>
          </section>

          {results.length > 0 && (
            <section className="exam-ov-panel print-area" style={{ background: '#fff', color: '#111', border: 'none', boxShadow: 'none' }}>
              <div style={{ padding: '40px', textAlign: 'center' }}>
                <h2 style={{ color: '#111', fontSize: 28, fontWeight: 800, margin: 0 }}>{authSession?.school_name || 'EduOS'}</h2>
                <p style={{ color: '#444', fontSize: 16, marginTop: 8 }}>{examTitle} — Grade {grade} {section}</p>
                <p style={{ color: '#666', fontSize: 13, marginTop: 4 }}>Generated on {new Date().toLocaleDateString()}</p>
              </div>
              <div style={{ padding: '0 40px 40px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: '#f8f9fa' }}>
                      <th style={{ textAlign: 'left', padding: '12px 16px', border: '1px solid #dee2e6', color: '#111', fontSize: 13 }}>#</th>
                      <th style={{ textAlign: 'left', padding: '12px 16px', border: '1px solid #dee2e6', color: '#111', fontSize: 13 }}>Student Name</th>
                      <th style={{ textAlign: 'left', padding: '12px 16px', border: '1px solid #dee2e6', color: '#111', fontSize: 13 }}>Student ID</th>
                      <th style={{ textAlign: 'center', padding: '12px 16px', border: '1px solid #dee2e6', color: '#111', fontSize: 13 }}>Score (%)</th>
                      <th style={{ textAlign: 'center', padding: '12px 16px', border: '1px solid #dee2e6', color: '#111', fontSize: 13 }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r, i) => {
                      const st = students.find(s => s.studentId === r.student || s.studentId === r.studentId);
                      const pct = r.score != null ? Math.round(r.score) : (r.session?.score != null ? Math.round(r.session.score) : '—');
                      return (
                        <tr key={i}>
                          <td style={{ padding: '10px 16px', border: '1px solid #dee2e6', color: '#111' }}>{i + 1}</td>
                          <td style={{ padding: '10px 16px', border: '1px solid #dee2e6', color: '#111', fontWeight: 600 }}>{st ? `${st.firstName} ${st.lastName}` : r.studentName || r.name || '—'}</td>
                          <td style={{ padding: '10px 16px', border: '1px solid #dee2e6', color: '#111' }}>{r.student || r.studentId}</td>
                          <td style={{ padding: '10px 16px', border: '1px solid #dee2e6', color: '#111', textAlign: 'center', fontWeight: 700 }}>{pct}%</td>
                          <td style={{ padding: '10px 16px', border: '1px solid #dee2e6', color: '#111', textAlign: 'center' }}>{r.status || 'Submitted'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {results.length === 0 && !printLoading && selectedExam && grade && section && (
            <div className="exam-ov-panel"><div className="exam-ov-empty">No results found for this selection.</div></div>
          )}
        </>
      )}

      <style>{`
        @media print {
          .exam-ov-hero, .exam-ov-tabs, .exam-ov-actions, .no-print { display: none !important; }
          .exam-ov-page { gap: 0; }
          .exam-ov-panel { border: none !important; box-shadow: none !important; background: #fff !important; }
          .print-area { display: block !important; }
          body { background: #fff !important; }
        }
      `}</style>
    </div>
  );
}
