import React, { useState, useEffect } from 'react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useCall } from '../../components/CallSystem';
import '../pages.css';

export default function Discussion() {
  const { session } = useAuth();
  const call = useCall();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({ title: '', body: '' });
  const [error, setError] = useState('');
  const [commentDrafts, setCommentDrafts] = useState({});
  const [members, setMembers] = useState([]);
  const [showCallPicker, setShowCallPicker] = useState(false);

  const load = async () => {
    try {
      const res = await api.get('/discussion');
      setPosts(res.data.posts || []);
      setError('');
    } catch (e) {
      // Swallowing this made a 401/403/500 look exactly like an empty feed,
      // which is why the page appeared to "show nothing" with no explanation.
      setPosts([]);
      setError(e.response?.data?.error
        || (e.response?.status === 403 ? 'Your account cannot access the community board right now.'
          : e.response?.status === 401 ? 'Your session expired. Please sign in again.'
            : 'Could not load discussions. Please try again.'));
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
    setMembers(call.callMembers);
    // refresh members so the call picker stays fresh
    const iv = setInterval(() => api.get('/discussion/members').then(r => setMembers(r.data.members || [])).catch(() => {}), 20000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    setMembers(call.callMembers);
  }, [call.callMembers]);

  const createPost = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) { setError('Title is required.'); return; }
    try {
      await api.post('/discussion', { title: form.title, body: form.body });
      setForm({ title: '', body: '' });
      setShowNew(false);
      setError('');
      load();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to post.');
    }
  };

  const addComment = async (postId) => {
    const text = (commentDrafts[postId] || '').trim();
    if (!text) return;
    try {
      await api.post(`/discussion/${postId}/comments`, { body: text });
      setCommentDrafts(prev => ({ ...prev, [postId]: '' }));
      load();
    } catch (err) {
      window.alert(err.response?.data?.error || 'Failed to comment.');
    }
  };

  const reportPost = async (postId) => {
    if (!window.confirm('Report this post to moderators?')) return;
    try { await api.post(`/discussion/${postId}/report`); window.alert('Post reported.'); } catch  {}
  };

  const reportComment = async (cid) => {
    try { await api.post(`/discussion/comments/${cid}/report`); window.alert('Comment reported.'); } catch  {}
  };

  const startCall = (member) => {
    call.setIdentity(session.student_id, 'student');
    call.startOutgoing({ ...member, callerName: `${session.first_name} ${session.last_name}` });
    setShowCallPicker(false);
  };

  const canDeletePost = (p) => p.authorId === session.student_id && p.authorType === 'student';
  const deletePost = async (postId) => {
    if (!window.confirm('Delete this post?')) return;
    try { await api.delete(`/discussion/${postId}`); load(); } catch  { window.alert('Only your own posts can be deleted.'); }
  };
  const deleteComment = async (postId, cid, authorType, authorId) => {
    if (authorType === 'student' && authorId === session.student_id) {
      try { await api.delete(`/discussion/comments/${cid}`); load(); } catch  {}
    }
  };

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  return (
    <div className="page fade-in">
      <div className="page-head flex items-center justify-between" style={{ marginBottom: 16 }}>
        <h2 className="page-title" style={{ marginBottom: 0 }}>Discussion Center</h2>
        <div className="flex gap-2">
          <button className="btn btn-outline btn-sm" onClick={() => setShowCallPicker(true)}>📞 Start a Call</button>
          <button className="btn btn-primary btn-sm" onClick={() => setShowNew(p => !p)}>{showNew ? 'Cancel' : '+ New Post'}</button>
        </div>
      </div>

      {showNew && (
        <div className="glass panel mb-4">
          <form onSubmit={createPost} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <input placeholder="Post title" value={form.title} maxLength={200}
              onChange={e => setForm({ ...form, title: e.target.value })} />
            <textarea placeholder="What's on your mind? (optional)" value={form.body} rows={3}
              onChange={e => setForm({ ...form, body: e.target.value })} />
            {error && <div className="error-text">{error}</div>}
            <div className="flex gap-2">
              <button className="btn btn-primary btn-sm" type="submit">Post</button>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setShowNew(false)}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {showCallPicker && (
        <div className="modal-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1500 }} onClick={() => setShowCallPicker(false)}>
          <div className="glass" style={{ width: 380, padding: 20, borderRadius: 14 }} onClick={e => e.stopPropagation()}>
            <h3 style={{ fontFamily: 'Outfit', marginBottom: 12 }}>Call a Member</h3>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
              Audio &amp; video chat with an online member. Calls are peer-to-peer and private.
            </p>
            {members.filter(m => !(m.userType === 'student' && m.userId === session.student_id)).length === 0 ? (
              <div className="empty">No other members are online right now.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 320, overflowY: 'auto' }}>
                {members.filter(m => !(m.userType === 'student' && m.userId === session.student_id)).map(m => (
                  <button key={`${m.userType}-${m.userId}`} onClick={() => startCall(m)}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.1)', color: 'inherit', cursor: 'pointer', textAlign: 'left' }}>
                    <span style={{ width: 34, height: 34, borderRadius: '50%', background: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}>👤</span>
                    <span style={{ flex: 1 }}>
                      <span style={{ fontWeight: 600, display: 'block' }}>{m.name}</span>
                      <span style={{ fontSize: 11, color: 'var(--green)' }}>● Online {m.role ? '(Teacher/Admin)' : ''}</span>
                    </span>
                    <span>📞</span>
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowCallPicker(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {error ? (
        <div className="glass panel empty" style={{ color: 'var(--danger)' }}>
          {error}
          <div style={{ marginTop: 10 }}>
            <button className="btn btn-outline btn-sm" onClick={load}>Retry</button>
          </div>
        </div>
      ) : posts.length === 0 ? (
        <div className="glass panel empty">No discussions yet. Start a conversation!</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {posts.map(p => (
            <div key={p._id} className="glass panel">
              <div className="flex items-center justify-between" style={{ marginBottom: 6 }}>
                <div className="flex items-center" style={{ gap: 8 }}>
                  <span style={{ width: 30, height: 30, borderRadius: '50%', background: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13 }}>👤</span>
                  <div>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{p.authorName}</span>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{new Date(p.createdAt).toLocaleString()}{p.authorType === 'admin' ? ' • Staff' : ''}</div>
                  </div>
                </div>
                <div className="flex gap-2">
                  {canDeletePost(p) && <button className="btn btn-sm btn-danger" onClick={() => deletePost(p._id)}>Delete</button>}
                  <button className="btn btn-sm btn-ghost" onClick={() => reportPost(p._id)} title="Report">Report</button>
                </div>
              </div>
              <h3 style={{ fontSize: 16, marginBottom: 4, fontFamily: 'Outfit' }}>{p.title}</h3>
              {p.body && <p style={{ fontSize: 14, whiteSpace: 'pre-wrap', color: 'var(--text-soft)' }}>{p.body}</p>}
              {p.mediaUrl && <img src={p.mediaUrl} alt="" style={{ maxWidth: '100%', borderRadius: 10, marginTop: 6, maxHeight: 320 }} />}

              <div style={{ marginTop: 12, borderTop: '1px solid rgba(255,255,255,.08)', paddingTop: 10 }}>
                {p.comments && p.comments.map(c => (
                  <div key={c._id} style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'flex-start' }}>
                    <span style={{ flex: 1 }}>
                      <span style={{ fontWeight: 600, fontSize: 12 }}>{c.authorName}</span>{c.authorType === 'admin' && <span style={{ fontSize: 10, color: 'var(--accent)', marginLeft: 4 }}>Staff</span>}
                      <div style={{ fontSize: 13, color: 'var(--text-soft)' }}>{c.body}</div>
                    </span>
                    {c.authorType === 'student' && c.authorId === session.student_id && (
                      <button className="btn btn-sm btn-ghost" onClick={() => deleteComment(p._id, c._id, c.authorType, c.authorId)}>✕</button>
                    )}
                    <button className="btn btn-sm btn-ghost" title="Report" onClick={() => reportComment(c._id)}>🗂</button>
                  </div>
                ))}
                <div className="flex gap-2" style={{ marginTop: 6 }}>
                  <input placeholder="Write a comment…" value={commentDrafts[p._id] || ''} maxLength={2000}
                    onChange={e => setCommentDrafts(prev => ({ ...prev, [p._id]: e.target.value }))}
                    onKeyDown={e => { if (e.key === 'Enter') addComment(p._id); }} />
                  <button className="btn btn-primary btn-sm" onClick={() => addComment(p._id)}>Comment</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
