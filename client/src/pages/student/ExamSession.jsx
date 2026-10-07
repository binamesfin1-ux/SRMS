import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api, { WS_URL } from '../../api';
import { useAuth } from '../../context/AuthContext';
import ExamCalculator from '../../components/ExamCalculator';
import CalculatorUnlock from '../../components/CalculatorUnlock';
import '../pages.css';

export default function ExamSession() {
  const { examId } = useParams();
  const navigate = useNavigate();
  const { session: authSession } = useAuth();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [answers, setAnswers] = useState({});
  const [remaining, setRemaining] = useState(0);
  const [syncStatus, setSyncStatus] = useState('synced');
  const [showViolation, setShowViolation] = useState(false);
  const [violationCount, setViolationCount] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  // Calculator state mirrors what the server reported for this exam. The panel
  // renders only while `calculatorOpen` is true, which is set exclusively by a
  // successful unlock response — so hiding it never depends on the network.
  const [calculator, setCalculator] = useState(null);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  // Exam-entry gate. New exams are password protected: the GET /session read
  // refuses to open a paper until its start password (told to the class at the
  // exam center) has been verified, so until then no session exists, no timer
  // runs and no WebSocket/proctoring listeners attach.
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [entryPassword, setEntryPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [starting, setStarting] = useState(false);

  const wsRef = useRef(null);
  const timerRef = useRef(null);
  const syncTimerRef = useRef(null);
  const syncCounterRef = useRef(0);
  const lastSyncRef = useRef(0);
  const sessionDataRef = useRef(null);
  const idleTimerRef = useRef(null);
  const idleCheckRef = useRef(null);

  const SESSION_MAX = 10;

  const sendWS = useCallback((type, payload) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type, ...payload }));
    }
  }, []);

  const recordViolation = useCallback((reason) => {
    setViolationCount((prev) => {
      const next = prev + 1;
      sendWS('exam_event', { sessionId: sessionDataRef.current?.session?._id, event: reason });
      if (next >= SESSION_MAX) {
        handleSubmit(true);
      }
      return next;
    });
    setShowViolation(true);
    setTimeout(() => setShowViolation(false), 3000);
  }, [sendWS]);

  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    if (idleCheckRef.current) clearInterval(idleCheckRef.current);
    idleTimerRef.current = setTimeout(() => {
      let idleSec = 0;
      idleCheckRef.current = setInterval(() => {
        idleSec += 30;
        if (idleSec >= 180) {
          recordViolation('idle');
          clearInterval(idleCheckRef.current);
        }
      }, 30000);
    }, 180000);
  }, [recordViolation]);

  const handleInteract = useCallback(() => {
    resetIdleTimer();
  }, [resetIdleTimer]);

  // Lift a session response (resumed or freshly started) into component state.
  // Shared by the initial GET and the POST /start flow so both paths land a
  // student in exactly the same place.
  const adoptSession = (d) => {
    setData(d);
    setRemaining(d.remainingSeconds || 0);
    const saved = {};
    if (d.savedAnswers) {
      Object.entries(d.savedAnswers).forEach(([qid, val]) => { saved[qid] = val; });
    }
    setAnswers(saved);
    sessionDataRef.current = d;
    // Adopt the server's view of the calculator. A reload mid-exam should
    // come back with the panel still open if the student had unlocked it.
    if (d.calculator) {
      setCalculator(d.calculator);
      setCalculatorOpen(!!d.calculator.unlocked);
    }
  };

  useEffect(() => {
    api.get(`/exams/${examId}/session`)
      .then((res) => {
        const d = res.data;
        if (d.needsPassword) {
          setPasswordRequired(true);
          return;
        }
        adoptSession(d);
      })
      .catch(() => {
        navigate('/student/exams');
      })
      .finally(() => setLoading(false));
  }, [examId]);

  const handleStart = async (e) => {
    e.preventDefault();
    if (!entryPassword.trim()) { setPasswordError('Enter the exam password.'); return; }
    setStarting(true);
    setPasswordError('');
    try {
      const res = await api.post(`/exams/${examId}/start`, { password: entryPassword.trim() });
      setPasswordRequired(false);
      setEntryPassword('');
      adoptSession(res.data);
    } catch (err) {
      setPasswordError(err?.response?.data?.error || 'Could not start the exam. Try again.');
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => {
    if (!data) return;
    const token = localStorage.getItem('token') || authSession?.token || '';
    const ws = new WebSocket(`${WS_URL}?token=${token}&portal=student`);
    wsRef.current = ws;

    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === 'exam_timer_sync' && msg.remainingSeconds != null) {
          setRemaining(msg.remainingSeconds);
        } else if (msg.type === 'exam_ended') {
          alert('This exam has ended.');
          handleSubmit(true);
        } else if (msg.type === 'exam_extended') {
          setRemaining((prev) => prev + (msg.addSeconds || 0));
        } else if (msg.type === 'exam_force_submit') {
          handleSubmit(true);
        }
      } catch {}
    };

    ws.onerror = () => {};
    ws.onclose = () => {};

    return () => {
      try { ws.close(); } catch {}
    };
  }, [data, authSession]);

  useEffect(() => {
    if (!data || submitted) return;
    timerRef.current = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          handleSubmit(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [data, submitted]);

  useEffect(() => {
    if (!data || submitted) return;
    syncTimerRef.current = setInterval(() => {
      const now = Date.now();
      if (now - lastSyncRef.current < 5000) return;
      lastSyncRef.current = now;
      syncCounterRef.current++;
      const sid = sessionDataRef.current?.session?._id;
      if (sid) {
        setSyncStatus('syncing');
        api.post('/exams/sync', {
          sessionId: sid,
          elapsedSeconds: syncCounterRef.current,
          answers
        }).then(() => {
          setSyncStatus('synced');
        }).catch(() => {
          setSyncStatus('error');
        });
      }
    }, 5000);
    return () => clearInterval(syncTimerRef.current);
  }, [data, answers, submitted]);

  useEffect(() => {
    if (!data || submitted) return;
    const onVis = () => {
      if (document.hidden) recordViolation('tab_switch');
    };
    const onBlur = () => recordViolation('blur');
    const onCopy = (e) => { e.preventDefault(); recordViolation('copy'); };
    const onCut = (e) => { e.preventDefault(); recordViolation('cut'); };
    const onPaste = (e) => { e.preventDefault(); recordViolation('paste'); };
    const onCtx = (e) => e.preventDefault();

    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', onBlur);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    document.addEventListener('contextmenu', onCtx);
    document.addEventListener('mousemove', handleInteract);
    document.addEventListener('keydown', handleInteract);
    document.addEventListener('click', handleInteract);

    resetIdleTimer();

    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('contextmenu', onCtx);
      document.removeEventListener('mousemove', handleInteract);
      document.removeEventListener('keydown', handleInteract);
      document.removeEventListener('click', handleInteract);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      if (idleCheckRef.current) clearInterval(idleCheckRef.current);
    };
  }, [data, submitted, recordViolation, resetIdleTimer, handleInteract]);

  const handleSubmit = async (auto = false) => {
    if (submitted) return;
    if (!auto) {
      const total = data?.questions?.length || 0;
      const answered = Object.keys(answers).length;
      if (!window.confirm(`Submit exam?\n\nAnswered: ${answered}/${total}\nUnanswered: ${total - answered}`)) {
        return;
      }
    }
    setSubmitted(true);
    clearInterval(timerRef.current);
    clearInterval(syncTimerRef.current);
    const sid = sessionDataRef.current?.session?._id;
    try {
      if (sid) {
        await api.post('/exams/sync', { sessionId: sid, elapsedSeconds: syncCounterRef.current, answers });
        await api.post('/exams/submit', { sessionId: sid });
      }
      navigate(`/student/exam-result/${sid}`);
    } catch {
      navigate('/student/exams');
    }
  };

  if (loading) return <div className="page"><div className="spinner" /></div>;
  if (passwordRequired) return (
    <div className="page fade-in" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '70vh' }}>
      <div className="glass card" style={{ maxWidth: 460, width: '100%', padding: 28 }}>
        <div style={{ fontSize: 40, marginBottom: 8 }}>🔐</div>
        <h2 style={{ fontFamily: 'Outfit', fontSize: 20, fontWeight: 800, marginBottom: 6 }}>Enter Exam Password</h2>
        <p className="text-muted" style={{ fontSize: 13, marginBottom: 18 }}>
          This exam is protected. Your exam center gave you the password — without it the paper will not open.
        </p>
        <form onSubmit={handleStart} noValidate>
          <input
            type="password"
            className="form-control"
            placeholder="Exam password"
            value={entryPassword}
            onChange={(e) => { setEntryPassword(e.target.value); setPasswordError(''); }}
            autoFocus
          />
          {passwordError && (
            <div style={{ color: 'var(--danger)', fontSize: 13, marginTop: 10 }}>{passwordError}</div>
          )}
          <div className="flex justify-between items-center gap-3" style={{ marginTop: 18 }}>
            <Link to="/student/exams" className="btn btn-ghost btn-sm">Back to exams</Link>
            <button type="submit" className="btn btn-primary btn-sm" disabled={starting}>
              {starting ? 'Starting…' : 'Start Exam'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
  if (!data) return <div className="page"><div className="empty">Failed to load exam session.</div></div>;

  const { exam, questions } = data;
  const answeredCount = Object.keys(answers).length;
  const totalQ = questions?.length || 0;
  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  const timePulse = remaining <= 300;

  return (
    <div className="page" style={{ position: 'relative', minHeight: '100vh' }}>
      {showViolation && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          background: 'rgba(239,68,68,.92)', display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', color: '#fff'
        }}>
          <div style={{ fontSize: 48, fontWeight: 800, marginBottom: 12 }}>VIOLATION DETECTED</div>
          <div style={{ fontSize: 20, marginBottom: 20 }}>Warning {violationCount} of {SESSION_MAX}</div>
          <button className="btn btn-outline" style={{ borderColor: '#fff', color: '#fff' }} onClick={() => setShowViolation(false)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="glass" style={{
        position: 'sticky', top: 0, zIndex: 100, padding: '14px 20px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        marginBottom: 20, flexWrap: 'wrap', gap: 10
      }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{exam?.title}</div>
          <div className="text-muted" style={{ fontSize: 12 }}>Session #{(data.session?._id || '').slice(-6)} — Proctored</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{
            fontFamily: 'monospace', fontSize: 28, fontWeight: 800,
            color: timePulse ? 'var(--danger)' : 'var(--text-main)',
            animation: timePulse ? 'pulse 1s ease-in-out infinite' : 'none',
            minWidth: 90, textAlign: 'center'
          }}>
            {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
          </div>
          <div style={{ fontSize: 11, color: syncStatus === 'syncing' ? 'var(--amber)' : syncStatus === 'synced' ? 'var(--accent)' : 'var(--danger)' }}>
            {syncStatus === 'syncing' ? 'syncing...' : 'server synced'}
          </div>
          {violationCount > 0 && (
            <div style={{ background: 'var(--danger)', borderRadius: 8, padding: '3px 10px', fontSize: 12, fontWeight: 700 }}>
              {violationCount} {violationCount === 1 ? 'Violation' : 'Violations'}
            </div>
          )}
        </div>
      </div>

      <div style={{
        background: 'rgba(239,68,68,.1)', border: '1px solid rgba(239,68,68,.3)',
        borderRadius: 10, padding: '10px 16px', marginBottom: 20, fontSize: 13,
        color: 'var(--danger)', fontWeight: 500
      }}>
        Strict Proctoring Active. Tab-switching, window minimization, copy/paste, and prolonged idle are monitored.
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {questions?.map((q, idx) => (
          <div key={q.id || idx} className="glass card">
            <div className="flex items-center gap-3 mb-3">
              <div style={{
                width: 36, height: 36, borderRadius: '50%', background: 'linear-gradient(135deg, var(--secondary), var(--primary))',
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 14, flexShrink: 0
              }}>
                {idx + 1}
              </div>
              <div style={{ fontWeight: 600, fontSize: 15, flex: 1 }}>{q.questionText}</div>
              <span className="tag tag-blue">{q.points} {q.points === 1 ? 'pt' : 'pts'}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(q.options || []).map((opt, oi) => {
                const letter = String.fromCharCode(65 + oi);
                const selected = answers[q.id] === oi;
                return (
                  <label key={oi} style={{
                    display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px',
                    borderRadius: 10, cursor: 'pointer', fontSize: 14,
                    background: selected ? 'rgba(59,130,246,.15)' : 'rgba(255,255,255,.03)',
                    border: `1px solid ${selected ? 'var(--primary)' : 'var(--card-border)'}`,
                    transition: 'all .15s'
                  }}>
                    <input
                      type="radio"
                      name={`q_${q.id}`}
                      checked={selected}
                      onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: oi }))}
                      style={{ display: 'none' }}
                    />
                    <div style={{
                      width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                      border: `2px solid ${selected ? 'var(--primary)' : 'var(--text-muted)'}`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontWeight: 700, fontSize: 13, color: selected ? 'var(--primary)' : 'var(--text-muted)',
                      background: selected ? 'rgba(59,130,246,.1)' : 'transparent'
                    }}>
                      {letter}
                    </div>
                    <span style={{ color: selected ? 'var(--text-main)' : 'var(--text-muted)' }}>{opt}</span>
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Calculator. Shown only when the exam's creator enabled it, and opened
          only after the server verified this exam's password. */}
      {calculator?.enabled && (
        calculatorOpen ? (
          <ExamCalculator
            sessionId={data.session?._id}
            onLock={() => setCalculatorOpen(false)}
          />
        ) : (
          <CalculatorUnlock
            sessionId={data.session?._id}
            enabled={calculator.enabled}
            lockedOut={calculator.lockedOut}
            attemptsLeft={calculator.attemptsLeft}
            onUnlocked={() => setCalculatorOpen(true)}
          />
        )
      )}

      <div className="glass" style={{
        position: 'fixed', bottom: 20, right: calculator?.enabled ? (calculatorOpen ? 368 : 320) : 20,
        zIndex: 100, padding: '12px 20px',
        borderRadius: 12, display: 'flex', alignItems: 'center', gap: 16,
        transition: 'right .2s'
      }}>
        <div style={{ fontSize: 13 }}>
          <span className="text-muted">Answered: </span>
          <span style={{ fontWeight: 700, color: answeredCount === totalQ ? 'var(--accent)' : 'var(--text-main)' }}>
            {answeredCount}/{totalQ}
          </span>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => handleSubmit(false)}>
          Submit Exam
        </button>
      </div>

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
      `}</style>
    </div>
  );
}
