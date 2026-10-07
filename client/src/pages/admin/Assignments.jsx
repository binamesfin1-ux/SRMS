import { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

export default function AdminAssignments() {
  const [assignments, setAssignments] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', subjectName: '', gradeLevel: '', dueDate: '', maxScore: 100, file: null });
  const [expanded, setExpanded] = useState(null);
  const [subs, setSubs] = useState([]);
  const [scores, setScores] = useState({});
  const [msg, setMsg] = useState('');
  const [loading, setLoading] = useState(true);

  const load = () => {
    api.get('/features/assignments/admin')
      .then((res) => setAssignments(res.data.assignments || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const create = async () => {
    if (!form.title.trim()) return;
    setMsg('');
    try {
      const fd = new FormData();
      fd.append('title', form.title);
      fd.append('description', form.description);
      fd.append('subjectName', form.subjectName);
      fd.append('gradeLevel', form.gradeLevel ? Number(form.gradeLevel) : '');
      fd.append('dueDate', form.dueDate);
      fd.append('maxScore', form.maxScore);
      if (form.file) fd.append('file', form.file);
      await api.post('/features/assignments', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setShowForm(false);
      setForm({ title: '', description: '', subjectName: '', gradeLevel: '', dueDate: '', maxScore: 100, file: null });
      load();
      setMsg('Assignment created.');
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to create.');
    }
  };

  const openSubs = async (a) => {
    setExpanded(a._id);
    setScores({});
    const res = await api.get(`/features/assignments/${a._id}/submissions`);
    setSubs(res.data.submissions || []);
    const sc = {};
    (res.data.submissions || []).forEach(s => { sc[s._id] = s.score ?? ''; });
    setScores(sc);
  };

  const grade = async (subId) => {
    await api.post(`/features/assignments/submissions/${subId}/grade`, { score: scores[subId], feedback: '' });
    openSubs(assignments.find(a => a._id === expanded));
  };

  const remove = async (id) => {
    await api.delete(`/features/assignments/${id}`);
    load();
    setMsg('Assignment deleted.');
  };

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>Assignments</h2>
        <button className="btn btn-primary" onClick={() => setShowForm(true)}>+ New Assignment</button>
      </div>

      {msg && <div className="glass panel mb-4" style={{ borderColor: 'var(--accent)' }}><div className="success-text">{msg}</div></div>}

      {showForm && (
        <div className="glass panel mb-4">
          <div className="panel-title">Create Assignment</div>
          <div className="filters">
            <input placeholder="Title" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
            <input placeholder="Subject" value={form.subjectName} onChange={e => setForm({ ...form, subjectName: e.target.value })} />
            <select value={form.gradeLevel} onChange={e => setForm({ ...form, gradeLevel: e.target.value })}>
              <option value="">All grades</option>
              {[7, 8, 9, 10, 11, 12].map(g => <option key={g} value={g}>Grade {g}</option>)}
            </select>
            <input type="date" value={form.dueDate} onChange={e => setForm({ ...form, dueDate: e.target.value })} />
            <input type="number" placeholder="Max score" value={form.maxScore} onChange={e => setForm({ ...form, maxScore: e.target.value })} style={{ width: 90 }} />
          </div>
          <textarea rows={2} placeholder="Description" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
          <div className="flex gap-2 mt-3" style={{ alignItems: 'center' }}>
            <input type="file" onChange={e => setForm({ ...form, file: e.target.files[0] || null })} style={{ maxWidth: 280 }} />
            {form.file && <span className="text-muted" style={{ fontSize: 12 }}>{form.file.name}</span>}
          </div>
          <div className="flex gap-2 mt-3">
            <button className="btn btn-success" onClick={create}>Create</button>
            <button className="btn btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </div>
      )}

      {assignments.length === 0 ? (
        <div className="glass panel empty">No assignments yet.</div>
      ) : (
        assignments.map(a => (
          <div key={a._id} className="glass panel mb-4">
            <div className="flex items-center justify-between">
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{a.title} <span className="tag tag-blue">{a.subjectName || 'General'}</span></div>
                <div className="text-muted" style={{ fontSize: 12 }}>Grade: {a.gradeLevel || 'All'} • Due: {a.dueDate ? new Date(a.dueDate).toLocaleDateString() : '—'} • {a.maxScore} pts</div>
              </div>
              <div className="flex gap-2">
                <button className="btn btn-outline btn-sm" onClick={() => openSubs(a)}>Submissions</button>
                <button className="btn btn-danger btn-sm" onClick={() => remove(a._id)}>Delete</button>
              </div>
            </div>
            {a.description && <div className="text-muted" style={{ fontSize: 13, marginTop: 8 }}>{a.description}</div>}
            {a.fileName && <div style={{ marginTop: 8 }}><a className="btn btn-outline btn-sm" href={a.filePath} target="_blank" rel="noreferrer">📎 {a.fileName}</a></div>}

            {expanded === a._id && (
              <div style={{ marginTop: 16 }}>
                {subs.length === 0 ? (
                  <div className="empty">No submissions yet.</div>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr><th>Student</th><th>Submitted</th><th>Answer</th><th>File</th><th>Score</th><th></th></tr>
                      </thead>
                      <tbody>
                        {subs.map(s => (
                          <tr key={s._id}>
                            <td style={{ fontWeight: 600 }}>{s.studentName}</td>
                            <td style={{ fontSize: 12 }}>{new Date(s.submittedAt).toLocaleString()}</td>
                            <td style={{ fontSize: 12 }}>{s.content || '—'}</td>
                            <td style={{ fontSize: 12 }}>{s.fileName ? <a href={s.filePath} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>📎 {s.fileName}</a> : '—'}</td>
                            <td>
                              <input type="number" style={{ width: 70 }} value={scores[s._id] ?? ''} max={a.maxScore} onChange={e => setScores({ ...scores, [s._id]: e.target.value })} />
                            </td>
                            <td><button className="btn btn-success btn-sm" onClick={() => grade(s._id)}>Grade</button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
