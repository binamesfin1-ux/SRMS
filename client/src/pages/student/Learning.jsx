import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import api, { assetUrl } from '../../api';
import '../pages.css';

const CATEGORIES = [
  { key: 'all', label: 'All' },
  { key: '#books', label: 'Books' },
  { key: '#videos', label: 'Videos' },
  { key: '#audios', label: 'Audios' },
  { key: '#documents', label: 'Documents' },
  { key: '#others', label: 'Others' },
];

function ResourceCard({ resource, session, onCount, onComment, onDelete }) {
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState('');
  const [loadingComments, setLoadingComments] = useState(false);
  const [posting, setPosting] = useState(false);

  const canDelete = resource.uploadedByType === 'student' && String(resource.uploadedById) === String(session?.student_id);

  const toggleComments = async () => {
    if (showComments) { setShowComments(false); return; }
    setShowComments(true);
    setLoadingComments(true);
    try {
      const res = await api.get(`/learning/comments?resourceId=${resource._id}`);
      setComments(res.data.comments || []);
    } catch  { setComments([]); }
    setLoadingComments(false);
  };

  const postComment = async () => {
    if (!commentText.trim() || posting) return;
    setPosting(true);
    try {
      const res = await api.post('/learning/comment', { resourceId: resource._id, text: commentText.trim() });
      if (res.data.comment) setComments(prev => [res.data.comment, ...prev]);
      // Keep the badge honest without waiting for the next list fetch.
      onComment(resource._id, typeof res.data.commentCount === 'number' ? res.data.commentCount : comments.length + 1);
      setCommentText('');
    } catch (e) {
      alert(e.response?.data?.error || 'Could not post your comment.');
    } finally {
      setPosting(false);
    }
  };

  const openResource = async () => {
    if (!resource.filePath) return;
    // Count the view, then hand the browser the file. The count is awaited so
    // the badge does not lag a beat behind the click.
    await onCount(resource._id, 'view');
    window.open(assetUrl(resource.filePath), '_blank', 'noopener');
  };

  const downloadResource = async () => {
    if (!resource.filePath) return;
    const res = await onCount(resource._id, 'download');
    const a = document.createElement('a');
    a.href = assetUrl(res?.filePath || resource.filePath);
    a.download = resource.fileName || '';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const isVideo = resource.fileType === '#videos' || (resource.filePath && /\.(mp4|webm|mov)(\?|$)/i.test(resource.filePath));
  const isAudio = resource.fileType === '#audios' || (resource.filePath && /\.(mp3|wav|ogg)(\?|$)/i.test(resource.filePath));
  const isBook = resource.fileType === '#books';

  const stats = [
    { key: 'views', label: 'view', count: resource.viewCount || 0 },
    { key: 'downloads', label: 'download', count: resource.downloadCount || 0 },
    { key: 'comments', label: 'comment', count: resource.commentCount || 0 }
  ];

  return (
    <div className="glass card" style={{ padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'linear-gradient(135deg,var(--primary),var(--secondary))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 14, color: '#fff' }}>
          {(resource.uploaderName || '?').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{resource.uploaderName}</div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
            <span className="tag tag-blue" style={{ fontSize: 10 }}>{resource.fileType || 'file'}</span>
            {resource.fileName && <span className="tag" style={{ fontSize: 10 }}>{resource.fileName}</span>}
            {resource.source && <span className="tag tag-amber" style={{ fontSize: 10 }} title="Source">{resource.source}</span>}
          </div>
        </div>
        {canDelete && (
          <button onClick={() => onDelete(resource._id)} title="Delete this resource" style={{ background: 'rgba(239,68,68,.12)', border: '1px solid rgba(239,68,68,.4)', color: 'var(--danger)', borderRadius: 8, padding: '4px 10px', fontSize: 12, cursor: 'pointer' }}>
            Delete
          </button>
        )}
      </div>

      <h4 style={{ fontFamily: 'Outfit', fontSize: 16, marginBottom: 6 }}>{resource.title}</h4>
      {resource.description && <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 10, lineHeight: 1.5 }}>{resource.description}</p>}

      {isVideo && resource.filePath && (
        <video src={assetUrl(resource.filePath)} controls style={{ width: '100%', maxHeight: 300, borderRadius: 10, marginBottom: 8, background: '#000' }} />
      )}
      {isAudio && resource.filePath && (
        <audio src={assetUrl(resource.filePath)} controls style={{ width: '100%', marginBottom: 8 }} />
      )}
      {!isVideo && !isAudio && isBook && (
        <div style={{ width: 120, aspectRatio: '3/4', borderRadius: 8, overflow: 'hidden', background: resource.thumbnailPath ? 'none' : 'linear-gradient(135deg,var(--primary),var(--secondary))', marginBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }} onClick={openResource}>
          {resource.thumbnailPath ? <img src={assetUrl(resource.thumbnailPath)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: 32 }}>📖</span>}
        </div>
      )}

      {/* View / download actions. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <button className="btn btn-outline btn-sm" onClick={openResource} disabled={!resource.filePath}>👁 View</button>
        <button className="btn btn-outline btn-sm" onClick={downloadResource} disabled={!resource.filePath}>⬇ Download</button>
      </div>

      {/* The three counters: views, downloads, comments. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', paddingTop: 8, borderTop: '1px solid rgba(255,255,255,.06)' }}>
        {stats.filter(s => s.key !== 'comments').map(s => (
          <span key={s.key} style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
            {s.key === 'views' ? '👁' : '⬇'} {s.count} {s.label}{s.count === 1 ? '' : 's'}
          </span>
        ))}
        <button
          onClick={toggleComments}
          aria-expanded={showComments}
          style={{
            background: showComments ? 'rgba(59,130,246,.15)' : 'none',
            border: showComments ? '1px solid var(--primary)' : '1px solid transparent',
            borderRadius: 20, padding: '2px 10px',
            color: showComments ? 'var(--primary)' : 'var(--text-muted)',
            fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4
          }}
        >
          💬 {stats[2].count} {stats[2].label}{stats[2].count === 1 ? '' : 's'}
        </button>
      </div>

      {showComments && (
        <div style={{ marginTop: 10, background: 'rgba(255,255,255,.03)', border: '1px solid var(--card-border)', borderRadius: 10, padding: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>Comments</div>
          {loadingComments ? <div className="spinner" style={{ margin: 8 }} /> : (
            <div style={{ maxHeight: 220, overflowY: 'auto', marginBottom: 10 }}>
              {comments.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No comments yet. Be the first.</div>}
              {comments.map((c, i) => (
                <div key={c._id || i} style={{ display: 'flex', gap: 8, padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,.05)' }}>
                  {c.commenterImage
                    ? <img src={c.commenterImage} alt="" style={{ width: 24, height: 24, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                    : <div style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--primary)', color: '#fff', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        {(c.commenterName || '?').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}
                      </div>}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 600 }}>{c.commenterName || 'Student'}</div>
                    <div style={{ fontSize: 13, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{c.commentText}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{c.createdAt ? new Date(c.createdAt).toLocaleString() : ''}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <textarea
              placeholder="Write a comment..."
              value={commentText}
              rows={2}
              maxLength={1000}
              onChange={e => setCommentText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); postComment(); } }}
              style={{ flex: 1, fontSize: 13, resize: 'vertical' }}
            />
            <button className="btn btn-primary btn-sm" onClick={postComment} disabled={!commentText.trim() || posting}>
              {posting ? 'Posting…' : 'Post'}
            </button>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
            Enter to post · Shift+Enter for a new line · {commentText.length}/1000
          </div>
        </div>
      )}
    </div>
  );
}

function LearningContent() {
  const { session } = useAuth();
  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState('all');
  const [showUpload, setShowUpload] = useState(false);
  const [uploadForm, setUploadForm] = useState({ title: '', category: '#documents', sourceName: '', description: '' });
  const [chosenFile, setChosenFile] = useState(null);
  const [thumbFile, setThumbFile] = useState(null);
  const [hasPending, setHasPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const videoRefs = useRef({});

  const fetchResources = async () => {
    try {
      const res = await api.get('/learning');
      const list = res.data.resources || [];
      setResources(list);
      setHasPending(list.some(r => r.status === 'pending' || r.awaitingReview));
    } catch  {}
    setLoading(false);
  };

  useEffect(() => {
    fetchResources();
  }, []);


  // Records a view or a download and patches the counter in place. Returns the
  // API response so the caller can use the (possibly normalised) file path.
  const handleCount = async (resourceId, kind) => {
    try {
      const res = await api.post(`/learning/${kind}`, { resourceId });
      const field = kind === 'view' ? 'viewCount' : 'downloadCount';
      const count = res.data[field];
      if (typeof count === 'number') {
        setResources(prev => prev.map(r => (r._id === resourceId ? { ...r, [field]: count } : r)));
      }
      return res.data;
    } catch  {
      return null;
    }
  };

  const handleCommentCount = (resourceId, commentCount) => {
    setResources(prev => prev.map(r => (r._id === resourceId ? { ...r, commentCount } : r)));
  };

const deleteResource = async (id) => {
    if (!window.confirm('Delete this resource? This cannot be undone.')) return;
    try {
      await api.delete(`/learning/${id}`);
      setResources(prev => prev.filter(r => r._id !== id));
    } catch  {}
  };

  const submitUpload = async () => {
    if (!uploadForm.title.trim()) return;
    if (!chosenFile) { alert('Please choose a file to share.'); return; }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', chosenFile);
      if (thumbFile) fd.append('thumbnail', thumbFile);
      fd.append('title', uploadForm.title);
      fd.append('description', uploadForm.description);
      fd.append('source', uploadForm.sourceName);
      await api.post('/learning/request', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setShowUpload(false);
      setUploadForm({ title: '', category: '#documents', sourceName: '', description: '' });
      setChosenFile(null);
      setThumbFile(null);
      fetchResources();
    } catch (e) {
      alert(e.response?.data?.error || 'Failed to submit resource.');
    }
    setUploading(false);
  };

  const filtered = activeCategory === 'all' ? resources : resources.filter(r => r.fileType === activeCategory);
  const videoResources = filtered.filter(r => r.fileType === '#videos' || (r.filePath && /\.(mp4|webm|mov)(\?|$)/i.test(r.filePath)));
  const otherResources = filtered.filter(r => !videoResources.includes(r));

  useEffect(() => {
    if (videoResources.length === 0) return;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        const video = entry.target;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      });
    }, { threshold: 0.65 });

    Object.values(videoRefs.current).forEach(v => { if (v) observer.observe(v); });
    return () => observer.disconnect();
  }, [videoResources]);

  if (loading) return <div className="page"><div className="spinner" /></div>;

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title">📚 Learning Resources</h2>
        <button className="btn btn-primary" onClick={() => setShowUpload(true)}>Share Resource</button>
      </div>

      <div className="filters" style={{ marginBottom: 20 }}>
        {CATEGORIES.map(cat => (
          <button key={cat.key} className={`btn btn-sm ${activeCategory === cat.key ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setActiveCategory(cat.key)}>{cat.label}</button>
        ))}
      </div>

      {hasPending && (
        <div style={{ background: 'rgba(245,158,11,.12)', border: '1px solid rgba(245,158,11,.3)', borderRadius: 10, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: 'var(--amber)', fontWeight: 600 }}>
          🔒 Your upload is awaiting review by an admin.
        </div>
      )}

      {videoResources.length > 0 && activeCategory !== '#books' && activeCategory !== '#audios' && (
        <div style={{ marginBottom: 24 }}>
          <h3 style={{ fontFamily: 'Outfit', fontSize: 16, marginBottom: 12 }}>Videos</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {videoResources.map(resource => (
              <div key={resource._id} className="glass" style={{ position: 'relative', borderRadius: 16, overflow: 'hidden', maxWidth: 360 }}>
                <video ref={el => videoRefs.current[resource._id] = el} src={assetUrl(resource.filePath)} muted playsInline style={{ width: '100%', aspectRatio: '9/16', objectFit: 'cover', background: '#000' }} />
                <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: '40px 14px 14px', background: 'linear-gradient(transparent, rgba(0,0,0,.85))' }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>@{resource.uploaderName || 'uploader'}</div>
                  <div style={{ fontSize: 13, marginTop: 2 }}>{resource.title}</div>
                  {resource.description && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{resource.description}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {otherResources.length > 0 && (
        <div>
          {activeCategory === '#videos' ? null : (
            <h3 style={{ fontFamily: 'Outfit', fontSize: 16, marginBottom: 12 }}>{activeCategory === 'all' ? 'Other Resources' : CATEGORIES.find(c => c.key === activeCategory)?.label || 'Resources'}</h3>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
            {otherResources.map(resource => (
              <ResourceCard key={resource._id} resource={resource} session={session} onCount={handleCount} onComment={handleCommentCount} onDelete={deleteResource} />
            ))}
          </div>
        </div>
      )}

      {filtered.length === 0 && (
        <div className="empty glass card">No resources in this category yet.</div>
      )}

      {showUpload && (
        <div className="modal-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }} onClick={() => setShowUpload(false)}>
          <div className="glass" style={{ width: 440, padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }} onClick={e => e.stopPropagation()}>
            <h3 style={{ fontFamily: 'Outfit' }}>Share a Resource</h3>
            <div>
              <label className="lb">Title *</label>
              <input placeholder="e.g. Grade 8 Mathematics Book" value={uploadForm.title} onChange={e => setUploadForm({ ...uploadForm, title: e.target.value })} />
            </div>
            <div>
              <label className="lb">Source (name of the source) *</label>
              <input placeholder="e.g. National Exam 2016, Textbook Unit 3" value={uploadForm.sourceName} onChange={e => setUploadForm({ ...uploadForm, sourceName: e.target.value })} />
            </div>
            <div>
              <label className="lb">Choose File * <span className="text-muted" style={{ fontWeight: 400 }}>— file type is detected automatically</span></label>
              <input
                type="file"
                onChange={(e) => setChosenFile(e.target.files[0] || null)}
                style={{ padding: 8 }}
              />
              {chosenFile && (
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
                  {chosenFile.name} • {(chosenFile.size / 1024 / 1024).toFixed(2)} MB
                </div>
              )}
            </div>
            <div>
              <label className="lb">Thumbnail / Cover (optional)</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setThumbFile(e.target.files[0] || null)}
                style={{ padding: 8 }}
              />
              {thumbFile && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>{thumbFile.name}</div>}
            </div>
            <textarea placeholder="Description (optional)" value={uploadForm.description} onChange={e => setUploadForm({ ...uploadForm, description: e.target.value })} rows={3} />
            <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Resources will be reviewed by an admin before being published.</p>
            <div className="flex gap-2" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowUpload(false)}>Cancel</button>
              <button className="btn btn-primary btn-sm" onClick={submitUpload} disabled={uploading || !uploadForm.title.trim()}>{uploading ? 'Submitting...' : 'Submit for Review'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Learning() {
  return (
  <LearningContent />
);
}
