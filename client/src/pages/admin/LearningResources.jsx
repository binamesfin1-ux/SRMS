import { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import api from '../../api';
import Icon from '../../components/Icon';
import '../pages.css';

const CATEGORIES = ['#books', '#videos', '#audios', '#documents', '#others'];

export default function LearningResources() {
  useAuth();
  const [tab, setTab] = useState('library');
  const [resources, setResources] = useState([]);
  const [pending, setPending] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState(null);
  const [showUpload, setShowUpload] = useState(false);
  const [uploadForm, setUploadForm] = useState({ title: '', description: '', sourceName: '' });
  const [chosenFile, setChosenFile] = useState(null);
  const [thumbFile, setThumbFile] = useState(null);
  const [uploadMsg, setUploadMsg] = useState('');
  const [uploading, setUploading] = useState(false);
  const [catFilter, setCatFilter] = useState('all');

  const loadLibrary = () => {
    api.get('/admin/learning/all')
      .then((res) => setResources(res.data.resources || []))
      .catch(() => {});
  };

  const loadPending = () => {
    api.get('/admin/learning/pending')
      .then((res) => setPending(res.data.resources || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadLibrary();
    loadPending();
  }, []);

  const handleAction = async (id, action) => {
    setActionId(id);
    try {
      await api.post(`/admin/learning/${id}/${action}`);
      setPending((prev) => prev.filter((r) => r._id !== id));
    } catch  {}
    setActionId(null);
  };

  const submitUpload = async () => {
    if (!uploadForm.title.trim()) return;
    if (!chosenFile) { setUploadMsg('Please choose a file to share.'); return; }
    setUploading(true);
    setUploadMsg('');
    try {
      const fd = new FormData();
      fd.append('file', chosenFile);
      if (thumbFile) fd.append('thumbnail', thumbFile);
      fd.append('title', uploadForm.title);
      fd.append('description', uploadForm.description);
      fd.append('source', uploadForm.sourceName);
      await api.post('/admin/learning', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setShowUpload(false);
      setUploadForm({ title: '', description: '', sourceName: '' });
      setChosenFile(null);
      setThumbFile(null);
      loadLibrary();
      loadPending();
      setUploadMsg('Resource published — visible to students immediately.');
    } catch (err) {
      setUploadMsg(err.response?.data?.error || 'Failed to share resource.');
    }
    setUploading(false);
  };

  const deleteResource = async (id) => {
    if (!window.confirm('Delete this resource? This cannot be undone.')) return;
    try {
      await api.delete(`/admin/learning/${id}`);
      loadLibrary();
      loadPending();
    } catch  {}
  };

  const typeColor = (type) => {
    const t = (type || '').toLowerCase();
    if (t.includes('pdf') || t.includes('book')) return 'tag-red';
    if (t.includes('video') || t.includes('mp4')) return 'tag-amber';
    if (t.includes('audio') || t.includes('mp3')) return 'tag-blue';
    return 'tag-green';
  };

  const filtered = catFilter === 'all' ? resources : resources.filter(r => r.category === catFilter);

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>Learning Resources</h2>
        <button className="btn btn-primary" onClick={() => setShowUpload(true)}>
          <Icon name="plus" size={16} /> Share Resource
        </button>
      </div>

      <div className="filters">
        <button className={`btn btn-sm ${tab === 'library' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('library')}>
          Library ({resources.filter(r => r.status === 'approved').length})
        </button>
        <button className={`btn btn-sm ${tab === 'pending' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('pending')}>
          Review Requests {pending.length > 0 ? `(${pending.length})` : ''}
        </button>
      </div>

      {uploadMsg && <div className="glass panel mb-4" style={{ borderColor: uploadMsg.includes('Failed') ? 'var(--danger)' : 'var(--accent)' }}>
        <div className={uploadMsg.includes('Failed') ? 'error-text' : 'success-text'}>{uploadMsg}</div>
      </div>}

      {tab === 'pending' ? (
        <div className="glass panel">
          <div className="panel-title">Student Uploads Awaiting Approval</div>
          {pending.length === 0 ? (
            <div className="empty">No pending student resources.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Type</th>
                    <th>Category</th>
                    <th>Uploader</th>
                    <th>Date</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pending.map((r) => (
                    <tr key={r._id}>
                      <td style={{ fontWeight: 600 }}>{r.title}</td>
                      <td><span className={`tag ${typeColor(r.fileType)}`}>{r.fileType || 'file'}</span></td>
                      <td>{r.category || '—'}</td>
                      <td>{r.uploaderName || '—'}</td>
                      <td>{new Date(r.createdAt).toLocaleDateString()}</td>
                      <td>
                        <div className="flex gap-2">
                          <button className="btn btn-success btn-sm" disabled={actionId === r._id} onClick={() => handleAction(r._id, 'approve')}>Approve</button>
                          <button className="btn btn-danger btn-sm" disabled={actionId === r._id} onClick={() => handleAction(r._id, 'reject')}>Reject</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="filters" style={{ marginBottom: 12 }}>
            <button className={`btn btn-sm ${catFilter === 'all' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setCatFilter('all')}>All</button>
            {CATEGORIES.map(c => (
              <button key={c} className={`btn btn-sm ${catFilter === c ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setCatFilter(c)}>{c.slice(1)}</button>
            ))}
          </div>

          <div className="glass panel">
            {filtered.length === 0 ? (
              <div className="empty">No resources yet. Share one to publish it for students.</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 14 }}>
                {filtered.map(r => (
                  <div key={r._id} className="glass" style={{ padding: 14, borderRadius: 12 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>{r.title}</div>
                    <div className="flex items-center gap-2" style={{ marginBottom: 4 }}>
                      <span className={`tag ${typeColor(r.fileType)}`}>{r.fileType}</span>
                      <span className={r.status === 'approved' ? 'tag tag-green' : 'tag tag-amber'}>{r.status}</span>
                    </div>
                    {r.source && <div className="text-muted" style={{ fontSize: 12 }}><span style={{ color: 'var(--amber)' }}>Source:</span> {r.source}</div>}
                    {r.fileName && <div className="text-muted" style={{ fontSize: 12, marginTop: 2 }}>📄 {r.fileName}</div>}
                    {r.uploaderName && <div className="text-muted" style={{ fontSize: 12 }}>by {r.uploaderName}</div>}
                    {r.filePath && (
                      <button className="btn btn-outline btn-sm btn-block" style={{ marginTop: 8 }} onClick={() => window.open(r.filePath, '_blank')}>
                        Open
                      </button>
                    )}
                    <button className="btn btn-danger btn-sm" style={{ marginTop: 6, width: '100%' }} onClick={() => deleteResource(r._id)}>
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {showUpload && (
        <div className="modal-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }} onClick={() => setShowUpload(false)}>
          <div className="glass" style={{ width: 440, padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }} onClick={e => e.stopPropagation()}>
            <h3 style={{ fontFamily: 'Outfit' }}>Share a Resource</h3>
            <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Directors &amp; teachers publish instantly. Students must be approved by a director.</p>
            <div>
              <label className="lb">Title *</label>
              <input placeholder="e.g. Grade 8 Mathematics Book" value={uploadForm.title} onChange={e => setUploadForm({ ...uploadForm, title: e.target.value })} />
            </div>
            <div>
              <label className="lb">Source (name of the source) *</label>
              <input placeholder="e.g. National Exam 2016, Textbook Unit 3" value={uploadForm.sourceName} onChange={e => setUploadForm({ ...uploadForm, sourceName: e.target.value })} />
            </div>
            <div>
              <label className="lb">Choose File * <span className="text-muted" style={{ fontWeight: 400 }}>— type is detected automatically</span></label>
              <input type="file" onChange={(e) => setChosenFile(e.target.files[0] || null)} style={{ padding: 8 }} />
              {chosenFile && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>{chosenFile.name} • {(chosenFile.size / 1024 / 1024).toFixed(2)} MB</div>}
            </div>
            <div>
              <label className="lb">Thumbnail / Cover (optional)</label>
              <input type="file" accept="image/*" onChange={(e) => setThumbFile(e.target.files[0] || null)} style={{ padding: 8 }} />
              {thumbFile && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>{thumbFile.name}</div>}
            </div>
            <textarea placeholder="Description (optional)" value={uploadForm.description} onChange={e => setUploadForm({ ...uploadForm, description: e.target.value })} rows={3} />
            <div className="flex gap-2" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowUpload(false)}>Cancel</button>
              <button className="btn btn-primary btn-sm" onClick={submitUpload} disabled={uploading || !uploadForm.title.trim()}>{uploading ? 'Publishing...' : 'Publish'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
