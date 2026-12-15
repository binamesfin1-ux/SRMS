import React, { useState, useEffect, useRef, useCallback } from 'react';
import api from '../../api';
import '../pages.css';

const DIFFICULTIES = [
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
];

function StudyPlannerContent() {
  const [subjects, setSubjects] = useState([{ name: '', isEes: false }]);
  const [days, setDays] = useState(30);
  const [difficulty, setDifficulty] = useState('medium');
  const [plans, setPlans] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const pollRef = useRef(null);

  const loadPlans = useCallback(async () => {
    try {
      const res = await api.get('/study-planner/plans');
      setPlans(res.data.plans || []);
      const pending = (res.data.plans || []).find(p => p.status === 'generating');
      if (pending) setActiveId(pending._id);
      else if (!(res.data.plans || []).some(p => p._id === activeId)) {
        setActiveId(res.data.plans?.[0]?._id || null);
      }
    } catch  {}
  }, [activeId]);

  // Load saved plans on mount and re-attach to any still-generating one, so a
  // refresh/navigation never loses the plan generation.
  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  // Poll the active plan until it is ready.
  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const res = await api.get(`/study-planner/${activeId}`);
        const p = res.data.plan;
        if (!cancelled) {
          setPlans(prev => prev.map(x => x._id === p._id ? { ...x, ...p } : x));
          if ((p.status === 'ready' || p.status === 'failed')) {
            if (pollRef.current) clearInterval(pollRef.current);
          }
        }
      } catch  {}
    };
    pollRef.current = setInterval(tick, 1500);
    tick();
    return () => { cancelled = true; if (pollRef.current) clearInterval(pollRef.current); };
  }, [activeId]);

  const active = plans.find(p => p._id === activeId) || null;

  const addSubject = () => setSubjects(prev => [...prev, { name: '', isEes: false }]);
  const removeSubject = (i) => setSubjects(prev => prev.filter((_, idx) => idx !== i));
  const updateSubject = (i, field, value) => setSubjects(prev => prev.map((s, idx) => idx === i ? { ...s, [field]: value } : s));

  const generate = async () => {
    const valid = subjects.filter(s => s.name.trim());
    if (valid.length === 0) { setError('Please add at least one subject.'); return; }
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/study-planner/generate', {
        subjects: valid.map(s => ({ name: s.name.trim(), isEes: s.isEes })),
        days: Number(days),
        difficulty
      });
      const planId = res.data.planId;
      setSubjects([{ name: '', isEes: false }]);
      setActiveId(planId);
      await loadPlans();
    } catch (e) {
      setError(e.response?.data?.error || 'Failed to start study plan generation. Please try again.');
    }
    setLoading(false);
  };

  const removePlan = async (id) => {
    if (!window.confirm('Delete this study plan? This cannot be undone.')) return;
    try {
      await api.delete(`/study-planner/${id}`);
      setPlans(prev => prev.filter(p => p._id !== id));
      if (activeId === id) setActiveId(null);
    } catch  {}
  };

  const downloadPlan = async (id) => {
    const token = localStorage.getItem('token');
    try {
      const res = await api.get(`/study-planner/${id}/download`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `study-plan-${id}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch  {
      if (!token) { setError('Please log in again to download.'); }
    }
  };

  return (
    <div className="page fade-in">
      <h2 className="page-title">Study Planner</h2>

      <div>
        <div className="glass card" style={{ marginBottom: 16 }}>
          <div className="panel-title">Generate Study Plan</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 12 }}>
            <div className="flex flex-col gap-3">
              {subjects.map((sub, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input placeholder={`Subject ${i + 1}`} value={sub.name} onChange={e => updateSubject(i, 'name', e.target.value)} style={{ flex: 1 }} />
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--text-muted)', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                    <input type="checkbox" checked={sub.isEes} onChange={e => updateSubject(i, 'isEes', e.target.checked)} style={{ width: 'auto' }} />
                    EES
                  </label>
                  {subjects.length > 1 && (
                    <button onClick={() => removeSubject(i)} style={{ background: 'none', border: 'none', color: '#ef4444', fontSize: 16, cursor: 'pointer', padding: 2 }}>✕</button>
                  )}
                </div>
              ))}
            </div>
            <button onClick={addSubject} className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }}>+ Add Subject</button>
          </div>

          <div className="flex flex-wrap gap-4" style={{ marginTop: 12, alignItems: 'flex-end' }}>
            <div>
              <label style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 4, display: 'block' }}>Study Days (1–90)</label>
              <input type="number" min={1} max={90} value={days} onChange={e => setDays(e.target.value)} />
            </div>
            <div>
              <label style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 4, display: 'block' }}>Difficulty</label>
              <select value={difficulty} onChange={e => setDifficulty(e.target.value)}>
                {DIFFICULTIES.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </div>
            <button className="btn btn-primary" onClick={generate} disabled={loading}>
              {loading ? 'Generating...' : 'Generate Plan'}
            </button>
          </div>

          {error && <div className="error-text" style={{ marginTop: 8 }}>{error}</div>}
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
            Plans are saved automatically — you can leave this page and the plan keeps generating. You can delete or download any plan below.
          </p>
        </div>

        {plans && plans.length > 0 && (
          <div className="glass card" style={{ marginBottom: 16 }}>
            <div className="panel-title">Saved Plans ({plans.length})</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {plans.map(p => (
                <div key={p._id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, border: '1px solid rgba(255,255,255,.08)', borderRadius: 10, background: p._id === activeId ? 'rgba(99,102,241,.12)' : 'transparent' }}>
                  <button
                    onClick={() => setActiveId(p._id)}
                    style={{ flex: 1, textAlign: 'left', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{p.title || 'Study Plan'}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {new Date(p.createdAt).toLocaleString()} • {p.days} days • {p.difficulty} • {Array.isArray(p.subjects) ? p.subjects.map(s => s?.name || s).join(', ') : ''}
                    </div>
                  </button>
                  {p.status === 'generating' && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--amber)' }}>
                      <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> Generating…
                    </span>
                  )}
                  {p.status === 'failed' && <span style={{ fontSize: 12, color: '#ef4444' }}>Failed</span>}
                  {p.status === 'ready' && (
                    <>
                      <button className="btn btn-outline btn-sm" onClick={() => downloadPlan(p._id)}>Download</button>
                    </>
                  )}
                  <button className="btn btn-danger btn-sm" onClick={() => removePlan(p._id)}>Delete</button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="glass card" style={{ minHeight: 300 }}>
          <div className="panel-title">Plan Preview</div>
          {!active && (
            <div className="empty">Your saved study plans appear here. Click "Generate Plan" to create a personalized schedule.</div>
          )}
          {active && active.status === 'generating' && (
            <div>
              <div className="spinner" />
              <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 12 }}>
                BnexusAI is preparing your {active.days}-day plan for {active.subjects.length} subject(s). This stays running even if you leave this page.
              </p>
            </div>
          )}
          {active && active.status === 'failed' && (
            <div className="error-text">Generation failed. {active.error || 'Please try again.'}</div>
          )}
          {active && active.status === 'ready' && (
            <div dangerouslySetInnerHTML={{ __html: active.html }} style={{ fontSize: 14, lineHeight: 1.6, overflowX: 'auto' }} />
          )}
        </div>
      </div>
    </div>
  );
}

export default function StudyPlanner() {
  return <StudyPlannerContent />;
}
