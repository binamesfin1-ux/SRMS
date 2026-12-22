import { useState, useEffect, useRef, useCallback } from 'react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import Icon from '../../components/Icon';
import ModelSelector from '../../components/ModelSelector';
import RowMenu from '../../components/ui/RowMenu';
import Markdown from '../../components/studio/Markdown';
import Modal from '../../components/ui/Modal';
import '../pages.css';
import '../../components/premium.css';
import '../student/practiceQuiz.css';

const emptyQuestion = () => ({ questionText: '', options: ['', '', '', ''], correctIndex: 0, explanation: '' });
const emptyForm = () => ({
  title: '', subject: '', topic: '', difficulty: 'medium', gradeLevel: '', section: '',
  dueAt: '', questions: [emptyQuestion(), emptyQuestion()]
});

const STATUS_TONE = { draft: 'amber', published: 'green', closed: 'red', generating: 'blue' };
const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F'];

function formatDue(value) {
  if (!value) return '';
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function Stat({ icon, tone, label, value, hint }) {
  return (
    <article className={`pm-stat pm-tone-${tone}`}>
      <span className="pm-stat-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
      <div className="pm-stat-body">
        <span className="pm-stat-value">{value}</span>
        <span className="pm-stat-label">{label}</span>
        {hint && <span className="pm-stat-hint">{hint}</span>}
      </div>
    </article>
  );
}

export default function PracticeQuizzes() {
  const { session } = useAuth();
  const canAuthor = session?.role !== 'admin' && session?.role !== 'registrar';

  const [quizzes, setQuizzes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm());
  const [busy, setBusy] = useState(false);
  const [genCount, setGenCount] = useState(5);
  const [genModel, setGenModel] = useState('');
  const [attemptsFor, setAttemptsFor] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const pollRef = useRef(null);
  const editorRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/admin/practice-quizzes');
      setQuizzes(res.data.quizzes || []);
    } catch {
      setQuizzes([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  const scrollToEditor = () => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    editorRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };

  const resetForm = () => { setEditingId(null); setForm(emptyForm()); setError(''); };

  const beginNew = () => {
    resetForm();
    window.setTimeout(scrollToEditor, 40);
  };

  const save = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const payload = {
        title: form.title,
        subject: form.subject,
        topic: form.topic,
        difficulty: form.difficulty,
        gradeLevel: Number(form.gradeLevel),
        section: form.section,
        dueAt: form.dueAt || null,
        questions: form.questions
      };
      if (editingId) {
        await api.put(`/admin/practice-quizzes/${editingId}`, payload);
      } else {
        const res = await api.post('/admin/practice-quizzes', payload);
        setEditingId(res.data.quiz._id);
      }
      await load();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not save the quiz.');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = async (id) => {
    setError('');
    try {
      const res = await api.get(`/admin/practice-quizzes/${id}`);
      const q = res.data.quiz;
      setEditingId(id);
      setForm({
        title: q.title, subject: q.subject, topic: q.topic, difficulty: q.difficulty,
        gradeLevel: q.gradeLevel, section: q.section,
        dueAt: q.dueAt ? String(q.dueAt).slice(0, 10) : '',
        questions: q.questions.length ? q.questions.map(qq => ({
          questionText: qq.questionText, options: [...qq.options], correctIndex: qq.correctIndex, explanation: qq.explanation || ''
        })) : [emptyQuestion()]
      });
      window.setTimeout(scrollToEditor, 40);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not open that quiz.');
    }
  };

  const setQuestion = (i, patch) => {
    setForm((f) => {
      const questions = f.questions.map((q, idx) => (idx === i ? { ...q, ...patch } : q));
      return { ...f, questions };
    });
  };

  const setOption = (qi, oi, value) => {
    setForm((f) => {
      const questions = f.questions.map((q, idx) => {
        if (idx !== qi) return q;
        const options = q.options.map((o, j) => (j === oi ? value : o));
        return { ...q, options };
      });
      return { ...f, questions };
    });
  };

  const addQuestion = () => setForm((f) => ({ ...f, questions: [...f.questions, emptyQuestion()] }));
  const removeQuestion = (i) => setForm((f) => ({ ...f, questions: f.questions.filter((_, idx) => idx !== i) }));

  const setStatus = async (quiz, status) => {
    try {
      await api.put(`/admin/practice-quizzes/${quiz._id}`, { status });
      load();
    } catch (err) {
      alert(err.response?.data?.error || 'Could not update status.');
    }
  };

  const remove = async (quiz) => {
    if (!window.confirm(`Delete "${quiz.title}" and all its attempts?`)) return;
    try { await api.delete(`/admin/practice-quizzes/${quiz._id}`); load(); }
    catch (err) { alert(err.response?.data?.error || 'Could not delete.'); }
  };

  // AI generation runs in the background on the server; poll until it settles,
  // then pull the new questions into the editor form.
  const startPolling = (id) => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      try {
        const res = await api.get(`/admin/practice-quizzes/${id}`);
        const quiz = res.data.quiz;
        if (quiz.aiGenerating?.generating) return;
        clearInterval(pollRef.current);
        pollRef.current = null;
        setBusy(false);
        if (editingId === id) {
          setForm((f) => ({ ...f, questions: quiz.questions.map(q => ({ questionText: q.questionText, options: q.options, correctIndex: q.correctIndex, explanation: q.explanation || '' })) }));
        }
        if (quiz.aiGenerating?.error) setError(quiz.aiGenerating.error);
        load();
      } catch {
        clearInterval(pollRef.current);
        pollRef.current = null;
        setBusy(false);
      }
    }, 2000);
  };

  const generateAI = async () => {
    if (!editingId) { setError('Save the quiz first, then generate questions.'); return; }
    setError('');
    setBusy(true);
    try {
      await api.post(`/admin/practice-quizzes/${editingId}/generate`, { count: Number(genCount), model: genModel });
      startPolling(editingId);
    } catch (err) {
      setBusy(false);
      setError(err.response?.data?.error || 'Could not start AI generation.');
    }
  };

  const openAttempts = async (quiz) => {
    try {
      const res = await api.get(`/admin/practice-quizzes/${quiz._id}/attempts`);
      setAttemptsFor(res.data.quiz);
      setAttempts(res.data.attempts || []);
    } catch (err) {
      alert(err.response?.data?.error || 'Could not load attempts.');
    }
  };

  const published = quizzes.filter((q) => q.status === 'published').length;
  const drafts = quizzes.filter((q) => q.status === 'draft').length;
  const totalQuestions = quizzes.reduce((sum, q) => sum + (q.questionCount || 0), 0);
  const dueSoon = quizzes.filter((q) => q.dueAt && new Date(q.dueAt).getTime() > Date.now()).length;
  const statuses = [...new Set(quizzes.map((q) => q.status))];
  const filteredQuizzes = quizzes.filter((quiz) => {
    if (statusFilter !== 'all' && quiz.status !== statusFilter) return false;
    const term = query.trim().toLowerCase();
    if (!term) return true;
    return `${quiz.title} ${quiz.subject} ${quiz.topic || ''} ${quiz.gradeLevel} ${quiz.section || ''}`.toLowerCase().includes(term);
  });
  const attemptAverage = attempts.length
    ? Math.round(attempts.reduce((sum, a) => sum + (a.percentage || 0), 0) / attempts.length)
    : null;

  return (
    <div className="pm-page page fade-in pqa-page">
      <header className="pm-hero pqa-hero">
        <div className="pm-hero-copy">
          <span className="pm-kicker"><span className="pm-kicker-dot" aria-hidden="true" /> Academic practice studio</span>
          <h1 className="pm-title">Practice quizzes</h1>
          <p className="pm-subtitle">
            Build focused practice sets, enrich them with BnexusAI, then publish them to the right
            grade and section. Results stay separate from official marks.
          </p>
          <div className="pm-chips">
            <span className="pm-chip"><Icon name="layers" size={13} /> {quizzes.length} quizzes</span>
            <span className="pm-chip is-ok"><Icon name="checkCircle" size={13} /> {published} published</span>
            <span className="pm-chip is-accent"><Icon name="sparkles" size={13} /> {totalQuestions} questions</span>
            {!canAuthor && <span className="pm-chip is-warning"><Icon name="lock" size={13} /> Read only</span>}
          </div>
        </div>
        {canAuthor && (
          <div className="pm-hero-actions">
            <button type="button" className="btn btn-primary" onClick={beginNew}>
              <Icon name="plus" size={16} /> New practice quiz
            </button>
          </div>
        )}
      </header>

      <section className="pm-stat-grid" aria-label="Practice quiz summary">
        <Stat icon="clipboardList" tone="blue" label="All quizzes" value={quizzes.length} hint="Across every grade" />
        <Stat icon="checkCircle" tone="green" label="Published" value={published} hint="Visible to students" />
        <Stat icon="edit" tone="amber" label="Drafts" value={drafts} hint="Waiting for review" />
        <Stat icon="calendar" tone="violet" label="Upcoming due" value={dueSoon} hint="Scheduled assessments" />
      </section>

      {error && (
        <div className="pm-alert" role="alert">
          <Icon name="alertCircle" size={16} />
          <span>{error}</span>
        </div>
      )}

      <div className={`pm-grid ${canAuthor ? 'ratio-1-2' : ''}`}>
        {canAuthor && (
          <section ref={editorRef} className="pm-panel pqa-editor" aria-label="Practice quiz editor">
            <div className="pm-panel-head">
              <div>
                <span className="pm-panel-kicker">{editingId ? 'Editing quiz' : 'Question builder'}</span>
                <h2 className="pm-panel-title">{editingId ? 'Refine this practice set' : 'Create a new practice set'}</h2>
                <p className="pm-panel-sub">Save a draft, write questions by hand, or let BnexusAI add a batch.</p>
              </div>
              {editingId && <span className="pm-badge blue">Saved draft</span>}
            </div>

            <form onSubmit={save} className="pm-form-card">
              <div className="pm-field">
                <label htmlFor="pqa-title">Quiz title</label>
                <input id="pqa-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Algebra essentials" required />
              </div>

              <div className="pm-form-grid">
                <div className="pm-field">
                  <label htmlFor="pqa-subject">Subject</label>
                  <input id="pqa-subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="e.g. Mathematics" required />
                </div>
                <div className="pm-field">
                  <label htmlFor="pqa-topic">Topic</label>
                  <input id="pqa-topic" value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} placeholder="e.g. Linear equations" />
                </div>
              </div>

              <div className="pm-form-grid">
                <div className="pm-field">
                  <label htmlFor="pqa-grade">Grade</label>
                  <select id="pqa-grade" value={form.gradeLevel} onChange={(e) => setForm({ ...form, gradeLevel: e.target.value })} required>
                    <option value="">Select grade</option>
                    {[7, 8, 9, 10, 11, 12].map(g => <option key={g} value={g}>Grade {g}</option>)}
                  </select>
                </div>
                <div className="pm-field">
                  <label htmlFor="pqa-section">Section</label>
                  <input id="pqa-section" value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} placeholder="All" />
                </div>
                <div className="pm-field">
                  <label htmlFor="pqa-difficulty">Difficulty</label>
                  <select id="pqa-difficulty" value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })}>
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
                <div className="pm-field">
                  <label htmlFor="pqa-due">Due date</label>
                  <input id="pqa-due" type="date" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} />
                </div>
              </div>

              <div className="pqa-section-head">
                <div>
                  <span className="pm-panel-kicker">Question set</span>
                  <h3 className="pm-panel-title">Questions</h3>
                </div>
                <span className="pm-count-pill">{form.questions.length} questions</span>
              </div>

              <div className="pqa-question-stack">
                {form.questions.map((q, qi) => (
                  <article key={qi} className="pqa-question">
                    <div className="pqa-question-head">
                      <span className="pm-avatar">Q{qi + 1}</span>
                      <div className="pqa-question-title">
                        <strong>Question {qi + 1}</strong>
                        <span>{q.questionText ? <Markdown inline>{q.questionText}</Markdown> : 'Add a prompt and four answer choices'}</span>
                      </div>
                      <button type="button" className="pa-icon-btn" onClick={() => removeQuestion(qi)} aria-label={`Remove question ${qi + 1}`}>
                        <Icon name="trash" size={15} />
                      </button>
                    </div>

                    <div className="pm-field">
                      <label htmlFor={`pqa-question-${qi}`}>Question prompt</label>
                      <textarea
                        id={`pqa-question-${qi}`}
                        rows={2}
                        value={q.questionText}
                        onChange={(e) => setQuestion(qi, { questionText: e.target.value })}
                        placeholder="Write the question students should answer"
                      />
                    </div>

                    <div className="pqa-option-grid">
                      {q.options.map((o, oi) => (
                        <label key={oi} className={`pqa-option${q.correctIndex === oi ? ' is-correct' : ''}`}>
                          <input
                            type="radio"
                            name={`correct-${qi}`}
                            checked={q.correctIndex === oi}
                            onChange={() => setQuestion(qi, { correctIndex: oi })}
                          />
                          <span className="pqa-option-key">{OPTION_KEYS[oi] || oi + 1}</span>
                          <input
                            value={o}
                            onChange={(e) => setOption(qi, oi, e.target.value)}
                            placeholder={`Option ${oi + 1}`}
                            aria-label={`Option ${oi + 1}`}
                          />
                          {q.correctIndex === oi && <Icon name="checkCircle" size={15} />}
                        </label>
                      ))}
                    </div>
                    <p className="pqa-option-hint">Select the radio button beside the correct answer.</p>

                    <div className="pm-field">
                      <label htmlFor={`pqa-explanation-${qi}`}>Explanation <span className="pqa-optional">optional</span></label>
                      <input
                        id={`pqa-explanation-${qi}`}
                        value={q.explanation}
                        onChange={(e) => setQuestion(qi, { explanation: e.target.value })}
                        placeholder="Shown to students after they submit"
                      />
                    </div>
                  </article>
                ))}
              </div>

              <button type="button" className="pqa-add-question" onClick={addQuestion}>
                <Icon name="plus" size={15} /> Add another question
              </button>

              <div className="pqa-ai-panel">
                <div className="pqa-ai-copy">
                  <span className="pm-panel-kicker">BnexusAI assist</span>
                  <strong>Generate more questions</strong>
                  <p>{editingId ? 'The new batch is appended to this quiz.' : 'Save the draft first to unlock generation.'}</p>
                </div>
                <div className="pqa-ai-controls">
                  <input
                    type="number" min="3" max="20" value={genCount}
                    onChange={(e) => setGenCount(e.target.value)}
                    aria-label="How many AI questions"
                    title="How many AI questions"
                  />
                  <ModelSelector onChange={setGenModel} label="Model" />
                  <button type="button" className="btn btn-outline" onClick={generateAI} disabled={busy || !editingId}>
                    {busy ? <span className="spinner pa-tiny-spinner" /> : <Icon name="sparkles" size={15} />}
                    {busy ? 'Generating…' : 'Generate with AI'}
                  </button>
                </div>
              </div>

              <div className="pm-form-actions pqa-form-actions">
                <button className="btn btn-primary" type="submit" disabled={busy}>
                  <Icon name="check" size={16} /> {editingId ? 'Save changes' : 'Create draft'}
                </button>
                {editingId && <button type="button" className="btn btn-ghost" onClick={resetForm}>Close editor</button>}
              </div>
              <p className="pm-muted">Practice results never affect official marks, averages, rankings or transcripts.</p>
            </form>
          </section>
        )}

        <section className="pm-panel pqa-library" aria-label="Practice quiz library">
          <div className="pm-panel-head">
            <div>
              <span className="pm-panel-kicker">Quiz library</span>
              <h2 className="pm-panel-title">Published and draft sets</h2>
              <p className="pm-panel-sub">Every practice quiz in the school, with quick access to attempts.</p>
            </div>
            <span className="pm-count-pill">{filteredQuizzes.length} showing</span>
          </div>

          <div className="pqa-toolbar">
            <label className="pqa-search">
              <Icon name="search" size={15} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, subject or grade" aria-label="Search practice quizzes" />
            </label>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
              <option value="all">All statuses</option>
              {statuses.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </div>

          {loading ? (
            <div className="pqa-card-grid" aria-busy="true">
              {[0, 1, 2].map((key) => <div className="pm-skeleton" style={{ height: 178 }} key={key} />)}
            </div>
          ) : filteredQuizzes.length === 0 ? (
            <div className="pm-empty">
              <span className="pm-empty-icon"><Icon name="clipboardList" size={17} /></span>
              <div>
                <strong>{quizzes.length ? 'No quizzes match those filters' : 'No practice quizzes yet'}</strong>
                <p>{quizzes.length ? 'Try another search term or status.' : 'Create the first practice set to give students a focused way to revise.'}</p>
              </div>
            </div>
          ) : (
            <div className="pm-card-grid pqa-card-grid">
              {filteredQuizzes.map((quiz) => (
                <article className="pm-card pqa-quiz-card" key={quiz._id}>
                  <div className="pm-card-top">
                    <span className={`pm-card-icon pqa-tone-${STATUS_TONE[quiz.status] || 'blue'}`}><Icon name="clipboardList" size={17} /></span>
                    <div className="pm-row-side">
                      <span className={`pm-badge ${STATUS_TONE[quiz.status] || 'blue'}`}>{quiz.status}</span>
                      {canAuthor && (
                        <RowMenu items={[
                          { label: 'Edit quiz', icon: 'edit', onClick: () => startEdit(quiz._id) },
                          ...(quiz.status !== 'published' ? [{ label: 'Publish', icon: 'checkCircle', onClick: () => setStatus(quiz, 'published') }] : []),
                          ...(quiz.status === 'published' ? [{ label: 'Close', icon: 'lock', onClick: () => setStatus(quiz, 'closed') }] : []),
                          { label: 'Delete', icon: 'trash', danger: true, onClick: () => remove(quiz) }
                        ]} />
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="pm-card-title">{quiz.title}</h3>
                    <p className="pm-card-sub">{quiz.subject}{quiz.topic ? ` · ${quiz.topic}` : ''}</p>
                  </div>

                  <div className="pqa-quiz-facts">
                    <span><Icon name="layers" size={13} /> {quiz.questionCount} questions</span>
                    <span><Icon name="grad" size={13} /> Grade {quiz.gradeLevel}{quiz.section ? ` · ${quiz.section}` : ''}</span>
                    <span><Icon name="activity" size={13} /> {quiz.difficulty}</span>
                  </div>

                  <div className="pm-card-meta">
                    <button type="button" className="pm-panel-link" onClick={() => openAttempts(quiz)}>
                      <Icon name="users" size={13} /> View attempts
                    </button>
                    <span className={`pqa-due${quiz.dueAt && new Date(quiz.dueAt).getTime() < Date.now() ? ' is-past' : ''}`}>
                      {quiz.dueAt ? `Due ${formatDue(quiz.dueAt)}` : 'No due date'}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <Modal
        open={Boolean(attemptsFor)}
        onClose={() => setAttemptsFor(null)}
        title={attemptsFor ? `${attemptsFor.title} · attempts` : 'Attempts'}
        maxWidth={720}
        footer={<button type="button" className="btn btn-ghost" onClick={() => setAttemptsFor(null)}>Close</button>}
      >
        {attemptsFor && (
          <div className="pqa-attempts">
            <div className="pqa-attempt-summary">
              <div><span>Submitted</span><strong>{attempts.length}</strong></div>
              <div><span>Average</span><strong>{attemptAverage == null ? '—' : `${attemptAverage}%`}</strong></div>
              <div><span>Grade</span><strong>{attemptsFor.gradeLevel}{attemptsFor.section ? ` · ${attemptsFor.section}` : ''}</strong></div>
            </div>
            {attempts.length === 0 ? (
              <div className="pm-empty">
                <span className="pm-empty-icon"><Icon name="users" size={17} /></span>
                <div>
                  <strong>No attempts yet</strong>
                  <p>Results appear here once students submit this practice set.</p>
                </div>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Student</th><th>Score</th><th>Percent</th><th>Completed</th></tr>
                  </thead>
                  <tbody>
                    {attempts.map((attempt) => (
                      <tr key={attempt.studentId}>
                        <td style={{ fontWeight: 600 }}>{attempt.name}</td>
                        <td>{attempt.score}/{attempt.totalPoints}</td>
                        <td><span className={`pqa-percent${attempt.percentage >= 50 ? ' is-good' : ' is-low'}`}>{attempt.percentage}%</span></td>
                        <td>{attempt.completedAt ? new Date(attempt.completedAt).toLocaleString() : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
