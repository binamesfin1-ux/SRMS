import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import QuestionBank from './QuestionBank';
import '../pages.css';

export default function ExamQuestions() {
  const { examId } = useParams();
  const { session } = useAuth();
  const isDirector = session?.role === 'admin' || session?.role === 'director';
  const [exam, setExam] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({ questionText: '', questionType: 'mcq', options: ['', '', '', ''], correctAnswer: '', points: 1 });
  const [formError, setFormError] = useState('');
  const [formLoading, setFormLoading] = useState(false);
  const [aiForm, setAiForm] = useState({ subject: '', grade: '', difficulty: 'medium', count: 5 });
  const [aiLoading, setAiLoading] = useState(false);
  const [aiMsg, setAiMsg] = useState('');
  const [aiGen, setAiGen] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [showBank, setShowBank] = useState(false);
  const [bankSelection, setBankSelection] = useState([]);
  const [bankMsg, setBankMsg] = useState('');
  // Tabs keep the authoring tools from pushing the actual question list off the
  // screen on a small display.
  const [tab, setTab] = useState('questions');

  const fetchData = () => {
    api.get(`/admin/exams/${examId}/questions`).then(res => {
      setExam(res.data.exam);
      setQuestions(res.data.questions || []);
    }).catch(() => {}).finally(() => setLoading(false));
  };

  useEffect(() => { fetchData(); }, [examId]);

  // Subject list powers the bank filter and the AI form's context.
  useEffect(() => {
    api.get('/admin/subjects').then(res => setSubjects(res.data.subjects || [])).catch(() => {});
  }, []);

  const toggleBankQuestion = (id) => {
    if (id === null) { setBankSelection([]); return; }
    setBankSelection(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const importFromBank = async (ids) => {
    const res = await api.post(`/admin/exams/${examId}/questions/from-bank`, { questionIds: ids });
    fetchData();
    return res.data;
  };

  const saveToBank = async (qid) => {
    setBankMsg('');
    try {
      await api.post(`/admin/exams/${examId}/questions/${qid}/to-bank`, {
        declaredDifficulty: 'medium'
      });
      setBankMsg('Saved to the bank. It can now be reused in any exam.');
      fetchData();
    } catch (err) {
      setBankMsg(err.response?.data?.error || 'Could not save to the bank.');
    }
  };

  // Check generation status while aiGen.generating is true (initial mount check
  // re-attaches to a generation that survived a refresh/navigation).
  useEffect(() => {
    let cancelled = false;
    let timer;
    const check = async () => {
      try {
        const res = await api.get(`/exams/${examId}/generation-status`);
        if (cancelled) return;
        const g = res.data.aiGenerating || {};
        setAiGen({ generating: !!g.generating, error: g.error || '', generated: g.generated || 0, finishedAt: g.finishedAt || null });
        if (g.generating === true) {
          if (!aiLoading) setAiLoading(true);
          timer = setTimeout(check, 1500);
        } else if (aiGen && aiGen.generating === true) {
          // transitioned from generating -> done/failed
          fetchData();
          setAiLoading(false);
          if (!aiMsg) setAiMsg(g.error ? `Generation failed: ${g.error}` : `Generated ${g.generated || 0} question(s).`);
        }
      } catch (e) {
        // A swallowed 404 here is what made "Generate with AI" look like it did
        // nothing at all. Stop polling and say what happened.
        if (cancelled) return;
        setAiLoading(false);
        if (aiGen && aiGen.generating) {
          setAiGen(prev => ({ ...prev, generating: false }));
          setAiMsg(e.response?.data?.error
            || (e.response?.status === 404 ? 'This exam no longer exists.' : 'Could not check generation status.'));
        }
      }
    };
    if (!aiGen || aiGen.generating === true) check();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [examId, aiGen]);

  const resetForm = () => {
    setForm({ questionText: '', questionType: 'mcq', options: ['', '', '', ''], correctAnswer: '', points: 1 });
    setFormError('');
    setEditingId(null);
  };

  const openCreate = () => { resetForm(); setShowForm(true); };

  const openEdit = (q) => {
    setForm({
      questionText: q.questionText,
      questionType: q.questionType,
      options: q.options?.length >= 4 ? [...q.options] : [...(q.options || []), '', '', '', ''].slice(0, 4),
      correctAnswer: q.correctAnswer || '',
      points: q.points || 1
    });
    setEditingId(q._id);
    setShowForm(true);
  };

  const submitQuestion = async (e) => {
    e.preventDefault();
    setFormError('');
    setFormLoading(true);
    try {
      const payload = { ...form, points: Number(form.points) };
      if (editingId) {
        await api.put(`/admin/questions/${editingId}`, payload);
      } else {
        await api.post(`/admin/exams/${examId}/questions`, payload);
      }
      setShowForm(false);
      resetForm();
      fetchData();
    } catch (err) {
      setFormError(err.response?.data?.error || 'Failed to save question.');
    } finally { setFormLoading(false); }
  };

  const deleteQuestion = async (qid) => {
    if (!window.confirm('Delete this question?')) return;
    try { await api.delete(`/admin/questions/${qid}`); fetchData(); } catch {}
  };

  const generateAI = async (e) => {
    e.preventDefault();
    setAiLoading(true);
    setAiMsg('');
    setAiGen({ generating: true });
    try {
      await api.post(`/exams/${examId}/generate-questions`, {
        subject: aiForm.subject,
        grade: Number(aiForm.grade),
        difficulty: aiForm.difficulty,
        count: Number(aiForm.count)
      });
      // Async: generation runs in the background and is polled by the status effect.
      setAiMsg('BnexusAI started generating question(s). You can leave this page — it will keep running and save automatically.');
    } catch (err) {
      setAiGen(null);
      setAiLoading(false);
      if (err.response?.status === 503) {
        setAiMsg('AI service unavailable. Please try again later.');
      } else {
        setAiMsg(err.response?.data?.error || 'Generation failed.');
      }
    }
  };

  if (loading) return <div className="spinner" />;

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{exam ? exam.title : 'Exam'} — Questions</h1>
        {!isDirector && (
          <div className="flex gap-2">
            <button className="btn btn-primary" onClick={openCreate}>+ Add Question</button>
          </div>
        )}
      </div>

      <div className="flex gap-2 mb-4">
        {[['questions', `Questions (${questions.length})`], ['bank', 'Question Bank'], ['ai', 'AI Generate']].map(([key, label]) => (
          <button
            key={key}
            className={`btn btn-sm ${tab === key ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {isDirector ? (
        <div className="glass panel mb-4" style={{ borderColor: 'var(--accent)' }}>
          <div className="text-muted" style={{ fontSize: 13 }}>You're viewing these questions read-only. Only teachers can add or edit questions.</div>
        </div>
      ) : null}

      {tab === 'bank' && !isDirector && (
        <div className="glass panel mb-4">
          <QuestionBank
            subjects={subjects}
            defaultSubjectId={exam?.subjectId || ''}
            defaultGradeLevel={exam?.gradeLevel || ''}
            selectedIds={bankSelection}
            onToggleSelect={toggleBankQuestion}
            onImport={importFromBank}
          />
        </div>
      )}

      {tab === 'ai' && !isDirector && (
      <div className="glass panel mb-4">
        <h3 className="panel-title">AI Generate Questions</h3>
        <form onSubmit={generateAI} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ flex: 1, minWidth: 140 }}>
            <label className="text-muted" style={{ fontSize: 12 }}>Subject</label>
            <input required value={aiForm.subject} onChange={e => setAiForm({ ...aiForm, subject: e.target.value })} />
          </div>
          <div style={{ flex: 0.5, minWidth: 80 }}>
            <label className="text-muted" style={{ fontSize: 12 }}>Grade</label>
            <input type="number" required min={1} max={12} value={aiForm.grade} onChange={e => setAiForm({ ...aiForm, grade: e.target.value })} />
          </div>
          <div style={{ flex: 0.5, minWidth: 100 }}>
            <label className="text-muted" style={{ fontSize: 12 }}>Difficulty</label>
            <select value={aiForm.difficulty} onChange={e => setAiForm({ ...aiForm, difficulty: e.target.value })}>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>
          <div style={{ flex: 0.5, minWidth: 80 }}>
            <label className="text-muted" style={{ fontSize: 12 }}>Count</label>
            <input type="number" required min={1} max={20} value={aiForm.count} onChange={e => setAiForm({ ...aiForm, count: e.target.value })} />
          </div>
          <button className="btn btn-amber" type="submit" disabled={aiLoading}>{aiLoading ? 'Generating...' : 'AI Generate'}</button>
        </form>
        {aiMsg && <div className="mt-2" style={{ color: aiMsg.includes('unavailable') || aiMsg.includes('failed') ? 'var(--danger)' : 'var(--accent)', fontSize: 14 }}>{aiMsg}</div>}
        {(aiGen && aiGen.generating) && (
          <div className="mt-2 flex items-center gap-2" style={{ color: 'var(--amber)', fontSize: 14 }}>
            <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} />
            Generating in the background — refresh-safe, questions appear here automatically when done.
          </div>
        )}
      </div>
      )}

      {showForm && !isDirector && tab === 'questions' && (
        <div className="glass panel mb-4">
          <h3 className="panel-title">{editingId ? 'Edit Question' : 'New Question'}</h3>
          <form onSubmit={submitQuestion} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 700 }}>
            <div>
              <label className="text-muted" style={{ fontSize: 12 }}>Question Text</label>
              <textarea required rows={3} value={form.questionText} onChange={e => setForm({ ...form, questionText: e.target.value })} />
            </div>
            <div className="flex gap-3" style={{ flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 140 }}>
                <label className="text-muted" style={{ fontSize: 12 }}>Type</label>
                <select value={form.questionType} onChange={e => setForm({ ...form, questionType: e.target.value })}>
                  <option value="mcq">MCQ</option>
                  <option value="text">Text</option>
                </select>
              </div>
              <div style={{ flex: 1, minWidth: 100 }}>
                <label className="text-muted" style={{ fontSize: 12 }}>Points</label>
                <input type="number" required min={1} value={form.points} onChange={e => setForm({ ...form, points: e.target.value })} />
              </div>
            </div>
            {form.questionType === 'mcq' && (
              <>
                <div>
                  <label className="text-muted" style={{ fontSize: 12 }}>Options</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {form.options.map((opt, i) => (
                      <input key={i} placeholder={`Option ${i + 1}`} value={opt} onChange={e => {
                        const opts = [...form.options]; opts[i] = e.target.value; setForm({ ...form, options: opts });
                      }} />
                    ))}
                  </div>
                </div>
                <div>
                  <label className="text-muted" style={{ fontSize: 12 }}>Correct Answer (select option)</label>
                  <select required value={form.correctAnswer} onChange={e => setForm({ ...form, correctAnswer: e.target.value })}>
                    <option value="">—</option>
                    {form.options.filter(o => o.trim()).map((opt, i) => (
                      <option key={i} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
              </>
            )}
            {form.questionType === 'text' && (
              <div>
                <label className="text-muted" style={{ fontSize: 12 }}>Correct Answer</label>
                <input required value={form.correctAnswer} onChange={e => setForm({ ...form, correctAnswer: e.target.value })} />
              </div>
            )}
            <div className="flex gap-2">
              <button className="btn btn-primary" type="submit" disabled={formLoading}>{formLoading ? 'Saving...' : 'Save'}</button>
              <button className="btn btn-ghost" type="button" onClick={() => { setShowForm(false); resetForm(); }}>Cancel</button>
            </div>
          </form>
          {formError && <div className="error-text mt-2">{formError}</div>}
        </div>
      )}

      {bankMsg && (
        <div className="glass panel mb-4" style={{ fontSize: 13, color: bankMsg.includes('Could not') ? 'var(--danger)' : 'var(--accent)' }}>
          {bankMsg}
        </div>
      )}

      {tab === 'questions' && (
      <div className="glass panel">
        {questions.length === 0 ? (
          <div className="empty">No questions yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {questions.map((q, idx) => (
              <div key={q._id} className="glass" style={{ padding: 16, borderLeft: '3px solid var(--primary)' }}>
                <div className="flex justify-between items-center" style={{ marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
                  <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                    <span className="tag tag-blue">{q.questionType === 'mcq' ? 'MCQ' : 'Text'} · {q.points}pt</span>
                    {q.bankQuestionId && <span className="tag tag-green" title="Copied from the question bank">From bank</span>}
                    {q.difficultyBand && <span className="tag tag-amber">Seen as {q.difficultyBand}</span>}
                  </div>
                  {!isDirector && (
                    <div className="flex gap-2">
                      {!q.bankQuestionId && (
                        <button className="btn btn-sm btn-outline" onClick={() => saveToBank(q._id)} title="Save this question for reuse in future exams">
                          Save to Bank
                        </button>
                      )}
                      <button className="btn btn-sm btn-outline" onClick={() => openEdit(q)}>Edit</button>
                      <button className="btn btn-sm btn-danger" onClick={() => deleteQuestion(q._id)}>Delete</button>
                    </div>
                  )}
                </div>
                <p style={{ fontSize: 14, marginBottom: 8 }}><strong>Q{idx + 1}.</strong> {q.questionText}</p>
                {q.questionType === 'mcq' && q.options && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 6 }}>
                    {q.options.map((opt, oi) => (
                      <div key={oi} style={{
                        padding: '6px 12px', borderRadius: 8, fontSize: 13,
                        background: opt === q.correctAnswer ? 'rgba(16,185,129,.15)' : 'rgba(255,255,255,.05)',
                        color: opt === q.correctAnswer ? 'var(--accent)' : 'var(--text-main)',
                        border: opt === q.correctAnswer ? '1px solid rgba(16,185,129,.3)' : '1px solid transparent'
                      }}>
                        {opt} {opt === q.correctAnswer && <span style={{ fontSize: 11, marginLeft: 6 }}>✓ Correct</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
