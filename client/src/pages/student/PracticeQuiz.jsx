import { useState, useEffect, useRef, useCallback } from 'react';
import api from '../../api';
import AssignedQuizzes from '../../components/student/AssignedQuizzes';
import '../pages.css';
import './practiceQuiz.css';

const DIFFICULTIES = [
  { value: 'easy', label: 'Easy', hint: 'Recall and recognition' },
  { value: 'medium', label: 'Medium', hint: 'Standard exam questions' },
  { value: 'hard', label: 'Hard', hint: 'Multi-step reasoning' }
];

const COUNTS = [3, 5, 8, 10, 15, 20];
const OPTION_KEYS = ['A', 'B', 'C', 'D'];
const OTHER_SUBJECT = '__other__';

function scoreColour(pct) {
  if (pct >= 80) return 'var(--success)';
  if (pct >= 50) return 'var(--amber)';
  return 'var(--danger)';
}

function verdict(pct) {
  if (pct >= 80) return 'Excellent — you have this topic down.';
  if (pct >= 50) return 'Good effort. Review the ones you missed.';
  return 'Worth another pass through this topic.';
}

export default function PracticeQuiz() {
  const [subjects, setSubjects] = useState([]);
  const [subject, setSubject] = useState('');
  const [customSubject, setCustomSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState('medium');
  const [count, setCount] = useState(5);

  const [aiStatus, setAiStatus] = useState(null);
  const [quizzes, setQuizzes] = useState([]);
  const [active, setActive] = useState(null);
  const [picks, setPicks] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('assigned');
  const pollRef = useRef(null);

  const effectiveSubject = subject === OTHER_SUBJECT ? customSubject.trim() : subject;

  const loadQuizzes = useCallback(async () => {
    try {
      const res = await api.get('/quiz');
      setQuizzes(res.data.quizzes || []);
    } catch { /* the list is not critical; generation still works */ }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await api.get('/quiz/subjects');
        setSubjects(res.data.subjects || []);
        // Preselect the student's first real subject so the form is one click shorter.
        if (res.data.subjects?.length) setSubject(res.data.subjects[0].name);
      } catch { /* free text still works */ }
      try {
        const res = await api.get('/quiz/status');
        setAiStatus(res.data);
      } catch { /* treated as unknown below */ }
    })();
    loadQuizzes();
  }, [loadQuizzes]);

  // Re-attach to a quiz that is still generating after a refresh or navigation,
  // then stop polling once it settles. Without this a student who switches tabs
  // mid-generation comes back to an empty screen.
  useEffect(() => {
    const generating = quizzes.find(q => q.status === 'generating');
    if (!generating) return;
    let cancelled = false;

    const tick = async () => {
      try {
        const res = await api.get(`/quiz/${generating._id}`);
        const quiz = res.data.quiz;
        if (cancelled) return;
        if (quiz.status === 'generating') return;
        if (pollRef.current) clearInterval(pollRef.current);
        pollRef.current = null;
        setActive(quiz);
        setPicks({});
        loadQuizzes();
      } catch { /* keep polling; a blip should not cancel generation */ }
    };

    pollRef.current = setInterval(tick, 2000);
    return () => {
      cancelled = true;
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = null;
    };
  }, [quizzes, loadQuizzes]);

  const generate = async () => {
    setError('');
    if (!effectiveSubject) { setError('Please choose or type a subject.'); return; }
    if (!topic.trim()) { setError('Please enter the topic you want to be quizzed on.'); return; }

    setBusy(true);
    try {
      const res = await api.post('/quiz/generate', {
        subject: effectiveSubject,
        topic: topic.trim(),
        difficulty,
        count: Number(count)
      });
      setTopic('');
      await loadQuizzes();
      // The placeholder row keeps the history list honest while the model works.
      setActive({
        _id: res.data.quizId,
        subject: effectiveSubject,
        topic: topic.trim(),
        difficulty,
        status: 'generating',
        questions: []
      });
      setPicks({});
    } catch (e) {
      setError(e.response?.data?.error || 'Could not start the quiz. Please try again.');
    }
    setBusy(false);
  };

  const openQuiz = async (id) => {
    setError('');
    try {
      const res = await api.get(`/quiz/${id}`);
      setActive(res.data.quiz);
      setPicks({});
    } catch (e) {
      setError(e.response?.data?.error || 'Could not open that quiz.');
    }
  };

  const pick = (questionId, index) => {
    // Locked once submitted: changing an answer after grading would leave the
    // screen showing a result that no longer matches what is stored.
    if (active?.status === 'completed') return;
    setPicks(prev => ({ ...prev, [questionId]: index }));
  };

  const submit = async () => {
    if (!active) return;
    const answers = (active.questions || []).map(q => ({
      questionId: q._id,
      selectedIndex: picks[q._id] ?? null
    }));
    setBusy(true);
    try {
      const res = await api.post(`/quiz/${active._id}/submit`, { answers });
      setActive(res.data.quiz);
      loadQuizzes();
    } catch (e) {
      setError(e.response?.data?.error || 'Could not submit your answers.');
    }
    setBusy(false);
  };

  const removeQuiz = async (id) => {
    if (!window.confirm('Delete this quiz and your result? This cannot be undone.')) return;
    try {
      await api.delete(`/quiz/${id}`);
      setQuizzes(prev => prev.filter(q => q._id !== id));
      if (active?._id === id) setActive(null);
    } catch { /* leave the row; the next refresh will reconcile */ }
  };

  const answered = active ? (active.questions || []).filter(q => picks[q._id] !== undefined).length : 0;
  const aiOffline = aiStatus && (!aiStatus.online || !aiStatus.hasModel);

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>Practice Quiz</h2>
        {tab === 'self' && aiStatus && (
          <span style={{ fontSize: 12, color: aiOffline ? 'var(--amber)' : 'var(--success)' }}>
            {aiOffline ? aiStatus.message : `BnexusAI ready — ${aiStatus.provider} / ${aiStatus.model}`}
          </span>
        )}
      </div>

      <div className="flex gap-2" style={{ marginBottom: 16 }}>
        <button className={`btn btn-sm ${tab === 'assigned' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('assigned')}>Assigned to me</button>
        <button className={`btn btn-sm ${tab === 'self' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('self')}>Self-test with AI</button>
      </div>

      {tab === 'assigned' ? <AssignedQuizzes /> : (<>

      <div className="glass panel" style={{ marginBottom: 16 }}>
        <div className="panel-title">Generate a Quiz</div>
        <div className="pq-form-grid">
          <div className="pq-field">
            <label htmlFor="pq-subject">Subject</label>
            <select id="pq-subject" value={subject} onChange={e => setSubject(e.target.value)}>
              {subjects.length === 0 && <option value="">Select a subject</option>}
              {subjects.map(s => (
                <option key={s._id || s.name} value={s.name}>{s.name}</option>
              ))}
              <option value={OTHER_SUBJECT}>Other (type it myself)</option>
            </select>
            {subject === OTHER_SUBJECT && (
              <input
                value={customSubject}
                onChange={e => setCustomSubject(e.target.value)}
                placeholder="e.g. Biology"
                style={{ marginTop: 8 }}
                maxLength={60}
              />
            )}
          </div>

          <div className="pq-field">
            <label htmlFor="pq-topic">Topic</label>
            <input
              id="pq-topic"
              value={topic}
              onChange={e => setTopic(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') generate(); }}
              placeholder="e.g. Photosynthesis"
              maxLength={120}
            />
            <div className="pq-hint">Tell the AI exactly what to quiz you on.</div>
          </div>

          <div className="pq-field">
            <label htmlFor="pq-difficulty">Difficulty</label>
            <select id="pq-difficulty" value={difficulty} onChange={e => setDifficulty(e.target.value)}>
              {DIFFICULTIES.map(d => (
                <option key={d.value} value={d.value}>{d.label}</option>
              ))}
            </select>
            <div className="pq-hint">
              {DIFFICULTIES.find(d => d.value === difficulty)?.hint}
            </div>
          </div>

          <div className="pq-field">
            <label htmlFor="pq-count">Questions</label>
            <select id="pq-count" value={count} onChange={e => setCount(Number(e.target.value))}>
              {COUNTS.map(c => (
                <option key={c} value={c}>{c} questions</option>
              ))}
            </select>
            <div className="pq-hint">Up to 20. Bigger quizzes take longer.</div>
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <button className="btn btn-primary" onClick={generate} disabled={busy || !!aiOffline}>
            {busy ? 'Working...' : 'Generate Quiz'}
          </button>
        </div>

        {error && <div className="error-text" style={{ marginTop: 10 }}>{error}</div>}
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10 }}>
          Practice only — a quiz here is never graded into your marks. Generation keeps running if
          you leave this page.
        </p>
      </div>

      {quizzes.length > 0 && (
        <div className="glass panel" style={{ marginBottom: 16 }}>
          <div className="panel-title">Your Quizzes ({quizzes.length})</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {quizzes.map(q => (
              <div
                key={q._id}
                style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: 10,
                  border: '1px solid var(--card-border)', borderRadius: 10,
                  background: q._id === active?._id ? 'var(--tint-blue)' : 'transparent'
                }}
              >
                <button
                  onClick={() => openQuiz(q._id)}
                  style={{ flex: 1, textAlign: 'left', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}
                >
                  <div style={{ fontWeight: 600, fontSize: 13 }}>
                    {q.subject} — {q.topic}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {new Date(q.createdAt).toLocaleString()} • {q.questionCount} questions • {q.difficulty}
                  </div>
                </button>
                {q.status === 'generating' && (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--amber)' }}>
                    <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2, margin: 0 }} /> Generating…
                  </span>
                )}
                {q.status === 'failed' && <span style={{ fontSize: 12, color: 'var(--danger)' }}>Failed</span>}
                {q.status === 'ready' && (
                  <button className="btn btn-primary btn-sm" onClick={() => openQuiz(q._id)}>Take it</button>
                )}
                {q.status === 'completed' && (
                  <span style={{ fontSize: 13, fontWeight: 700, color: scoreColour(q.percentage) }}>
                    {q.percentage}%
                  </span>
                )}
                <button className="btn btn-danger btn-sm" onClick={() => removeQuiz(q._id)}>Delete</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="glass panel">
        <div className="panel-title">
          {active ? `${active.subject} — ${active.topic}` : 'No quiz open'}
        </div>

        {!active && (
          <div className="empty">
            Fill in the form above to have BnexusAI write a quiz on any topic, then test yourself.
          </div>
        )}

        {active && active.status === 'generating' && (
          <div>
            <div className="spinner" />
            <p style={{ fontSize: 13, color: 'var(--text-muted)', textAlign: 'center' }}>
              BnexusAI is writing {active.questionCount || count} questions about &ldquo;{active.topic}&rdquo;.
              This keeps running even if you leave the page.
            </p>
          </div>
        )}

        {active && active.status === 'failed' && (
          <div className="error-text">{active.error || 'Generation failed. Please try again.'}</div>
        )}

        {active && active.status === 'ready' && (
          <>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 14 }}>
              {active.questions.length} question{active.questions.length === 1 ? '' : 's'} • answered {answered}/{active.questions.length}
            </p>
            {(active.questions || []).map((q, qi) => (
              <div key={q._id} className="pq-question">
                <div className="pq-question-text">{qi + 1}. {q.questionText}</div>
                {(q.options || []).map((opt, oi) => (
                  <button
                    key={oi}
                    className={`pq-option${picks[q._id] === oi ? ' is-selected' : ''}`}
                    onClick={() => pick(q._id, oi)}
                  >
                    <span className="pq-option-key">{OPTION_KEYS[oi]}</span>
                    <span>{opt}</span>
                  </button>
                ))}
              </div>
            ))}
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <button className="btn btn-primary" onClick={submit} disabled={busy}>
                {busy ? 'Grading...' : 'Submit answers'}
              </button>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Unanswered questions count as wrong.
              </span>
            </div>
          </>
        )}

        {active && active.status === 'completed' && (
          <>
            <div style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap', marginBottom: 20 }}>
              <div
                className="pq-score-ring"
                style={{
                  color: scoreColour(active.percentage),
                  background: `color-mix(in srgb, ${scoreColour(active.percentage)} 16%, transparent)`,
                  border: `2px solid ${scoreColour(active.percentage)}`
                }}
              >
                {active.percentage}%
              </div>
              <div>
                <div className="pq-verdict">{verdict(active.percentage)}</div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  {active.score} of {active.totalPoints} points
                  {active.completedAt ? ` • ${new Date(active.completedAt).toLocaleString()}` : ''}
                </div>
              </div>
            </div>

            {(active.questions || []).map((q, qi) => {
              const answer = (active.answers || []).find(a => a.questionId === q._id);
              return (
                <div key={q._id} className="pq-question">
                  <div className="pq-question-text">{qi + 1}. {q.questionText}</div>
                  {(q.options || []).map((opt, oi) => {
                    // Mark the right answer, and the wrong one only when it was
                    // actually picked — otherwise every distractor would look
                    // like a mistake the student made.
                    const isPicked = answer?.selectedIndex === oi;
                    const isRight = oi === q.correctIndex;
                    const cls = isRight ? ' is-correct' : (isPicked ? ' is-wrong' : '');
                    return (
                      <div key={oi} className={`pq-option${cls}`}>
                        <span className="pq-option-key">{OPTION_KEYS[oi]}</span>
                        <span>
                          {opt}
                          {isRight && <strong style={{ marginLeft: 6 }}>Correct answer</strong>}
                          {isPicked && !isRight && <strong style={{ marginLeft: 6 }}>Your answer</strong>}
                        </span>
                      </div>
                    );
                  })}
                  {q.explanation && (
                    <div className="pq-explanation">
                      <strong>Why:</strong> {q.explanation}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}

        {error && <div className="error-text" style={{ marginTop: 12 }}>{error}</div>}
      </div>
      </>)}
    </div>
  );
}
