import React, { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

export default function DiscussionModeration() {
  const [posts, setPosts] = useState([]);
  const [hiddenComments, setHiddenComments] = useState([]);
  const [users, setUsers] = useState([]);
  const [feed, setFeed] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('reported');
  const [msg, setMsg] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({ title: '', body: '' });
  const [commentDrafts, setCommentDrafts] = useState({});
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      const [r, u, f] = await Promise.all([
        api.get('/discussion/admin/review'),
        api.get('/discussion/admin/users'),
        api.get('/discussion/admin/feed'),
      ]);
      setPosts(r.data.posts || []);
      setHiddenComments(r.data.hiddenComments || []);
      setUsers(u.data.users || []);
      setFeed(f.data.posts || []);
    } catch  {}
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const createTopic = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) { setErr('Title is required.'); return; }
    try {
      await api.post('/discussion/admin/posts', { title: form.title, body: form.body });
      setForm({ title: '', body: '' });
      setShowNew(false);
      setErr('');
      setMsg('Discussion topic created.');
      load();
    } catch (er) { setErr(er.response?.data?.error || 'Failed to create topic.'); }
  };

  const reply = async (postId) => {
    const text = (commentDrafts[postId] || '').trim();
    if (!text) return;
    try {
      await api.post(`/discussion/admin/posts/${postId}/comments`, { body: text });
      setCommentDrafts(prev => ({ ...prev, [postId]: '' }));
      load();
    } catch (er) { setMsg(er.response?.data?.error || 'Failed to reply.'); }
  };

  const moderate = async (id, action, isComment = false) => {
    try {
      await api.post(isComment ? `/discussion/admin/comment/${id}` : `/discussion/admin/${id}`, { action });
      setMsg(`Post ${action === 'hidden' ? 'hidden' : action === 'active' ? 'restored' : 'removed'}.`);
      load();
    } catch (e) {
      setMsg(e.response?.data?.error || 'Action failed.');
    }
  };

  const setUserStatus = async (studentId, status) => {
    const reason = status === 'normal' ? '' : window.prompt(`Reason for ${status}:`) || '';
    if (status !== 'normal' && !reason) return;
    try {
      await api.post(`/discussion/admin/user/${studentId}`, { status, reason });
      setMsg(`User ${studentId}: ${status}.`);
      load();
    } catch (e) {
      setMsg(e.response?.data?.error || 'Action failed.');
    }
  };

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  const reportedPosts = posts.filter(p => p.status === 'reported');
  const hiddenPosts = posts.filter(p => p.status === 'hidden');
  const activePosts = posts.filter(p => p.status === 'active');

  const Section = ({ title, count, children }) => (
    <div className="glass panel mb-4">
      <div className="panel-title">{title} <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>({count})</span></div>
      {count === 0 ? <div style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>Nothing here.</div> : children}
    </div>
  );

  return (
    <div className="page fade-in">
      <div className="page-head flex items-center justify-between" style={{ marginBottom: 16 }}>
        <h2 className="page-title" style={{ marginBottom: 0 }}>Discussion Moderation</h2>
        <button className="btn btn-outline btn-sm" onClick={load}>Refresh</button>
      </div>
      {msg && <div className="glass panel mb-4" style={{ borderColor: 'var(--accent)' }}><div className="success-text">{msg}</div></div>}

      <div className="filters" style={{ marginBottom: 14 }}>
        {[
          { key: 'feed', label: 'Feed' },
          { key: 'reported', label: 'Reported' },
          { key: 'hidden', label: 'Hidden' },
          { key: 'active', label: 'Active' },
          { key: 'comments', label: 'Comments' },
          { key: 'users', label: 'Users' },
        ].map(t => (
          <button key={t.key} className={`btn btn-sm ${tab === t.key ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setTab(t.key)}>{t.label} ({t.key === 'feed' ? activePosts.length : t.key === 'reported' ? reportedPosts.length : t.key === 'hidden' ? hiddenPosts.length : t.key === 'active' ? activePosts.length : t.key === 'comments' ? hiddenComments.length : users.length})</button>
        ))}
      </div>

      {tab === 'feed' && (
        <div className="glass panel mb-4">
          <div className="flex items-center justify-between" style={{ marginBottom: 12 }}>
            <div className="panel-title">Discussion Feed
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}> — create topics and reply to students</span>
            </div>
            <button className="btn btn-primary btn-sm" onClick={() => setShowNew(p => !p)}>{showNew ? 'Cancel' : '+ New Topic'}</button>
          </div>

          {showNew && (
            <form onSubmit={createTopic} style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 16 }}>
              <input placeholder="Topic title" value={form.title} maxLength={200}
                onChange={e => setForm({ ...form, title: e.target.value })} />
              <textarea placeholder="Describe the topic (optional)" value={form.body} rows={3}
                onChange={e => setForm({ ...form, body: e.target.value })} />
              {err && <div className="error-text">{err}</div>}
              <div className="flex gap-2">
                <button className="btn btn-primary btn-sm" type="submit">Post Topic</button>
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => setShowNew(false)}>Cancel</button>
              </div>
            </form>
          )}

          {feed.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
              No discussions yet. Create the first topic above.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {feed.map(p => (
                <div key={p._id} className="glass" style={{ padding: 12, borderRadius: 10 }}>
                  <div className="flex justify-between" style={{ gap: 8, marginBottom: 4 }}>
                    <div style={{ flex: 1 }}>
                      <strong style={{ fontSize: 14 }}>{p.title}</strong>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        by {p.authorName}{p.authorType === 'admin' ? ' (Staff)' : ''} • {new Date(p.createdAt).toLocaleString()} • {p.status}
                      </div>
                    </div>
                  </div>
                  {p.body && <p style={{ fontSize: 13, whiteSpace: 'pre-wrap', color: 'var(--text-soft)', marginTop: 4 }}>{p.body}</p>}

                  <div style={{ marginTop: 10, borderTop: '1px solid rgba(255,255,255,.08)', paddingTop: 8 }}>
                    {(p.comments || []).map(c => (
                      <div key={c._id} style={{ marginBottom: 6 }}>
                        <span style={{ fontWeight: 600, fontSize: 12 }}>{c.authorName}</span>
                        {c.authorType === 'admin' && <span style={{ fontSize: 10, color: 'var(--accent)', marginLeft: 4 }}>Staff</span>}
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 6 }}>{new Date(c.createdAt).toLocaleString()}</span>
                        <div style={{ fontSize: 13, color: 'var(--text-soft)' }}>{c.body}</div>
                      </div>
                    ))}
                    <div className="flex gap-2" style={{ marginTop: 6 }}>
                      <input placeholder="Reply to this topic…" maxLength={2000}
                        value={commentDrafts[p._id] || ''}
                        onChange={e => setCommentDrafts(prev => ({ ...prev, [p._id]: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') reply(p._id); }} />
                      <button className="btn btn-primary btn-sm" onClick={() => reply(p._id)}>Reply</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'reported' && (
        <Section title="Reported Posts" count={reportedPosts.length}>
          {reportedPosts.map(p => <PostRow key={p._id} p={p} moderate={moderate} />)}
        </Section>
      )}

      {tab === 'hidden' && (
        <Section title="Hidden Posts" count={hiddenPosts.length}>
          {hiddenPosts.map(p => <PostRow key={p._id} p={p} moderate={moderate} />)}
        </Section>
      )}

      {tab === 'active' && (
        <Section title="Active Posts" count={activePosts.length}>
          {activePosts.map(p => <PostRow key={p._id} p={p} moderate={moderate} />)}
        </Section>
      )}

      {tab === 'comments' && (
        <Section title="Reported / Hidden Comments" count={hiddenComments.length}>
          {hiddenComments.map(c => <CommentRow key={c._id} c={c} moderate={moderate} />)}
        </Section>
      )}

      {tab === 'users' && (
        <Section title="Discussion Members" count={users.length}>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
            Manage student access to the discussion center. Suspended users cannot post/comment until restored; banned users are permanently blocked.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {users.map(u => (
              <div key={u.studentId} className="glass" style={{ padding: '10px 12px', borderRadius: 10, display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: u.online ? 'var(--green)' : 'rgba(255,255,255,.15)' }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{u.name} <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>({u.studentId})</span></div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Grade {u.grade}{u.section ? '-' + u.section : ''}</div>
                </div>
                <span style={{
                  fontSize: 10, padding: '2px 8px', borderRadius: 8,
                  background: u.status === 'normal' ? 'rgba(34,197,94,.15)' : u.status === 'suspended' ? 'rgba(234,179,8,.15)' : 'rgba(239,68,68,.15)',
                  color: u.status === 'normal' ? 'var(--green)' : u.status === 'suspended' ? '#eab308' : 'var(--danger)'
                }}>
                  {u.status === 'normal' ? 'Active' : u.status === 'suspended' ? 'Suspended' : 'Banned'}
                </span>
                {u.reason && <span style={{ fontSize: 10, color: 'var(--text-muted)', maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.reason}</span>}
                <div className="flex gap-2">
                  {u.status !== 'normal' && <button className="btn btn-sm btn-success" onClick={() => setUserStatus(u.studentId, 'normal')}>Restore</button>}
                  {u.status !== 'suspended' && <button className="btn btn-sm btn-ghost" onClick={() => setUserStatus(u.studentId, 'suspended')}>Suspend</button>}
                  {u.status !== 'banned' && <button className="btn btn-sm btn-danger" onClick={() => setUserStatus(u.studentId, 'banned')}>Ban</button>}
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

function PostRow({ p, moderate }) {
  return (
    <div className="glass" style={{ padding: 12, borderRadius: 10, marginBottom: 10 }}>
      <div className="flex justify-between" style={{ gap: 8 }}>
        <div style={{ flex: 1 }}>
          <strong>{p.title}</strong>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            by {p.authorName} • {new Date(p.createdAt).toLocaleString()} • reports: {p.reportCount || 0}
          </div>
          {p.body && <div style={{ fontSize: 13, marginTop: 4 }}>{p.body}</div>}
        </div>
        <div className="flex gap-2">
          {p.status !== 'active' && <button className="btn btn-sm btn-success" onClick={() => moderate(p._id, 'active')}>Restore</button>}
          {p.status !== 'hidden' && <button className="btn btn-sm btn-ghost" onClick={() => moderate(p._id, 'hidden')}>Hide</button>}
          <button className="btn btn-sm btn-danger" onClick={() => moderate(p._id, 'removed')}>Remove</button>
        </div>
      </div>
    </div>
  );
}

function CommentRow({ c, moderate }) {
  return (
    <div className="glass" style={{ padding: 12, borderRadius: 10, marginBottom: 10 }}>
      <div className="flex justify-between" style={{ gap: 8 }}>
        <div style={{ flex: 1 }}>
          <span style={{ fontWeight: 600 }}>{c.authorName}</span>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{new Date(c.createdAt).toLocaleString()} • reports: {c.reportCount || 0} • status: {c.status}</div>
          <div style={{ fontSize: 13, marginTop: 4 }}>{c.body}</div>
        </div>
        <div className="flex gap-2">
          {c.status !== 'active' && <button className="btn btn-sm btn-success" onClick={() => moderate(c._id, 'active', true)}>Restore</button>}
          {c.status !== 'hidden' && <button className="btn btn-sm btn-ghost" onClick={() => moderate(c._id, 'hidden', true)}>Hide</button>}
          <button className="btn btn-sm btn-danger" onClick={() => moderate(c._id, 'removed', true)}>Remove</button>
        </div>
      </div>
    </div>
  );
}
