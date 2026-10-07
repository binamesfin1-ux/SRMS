import { useState, useEffect, useCallback } from 'react';
import api from '../../api';
import '../../pages/pages.css';
import '../../pages/student/practiceQuiz.css';

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F'];

function scoreColour(pct) {
  if (pct >= 80) return 'var(--success)';
  if (pct >= 50) return 'var(--amber)';
  return 'var(--danger)';
}

// The quizzes a teacher assigned to this student's grade/section. A separate
// surface from the self-test: here the teacher owns the questions and there is
// one attempt per quiz.
export default function AssignedQuizzes() {
  const [quizzes, setQuizzes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [picks, setPicks] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/quiz/assigned');
      setQuizzes(res.data.quizzes || []);
    } catch {
      setQuizzes([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const open = async (id) => {
    setError('');
    setPicks({});
    try {
      const res = await api.get(`/quiz/assigned/${id}`);
      setActive(res.data.quiz);
      setAttempt(res.data.attempt);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not open that quiz.');
    }
  };

  const pick = (questionId, index) => {
    if (attempt) return;
    setPicks(prev => ({ ...prev, [questionId]: index }));
  };

  const submit = async () => {
    if (!active) return;
    const answers = (active.questions || []).map(q => ({ questionId: q._id, selectedIndex: picks[q._id] ?? null }));
    setBusy(true);
    setError('');
    try {
      const res = await api.post(`/quiz/assigned/${active._id}/submit`, { answers });
      setActive(res.data.quiz);
      setAttempt(res.data.attempt);
      load();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not submit your answers.');
    }
    setBusy(false);
  };

  const answered = active ? (active.questions || []).filter(q => picks[q._id] !== undefined).length : 0;

  return (
    <div>
      <div className="glass panel" style={{ marginBottom: 16 }}>
        <div className="panel-title">Assigned to your class ({quizzes.length})</div>
        {loading ? (
          <div className="spinner" />
        ) : quizzes.length === 0 ? (
          <div className="empty">No practice quizzes have been assigned to your class yet.</div>
        ) : (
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
                  onClick={() => open(q._id)}
                  style={{ flex: 1, textAlign: 'left', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}
                >
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{q.title}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {q.subject}{q.topic ? ` — ${q.topic}` : ''} • {q.questionCount} questions • {q.difficulty}
                    {q.dueAt ? ` • due ${new Date(q.dueAt).toLocaleDateString()}` : ''}
                  </div>
                </button>
                {q.attempt ? (
                  <span style={{ fontSize: 13, fontWeight: 700, color: scoreColour(q.attempt.percentage) }}>
                    {q.attempt.percentage}%
                  </span>
                ) : (
                  <button className="btn btn-primary btn-sm" onClick={() => open(q._id)}>Take it</button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="glass panel">
        <div className="panel-title">{active ? active.title : 'No quiz open'}</div>

        {!active && <div className="empty">Choose an assigned quiz above to begin.</div>}

        {active && !attempt && (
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
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>You can submit once. Unanswered questions count as wrong.</span>
            </div>
          </>
        )}

        {active && attempt && (
          <>
            <div style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap', marginBottom: 20 }}>
              <div
                className="pq-score-ring"
                style={{
                  color: scoreColour(attempt.percentage),
                  background: `color-mix(in srgb, ${scoreColour(attempt.percentage)} 16%, transparent)`,
                  border: `2px solid ${scoreColour(attempt.percentage)}`
                }}
              >
                {attempt.percentage}%
              </div>
              <div>
                <div className="pq-verdict">Already submitted.</div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  {attempt.score} of {attempt.totalPoints} points
                  {attempt.completedAt ? ` • ${new Date(attempt.completedAt).toLocaleString()}` : ''}
                </div>
              </div>
            </div>
            {(active.questions || []).map((q, qi) => {
              const answer = (attempt.answers || []).find(a => a.questionId === String(q._id));
              return (
                <div key={q._id} className="pq-question">
                  <div className="pq-question-text">{qi + 1}. {q.questionText}</div>
                  {(q.options || []).map((opt, oi) => {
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
                  {q.explanation && <div className="pq-explanation"><strong>Why:</strong> {q.explanation}</div>}
                </div>
              );
            })}
          </>
        )}

        {error && <div className="error-text" style={{ marginTop: 12 }}>{error}</div>}
      </div>
    </div>
  );
}