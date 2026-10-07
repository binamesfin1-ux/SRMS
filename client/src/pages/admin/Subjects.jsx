import React, { useState, useEffect } from 'react';
import api from '../../api';
import { useRoleFlags } from '../../utils/portal';
import '../pages.css';

export default function AdminSubjects() {
  // Anyone who can see the page may read the catalogue, but only the academic
  // coordinator may change it. The director is deliberately read-only here.
  const { canEditCurriculum } = useRoleFlags();
  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [editId, setEditId] = useState(null);
  const [form, setForm] = useState({ name: '', gradeLevel: '', stream: '', isEes: false });
  const [editForm, setEditForm] = useState({ name: '', isEes: false });
  const [error, setError] = useState('');

  const fetchSubjects = () => {
    setLoading(true);
    api.get('/admin/subjects')
      .then((res) => setSubjects(res.data.subjects || []))
      .catch(() => setSubjects([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchSubjects(); }, []);

  const handleAdd = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/admin/subjects', { ...form, gradeLevel: Number(form.gradeLevel) });
      setForm({ name: '', gradeLevel: '', stream: '', isEes: false });
      setShowAdd(false);
      fetchSubjects();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to add subject.');
    }
  };

  const handleEdit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await api.put(`/admin/subjects/${editId}`, editForm);
      setEditId(null);
      fetchSubjects();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update subject.');
    }
  };

  const handleDelete = async (subject) => {
    if (!window.confirm(`Delete subject "${subject.name}"?`)) return;
    try {
      await api.delete(`/admin/subjects/${subject._id}`);
      fetchSubjects();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to delete subject.');
    }
  };

  const startEdit = (s) => {
    setEditId(s._id);
    setEditForm({ name: s.name, isEes: !!s.isEes });
    setError('');
  };

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>Subjects</h2>
        {!canEditCurriculum && <span className="tag tag-blue">Read Only</span>}
        {canEditCurriculum && (
          <button className="btn btn-primary" onClick={() => { setShowAdd(!showAdd); setError(''); }}>+ Add Subject</button>
        )}
      </div>

      {showAdd && (
        <div className="glass panel mb-4" style={{ maxWidth: 480 }}>
          <div className="panel-title">New Subject</div>
          <form onSubmit={handleAdd} className="flex flex-col gap-3">
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>
                <label style={{ fontSize: 13, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>Name</label>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </div>
              <div>
                <label style={{ fontSize: 13, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>Grade Level</label>
                <select value={form.gradeLevel} onChange={(e) => setForm({ ...form, gradeLevel: e.target.value })} required>
                  <option value="">Select</option>
                  {[7,8,9,10,11,12].map(g => <option key={g} value={g}>Grade {g}</option>)}
                </select>
              </div>
            </div>
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>
                <label style={{ fontSize: 13, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>Stream (optional)</label>
                <select value={form.stream} onChange={(e) => setForm({ ...form, stream: e.target.value })}>
                  <option value="">None</option>
                  <option value="STEM">STEM</option>
                  <option value="ABM">ABM</option>
                  <option value="HUMSS">HUMSS</option>
                  <option value="GAS">GAS</option>
                  <option value="TVL">TVL</option>
                </select>
              </div>
              <div className="flex items-center gap-2" style={{ paddingTop: 22 }}>
                <input
                  type="checkbox"
                  checked={form.isEes}
                  onChange={(e) => setForm({ ...form, isEes: e.target.checked })}
                  style={{ width: 'auto' }}
                />
                <label style={{ fontSize: 14 }}>EES Subject</label>
              </div>
            </div>
            {error && <div className="error-text">{error}</div>}
            <div className="flex gap-2">
              <button className="btn btn-success btn-sm" type="submit">Save</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAdd(false)}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <div className="spinner" />
      ) : subjects.length === 0 ? (
        <div className="glass panel empty">No subjects found.</div>
      ) : (
        <div className="glass panel">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Grade</th>
                  <th>Stream</th>
                  <th>EES</th>
                  {canEditCurriculum && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {subjects.map((s) => (
                  <tr key={s._id}>
                    {editId === s._id ? (
                      <td colSpan={canEditCurriculum ? 5 : 4}>
                        <form onSubmit={handleEdit} className="flex items-center gap-3">
                          <input
                            value={editForm.name}
                            onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                            required
                            style={{ flex: 1 }}
                          />
                          <label className="flex items-center gap-2" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
                            <input
                              type="checkbox"
                              checked={editForm.isEes}
                              onChange={(e) => setEditForm({ ...editForm, isEes: e.target.checked })}
                              style={{ width: 'auto' }}
                            />
                            EES
                          </label>
                          <button className="btn btn-success btn-sm" type="submit">Save</button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditId(null)}>Cancel</button>
                        </form>
                      </td>
                    ) : (
                      <>
                        <td style={{ fontWeight: 600 }}>{s.name}</td>
                        <td>{s.gradeLevel}</td>
                        <td>{s.stream || '-'}</td>
                        <td><span className={`tag ${s.isEes ? 'tag-blue' : 'tag-amber'}`}>{s.isEes ? 'Yes' : 'No'}</span></td>
                        {canEditCurriculum && (
                          <td>
                            <div className="flex gap-2">
                              <button className="btn btn-outline btn-sm" onClick={() => startEdit(s)}>Edit</button>
                              <button className="btn btn-danger btn-sm" onClick={() => handleDelete(s)}>Delete</button>
                            </div>
                          </td>
                        )}
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
