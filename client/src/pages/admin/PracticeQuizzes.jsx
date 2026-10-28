import { useState, useEffect, useRef, useCallback } from 'react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import ModelSelector from '../../components/ModelSelector';
import RowMenu from '../../components/ui/RowMenu';
import '../pages.css';

const emptyQuestion = () => ({ questionText: '', options: ['', '', '', ''], correctIndex: 0, explanation: '' });
const emptyForm = () => ({
  title: '', subject: '', topic: '', difficulty: 'medium', gradeLevel: '', section: '',
  dueAt: '', questions: [emptyQuestion(), emptyQuestion()]
});

const STATUS_TAG = { draft: 'tag-amber', published: 'tag-green', closed: 'tag-red', generating: 'tag-blue' };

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
  const pollRef = useRef(null);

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

  const resetForm = () => { setEditingId(null); setForm(emptyForm()); setError(''); };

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
      window.scrollTo({ top: 0, behavior: 'smooth' });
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

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>Practice Quizzes</h2>
        {!canAuthor && <span className="tag tag-blue">Read Only</span>}
      </div>
      <p className="text-muted" style={{ marginTop: -8, marginBottom: 16 }}>
        Practice only — results never affect a student&rsquo;s official marks.
      </p>

      {canAuthor && (
        <div className="glass panel mb-4">
          <div className="panel-title">{editingId ? 'Edit practice quiz' : 'New practice quiz'}</div>
          <form onSubmit={save} className="flex flex-col gap-3">
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>
                <label className="lb">Title</label>
                <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
              </div>
              <div>
                <label className="lb">Subject</label>
                <input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} required />
              </div>
            </div>
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 14 }}>
              <div>
                <label className="lb">Topic</label>
                <input value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} />
              </div>
              <div>
                <label className="lb">Grade</label>
                <select value={form.gradeLevel} onChange={(e) => setForm({ ...form, gradeLevel: e.target.value })} required>
                  <option value="">Select</option>
                  {[7, 8, 9, 10, 11, 12].map(g => <option key={g} value={g}>Grade {g}</option>)}
                </select>
              </div>
              <div>
                <label className="lb">Section</label>
                <input value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} placeholder="All" />
              </div>
              <div>
                <label className="lb">Difficulty</label>
                <select value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })}>
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
            </div>
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>
                <label className="lb">Due date (optional)</label>
                <input type="date" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} />
              </div>
            </div>

            <div className="panel-title" style={{ marginTop: 6 }}>Questions ({form.questions.length})</div>
            {form.questions.map((q, qi) => (
              <div key={qi} className="glass panel" style={{ padding: 12 }}>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-muted" style={{ fontSize: 13 }}>Q{qi + 1}</span>
                  <button type="button" className="btn btn-danger btn-sm" style={{ marginLeft: 'auto' }} onClick={() => removeQuestion(qi)}>Remove</button>
                </div>
                <input
                  value={q.questionText}
                  onChange={(e) => setQuestion(qi, { questionText: e.target.value })}
                  placeholder="Question text"
                  style={{ marginBottom: 8 }}
                />
                <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {q.options.map((o, oi) => (
                    <label key={oi} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`correct-${qi}`}
                        checked={q.correctIndex === oi}
                        onChange={() => setQuestion(qi, { correctIndex: oi })}
                        style={{ width: 'auto' }}
                      />
                      <input value={o} onChange={(e) => setOption(qi, oi, e.target.value)} placeholder={`Option ${oi + 1}`} />
                    </label>
                  ))}
                </div>
                <input
                  value={q.explanation}
                  onChange={(e) => setQuestion(qi, { explanation: e.target.value })}
                  placeholder="Explanation (shown after submission, optional)"
                  style={{ marginTop: 8 }}
                />
              </div>
            ))}
            <div className="flex gap-2">
              <button type="button" className="btn btn-ghost btn-sm" onClick={addQuestion}>+ Add question</button>
            </div>

            {error && <div className="error-text">{error}</div>}

            <div className="flex gap-2" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <button className="btn btn-success btn-sm" type="submit" disabled={busy}>
                {editingId ? 'Save changes' : 'Create draft'}
              </button>
              {editingId && (
                <>
                  <input
                    type="number" min="3" max="20" value={genCount}
                    onChange={(e) => setGenCount(e.target.value)}
                    style={{ width: 70 }}
                    title="How many AI questions"
                  />
                  <ModelSelector onChange={setGenModel} label="Model" />
                  <button type="button" className="btn btn-primary btn-sm" onClick={generateAI} disabled={busy}>
                    {busy ? 'Generating…' : 'Generate with AI (Pro)'}
                  </button>
                </>
              )}
              {editingId && <button type="button" className="btn btn-ghost btn-sm" onClick={resetForm}>Close</button>}
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <div className="spinner" />
      ) : quizzes.length === 0 ? (
        <div className="glass panel empty">No practice quizzes yet.</div>
      ) : (
        <div className="glass panel">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Subject</th>
                  <th>Grade</th>
                  <th>Section</th>
                  <th>Q</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {quizzes.map((q) => (
                  <tr key={q._id}>
                    <td style={{ fontWeight: 600 }}>{q.title}</td>
                    <td>{q.subject}</td>
                    <td>{q.gradeLevel}</td>
                    <td>{q.section || 'All'}</td>
                    <td>{q.questionCount}</td>
                    <td><span className={`tag ${STATUS_TAG[q.status] || 'tag-blue'}`}>{q.status}</span></td>
                      <td>
                        <RowMenu items={[
                          { label: 'Attempts', onClick: () => openAttempts(q) },
                          ...(canAuthor ? [{ label: 'Edit', onClick: () => startEdit(q) }] : []),
                          ...(canAuthor && q.status !== 'published' ? [{ label: 'Publish', onClick: () => setStatus(q, 'published') }] : []),
                          ...(canAuthor && q.status === 'published' ? [{ label: 'Close', onClick: () => setStatus(q, 'closed') }] : []),
                          ...(canAuthor ? [{ label: 'Delete', danger: true, onClick: () => remove(q) }] : []),
                        ]} />
                      </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {attemptsFor && (
        <div className="modal-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 1000, padding: '32px 16px', overflowY: 'auto' }} onClick={() => setAttemptsFor(null)}>
          <div className="modal glass" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 620, width: '100%', margin: 'auto' }}>
            <h3 style={{ marginBottom: 12 }}>{attemptsFor.title} — Attempts</h3>
            {attempts.length === 0 ? (
              <p className="text-muted">No attempts yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Student</th><th>Score</th><th>%</th><th>Completed</th></tr>
                  </thead>
                  <tbody>
                    {attempts.map((a) => (
                      <tr key={a.studentId}>
                        <td>{a.name}</td>
                        <td>{a.score}/{a.totalPoints}</td>
                        <td>{a.percentage}%</td>
                        <td>{a.completedAt ? new Date(a.completedAt).toLocaleString() : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
              <button className="btn btn-ghost" onClick={() => setAttemptsFor(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}