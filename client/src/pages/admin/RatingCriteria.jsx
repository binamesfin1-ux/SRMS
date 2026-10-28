import React, { useState, useEffect } from 'react';
import api from '../../api';
import { CriteriaSummary } from '../../components/Rating';
import RowMenu from '../../components/ui/RowMenu';
import '../pages.css';

const TARGET_TYPES = [
  { value: 'teacher', label: 'Teachers' },
  { value: 'subject', label: 'Subjects' },
  { value: 'exam', label: 'Exams' },
  { value: 'learningResource', label: 'Learning Resources' },
  { value: 'service', label: 'Services' },
];

const SUMMARY_TABS = [
  { key: 'teacher', label: 'Teachers' },
  { key: 'subject', label: 'Subjects' },
  { key: 'exam', label: 'Exams' },
  { key: 'service', label: 'Services' },
  { key: 'learningResource', label: 'Resources' },
];

// `embedded` drops the page chrome so the whole configuration can live inside
// the Settings page (item 4a) instead of needing its own nav entry.
export default function RatingCriteria({ embedded = false }) {
  const [criteria, setCriteria] = useState([]);
  const [restrictions, setRestrictions] = useState({}); // { targetType: [grades] }
  const [summary, setSummary] = useState({ teachers: [], subjects: [], exams: [], services: [], resources: [] });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('criteria');
  const [form, setForm] = useState({ targetType: 'teacher', name: '', order: 0 });
  const [editId, setEditId] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', order: 0 });
  const [restrictTarget, setRestrictTarget] = useState('teacher');
  const [activeSummaryKey, setActiveSummaryKey] = useState('teacher');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [allGrades] = useState([1,2,3,4,5,6,7,8,9,10,11,12]);

  const load = async () => {
    try {
      const [c, r, s] = await Promise.all([
        api.get('/ratings/criteria'),
        api.get('/ratings/restrictions'),
        api.get('/ratings/admin-summary'),
      ]);
      setCriteria(c.data.criteria || []);
      setRestrictions(r.data.restrictions || {});
      setSummary(s.data || {});
    } catch  {}
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const addCriterion = async () => {
    setErr(''); setMsg('');
    if (!form.name.trim()) { setErr('Name required.'); return; }
    try {
      await api.post('/ratings/criteria', form);
      setForm({ targetType: 'teacher', name: '', order: 0 });
      setMsg('Criterion added.'); load();
    } catch (e) { setErr(e.response?.data?.error || 'Failed.'); }
  };

  const updateCriterion = async (id) => {
    setErr(''); setMsg('');
    if (!editForm.name.trim()) { setErr('Name required.'); return; }
    try {
      await api.put(`/ratings/criteria/${id}`, { name: editForm.name, order: Number(editForm.order) || 0 });
      setEditId(null); setMsg('Criterion updated.'); load();
    } catch (e) { setErr(e.response?.data?.error || 'Failed.'); }
  };

  const deleteCriterion = async (id) => {
    if (!window.confirm('Delete this criterion?')) return;
    try { await api.delete(`/ratings/criteria/${id}`); setMsg('Criterion deleted.'); load(); } catch  {}
  };

  const toggleActive = async (id, active) => {
    try { await api.put(`/ratings/criteria/${id}`, { active: !active }); load(); } catch  {}
  };

  const saveRestrictions = async () => {
    setErr(''); setMsg('');
    try {
      await api.post('/ratings/restrictions', { targetType: restrictTarget, excludedGrades: restrictions[restrictTarget] || [] });
      setMsg('Restrictions saved.'); load();
    } catch (e) { setErr(e.response?.data?.error || 'Failed.'); }
  };

  const toggleGrade = (g) => {
    const cur = restrictions[restrictTarget] || [];
    setRestrictions(prev => ({
      ...prev,
      [restrictTarget]: cur.includes(g) ? cur.filter(x => x !== g) : [...cur, g],
    }));
  };

  if (loading) return <div className={embedded ? '' : 'page fade-in'}><div className="spinner" /></div>;

  const summaryData = {
    teacher: summary.teachers || [],
    subject: summary.subjects || [],
    exam: summary.exams || [],
    service: summary.services || [],
    learningResource: summary.resources || [],
  };
  const activeSummary = summaryData[activeSummaryKey] || [];

  return (
    <div className={embedded ? '' : 'page fade-in'}>
      {!embedded && <h2 className="page-title" style={{ marginBottom: 12 }}>Ratings Configuration</h2>}
      {msg && <div className="glass panel mb-4" style={{ borderColor: 'var(--accent)' }}><div className="success-text">{msg}</div></div>}
      {err && <div className="glass panel mb-4" style={{ borderColor: 'var(--danger)' }}><div className="error-text">{err}</div></div>}

      <div className="filters" style={{ marginBottom: 14 }}>
        <button className={`btn btn-sm ${tab === 'criteria' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('criteria')}>Criteria</button>
        <button className={`btn btn-sm ${tab === 'restrictions' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('restrictions')}>Restrict Classes</button>
        <button className={`btn btn-sm ${tab === 'summary' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('summary')}>All Ratings Summary</button>
      </div>

      {tab === 'criteria' && (
        <div>
          <div className="glass panel mb-4">
            <div className="panel-title">Add New Criterion</div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <select value={form.targetType} onChange={e => setForm({ ...form, targetType: e.target.value })}
                style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--surface)', color: 'var(--text)', border: '1px solid rgba(255,255,255,.1)', fontSize: 13 }}>
                {TARGET_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <input placeholder="Criterion name (e.g. Teaching Skill)" value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
                style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--surface)', color: 'var(--text)', border: '1px solid rgba(255,255,255,.1)', fontSize: 13, flex: 1, minWidth: 160 }} />
              <input type="number" placeholder="Order" value={form.order}
                onChange={e => setForm({ ...form, order: Number(e.target.value) || 0 })}
                style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--surface)', color: 'var(--text)', border: '1px solid rgba(255,255,255,.1)', fontSize: 13, width: 60 }} />
              <button className="btn btn-primary btn-sm" onClick={addCriterion}>Add</button>
            </div>
          </div>

          {TARGET_TYPES.map(tt => {
            const items = criteria.filter(c => c.targetType === tt.value);
            if (!items.length) return null;
            return (
              <div key={tt.value} className="glass panel mb-4">
                <div className="panel-title">{tt.label} Criteria</div>
                {items.map(c => (
                  <div key={c._id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: '1px solid rgba(255,255,255,.05)' }}>
                    {editId === c._id ? (
                      <>
                        <input value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })}
                          style={{ flex: 1, padding: '6px 8px', borderRadius: 6, background: 'var(--surface)', color: 'var(--text)', border: '1px solid rgba(255,255,255,.15)', fontSize: 13 }} />
                        <input type="number" value={editForm.order} onChange={e => setEditForm({ ...editForm, order: Number(e.target.value) || 0 })}
                          style={{ width: 50, padding: '6px', borderRadius: 6, background: 'var(--surface)', color: 'var(--text)', border: '1px solid rgba(255,255,255,.15)', fontSize: 13 }} />
                        <button className="btn btn-sm btn-success" onClick={() => updateCriterion(c._id)}>Save</button>
                        <button className="btn btn-sm btn-ghost" onClick={() => setEditId(null)}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <span style={{ flex: 1, fontWeight: 600 }}>{c.name}</span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>order: {c.order}</span>
                        <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 8, background: c.active ? 'rgba(34,197,94,.15)' : 'rgba(239,68,68,.15)', color: c.active ? 'var(--green)' : 'var(--danger)' }}>
                          {c.active ? 'Active' : 'Inactive'}
                        </span>
                        <RowMenu
                          title="Criterion actions"
                          items={[
                            { label: c.active ? 'Deactivate' : 'Activate', key: 'toggle', onClick: () => toggleActive(c._id, c.active) },
                            { label: 'Edit', key: 'edit', onClick: () => { setEditId(c._id); setEditForm({ name: c.name, order: c.order }); } },
                            { label: 'Delete', key: 'delete', danger: true, onClick: () => deleteCriterion(c._id) }
                          ]}
                        />
                      </>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'restrictions' && (
        <div className="glass panel">
          <div className="panel-title">Restrict Classes From Rating</div>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
            1. Choose <strong>what</strong> you want to restrict students from rating. 2. Select which classes (grades) cannot rate it.
          </p>
          <div style={{ marginBottom: 12 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', marginRight: 8 }}>What to restrict:</span>
            <select value={restrictTarget} onChange={e => setRestrictTarget(e.target.value)}
              style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--surface)', color: 'var(--text)', border: '1px solid rgba(255,255,255,.1)', fontSize: 13 }}>
              {TARGET_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            {allGrades.map(g => (
              <button key={g}
                className={`btn btn-sm ${(restrictions[restrictTarget] || []).includes(g) ? 'btn-danger' : 'btn-ghost'}`}
                onClick={() => toggleGrade(g)}>
                Grade {g}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
            {(restrictions[restrictTarget] || []).length === 0
              ? `All grades can currently rate ${TARGET_TYPES.find(t => t.value === restrictTarget)?.label.toLowerCase()}.`
              : `Grades blocked from rating: ${restrictions[restrictTarget].join(', ')}`}
          </div>
          <button className="btn btn-primary btn-sm" onClick={saveRestrictions}>Save Restrictions</button>
        </div>
      )}

      {tab === 'summary' && (
        <div>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
            Full ratings summary for the whole school. Teacher averages are shown to you as admin and to the rated teacher only — never to students.
          </p>
          <div className="filters" style={{ marginBottom: 12 }}>
            {SUMMARY_TABS.map(t => (
              <button
                key={t.key}
                className={`btn btn-sm ${activeSummaryKey === t.key ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setActiveSummaryKey(t.key)}>{t.label}</button>
            ))}
          </div>
          {activeSummary.length === 0 ? <div className="glass panel empty">No ratings yet.</div> :
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(360px,1fr))', gap: 14 }}>
            {activeSummary.map(item => (
              <div key={item.targetId} className="glass panel">
                <div style={{ fontWeight: 600, marginBottom: 4 }}>{item.name}
                  {item.role && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}> ({(item.role || '').replace(/_/g, ' ')})</span>}
                  {item.gradeLevel && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}> • Grade {item.gradeLevel}</span>}
                </div>
                <CriteriaSummary criteria={item.criteria || []} overall={item.overall || 0} count={item.ratingCount || 0}
                  showAggregate={true} showReviews={true} reviews={item.reviews || []} />
              </div>
            ))}
          </div>
          }
        </div>
      )}
    </div>
  );
}
