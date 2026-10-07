import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import api, { WS_URL } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { usePortalBase } from '../../utils/portal';
import '../pages.css';

const EVENT_LABELS = {
  blur: 'Window blur',
  tab_switch: 'Tab switched',
  copy_paste: 'Copy/paste',
  idle: 'Prolonged idle',
  app_switch: 'Opened another app',
  admin_flag: 'Flagged by invigilator'
};

function EType({ type }) {
  const m = {
    tab_switch: ['rgba(245,158,11,.25)', 'var(--amber)'],
    app_switch: ['rgba(239,68,68,.25)', 'var(--danger)'],
    blur: ['rgba(239,68,68,.25)', 'var(--danger)'],
    copy_paste: ['rgba(239,68,68,.25)', 'var(--danger)'],
    idle: ['rgba(168,85,247,.25)', '#a855f7'],
    admin_flag: ['rgba(59,130,246,.2)', 'var(--primary)']
  };
  const [bg, fg] = m[type] || ['rgba(148,163,184,.2)', 'var(--text-muted)'];
  return <span className="tag" style={{ background: bg, color: fg }}>{EVENT_LABELS[type] || type}</span>;
}

export default function ExamLive() {
  const { examId } = useParams();
  const { session: authSession } = useAuth();
  const base = usePortalBase();
  const [exam, setExam] = useState(null);
  const [board, setBoard] = useState([]);
  const [counts, setCounts] = useState({ total: 0, inProgress: 0, submitted: 0, withViolations: 0 });
  const [loading, setLoading] = useState(true);
  const [lastSync, setLastSync] = useState(null);
  const [toast, setToast] = useState(null);
  const [online, setOnline] = useState(false);

  const wsRef = useRef(null);
  const toastTimer = useRef(null);
  // Read inside fetchLive without making it a dependency, so the socket is
  // never rebuilt just because the exam data landed.
  const examLoaded = useRef(false);

  // Memoized: it was a plain function, so a new identity on every render put
  // it in the WebSocket effect's dependency list. The 4s poll calls
  // setLastSync, which re-rendered, which tore down and re-created the socket
  // roughly every four seconds.
  const showToast = useCallback((msg, kind = 'alert') => {
    setToast({ msg, kind });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  }, []);

  const fetchLive = useCallback(() => {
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
    fetchLive();
    const iv = setInterval(fetchLive, 4000);
    return () => clearInterval(iv);
  }, [fetchLive]);

  // Realtime push: cheat alerts arrive instantly (no page refresh needed).
  useEffect(() => {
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
            `${msg.studentId} — ${EVENT_LABELS[msg.event] || msg.event} (violation #${msg.flags}${msg.score != null ? ' · score ' + msg.score + '%' : ''})`,
            'alert'
          );
          fetchLive();
        } else if (msg.type === 'exam_live_update' && msg.examId === examId) {
          fetchLive();
        }
      } catch  {}
    };
    return () => { try { ws.close(); } catch  {} };
    // authSession is intentionally read once via a ref-like snapshot below to
    // keep the socket stable for the lifetime of the exam view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId, fetchLive, showToast]);

  const flagSession = async (row) => {
    if (!window.confirm(`Flag ${row.studentName || row.studentId} for a live-displayed violation?`)) return;
    try {
      await api.post(`/admin/exams/${examId}/live/flag`, { sessionId: row.sessionId, event: 'admin_flag' });
      showToast(`Flagged ${row.studentName || row.studentId} — discipline evidence added`, 'ok');
      fetchLive();
    } catch (e) {
      alert(e.response?.data?.error || 'Failed to flag.');
    }
  };

  if (loading) return <div className="page"><div className="spinner" /></div>;
  if (exam?.notFound) return <div className="page"><div className="empty">Exam not found.</div></div>;
  if (!exam) return <div className="page"><div className="empty">Failed to load live monitor.</div></div>;

  const severity = row => row.cheatFlags === 0 ? 'ok' : row.cheatFlags <= 3 ? 'warn' : 'danger';

  return (
    <div className="page">
      {toast && (
        <div style={{
          position: 'fixed', top: 18, right: 18, zIndex: 9999, maxWidth: 360,
          padding: '14px 18px', borderRadius: 12, boxShadow: '0 10px 30px rgba(0,0,0,.4)',
          background: toast.kind === 'ok' ? 'rgba(16,185,129,.95)' : 'rgba(239,68,68,.95)',
          color: '#fff', fontSize: 13, fontWeight: 600, fontFamily: 'Outfit'
        }}>
          {toast.msg}
        </div>
      )}

      <div className="flex items-center gap-3 mb-1">
        <Link to={`${base}/exams`} className="btn btn-sm btn-ghost">← Exams</Link>
        <h1 className="page-title" style={{ margin: 0, flex: 1 }}>Live Monitor</h1>
        <span className="tag" style={{ background: online ? 'rgba(16,185,129,.15)' : 'rgba(148,163,184,.2)', color: online ? '#10b981' : 'var(--text-muted)' }}>
          {online ? '● Real-time connected' : '○ Reconnecting…'}
        </span>
      </div>
      <div className="text-muted" style={{ fontSize: 13, marginBottom: 18 }}>
        {exam.title} · Grade {exam.gradeLevel} · {exam.durationMinutes} min · Status: {exam.status}
        {lastSync && <span> · updated {lastSync.toLocaleTimeString()}</span>}
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14, marginBottom: 20 }}>
        <div className="glass stat-card"><div className="stat-value">{counts.total}</div><div className="stat-label">Total Sessions</div></div>
        <div className="glass stat-card"><div className="stat-value" style={{ color: 'var(--primary)' }}>{counts.inProgress}</div><div className="stat-label">In Progress</div></div>
        <div className="glass stat-card"><div className="stat-value" style={{ color: 'var(--accent)' }}>{counts.submitted}</div><div className="stat-label">Submitted</div></div>
        <div className="glass stat-card"><div className="stat-value" style={{ color: counts.withViolations ? 'var(--danger)' : 'var(--text-muted)' }}>{counts.withViolations}</div><div className="stat-label">With Violations</div></div>
      </div>

      <div className="glass panel">
        {board.length === 0 ? (
          <div className="empty">No students have started this exam yet. Scores update live as they answer.</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Status</th>
                  <th>Live Score</th>
                  <th>Answered</th>
                  <th>Elapsed</th>
                  <th>Calculator</th>
                  <th>Violations</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {board.map(row => {
                  const sev = severity(row);
                  return (
                  <tr key={row.sessionId} style={{ background: sev === 'danger' ? 'rgba(239,68,68,.07)' : sev === 'warn' ? 'rgba(245,158,11,.05)' : 'none' }}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{row.studentName || row.studentId}</div>
                      <div className="text-muted" style={{ fontSize: 11 }}>{row.studentId}{row.grade ? ` · Grade ${row.grade}` : ''}{row.section ? ` · Sec ${row.section}` : ''}</div>
                    </td>
                    <td>{row.status === 'in_progress' ? <span className="tag tag-green">LIVE</span> : <span className="tag">Final</span>}</td>
                    <td>
                      {row.total > 0 ? (
                        <div>
                          <span style={{ fontWeight: 800, fontSize: 16, color: row.score >= 50 ? 'var(--accent)' : 'var(--danger)' }}>{row.score}%</span>
                          <span className="text-muted" style={{ fontSize: 11 }}>  {row.earned}/{row.total} pts</span>
                        </div>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td>{row.answered}/{row.totalQuestions}</td>
                    <td>{row.status === 'in_progress' ? `${Math.floor(row.activeElapsedSeconds / 60)}m ${row.activeElapsedSeconds % 60}s` : '—'}</td>
                    {/* Informational only. Opening the calculator is allowed
                        when the creator enabled it, so this is not a violation
                        and is deliberately kept out of the Violations column. */}
                    <td>
                      {row.calculatorUnlocks > 0 ? (
                        <span
                          className="tag tag-blue"
                          title={row.calculatorUnlocked ? 'Calculator currently open' : 'Calculator was opened earlier'}
                        >
                          {row.calculatorUnlocked ? '🔓 Open' : 'Used'} · {row.calculatorUnlocks}
                        </span>
                      ) : exam.calculatorEnabled ? (
                        <span className="text-muted" style={{ fontSize: 12 }}>Not used</span>
                      ) : (
                        <span className="text-muted" style={{ fontSize: 12 }}>Off</span>
                      )}
                    </td>
                    <td>
                      {row.cheatFlags > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <span className="tag tag-red" style={{ fontWeight: 700 }}>{row.cheatFlags} {row.cheatFlags === 1 ? 'violation' : 'violations'}</span>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', maxWidth: 220 }}>
                            {(row.cheatEvents || []).slice().reverse().slice(0, 3).map((ev, i) => (
                              <EType key={i} type={ev.type} />
                            ))}
                          </div>
                        </div>
                      ) : (
                        <span className="text-muted" style={{ color: '#10b981' }}>Clean</span>
                      )}
                    </td>
                    <td>
                      {row.status === 'in_progress' && (
                        <button className="btn btn-sm btn-outline" style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }} onClick={() => flagSession(row)}>Flag</button>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
