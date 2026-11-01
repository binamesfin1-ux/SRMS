import { useState, useEffect } from 'react';
import api from '../../api';
import Icon from '../../components/Icon';
import '../pages.css';

function fmtDate(d) { return d ? new Date(d).toLocaleString() : ''; }

const STUDENT_ALL = 'all_students';
const TEACHER_ALL = 'all_teachers';
const STUDENT_KIND = (c) => c === STUDENT_ALL || c.startsWith('grade_');
const TEACHER_KIND = (c) => c === TEACHER_ALL || c === 'homeroom_teachers' || c === 'subject_teachers';

export default function Ads() {
  const [form, setForm] = useState({ title: '', content: '' });
  const [file, setFile] = useState(null);
  const [fileName, setFileName] = useState('');
  const [targets, setTargets] = useState([]);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState('');
  const [created, setCreated] = useState(null);
  const [grades, setGrades] = useState([]);
  const [notices, setNotices] = useState([]);
  const [noticesLoading, setNoticesLoading] = useState(true);
  const [noticeMsg, setNoticeMsg] = useState('');
  const [drafts, setDrafts] = useState({});
  const [replying, setReplying] = useState('');

  useEffect(() => {
    api.get('/admin/platform-announcements')
      .then(r => setNotices(r.data.announcements || []))
      .catch(() => {})
      .finally(() => setNoticesLoading(false));
  }, []);

  const sendReply = async (id) => {
    const body = (drafts[id] || '').trim();
    if (!body) return;
    setReplying(id); setNoticeMsg('');
    try {
      const res = await api.post(`/admin/platform-announcements/${id}/reply`, { body });
      setNotices(prev => prev.map(n => n._id === id ? { ...n, replies: res.data.replies || n.replies } : n));
      setDrafts(prev => ({ ...prev, [id]: '' }));
      setNoticeMsg('Reply sent to the platform owner.');
    } catch (err) {
      setNoticeMsg(err.response?.data?.error || 'Could not send that reply.');
    }
    setReplying('');
  };

  useEffect(() => {
    api.get('/admin/students')
      .then(r => {
        const list = r.data.students || r.data || [];
        const gs = [...new Set(list.map(s => s.grade).filter(g => g != null && g !== ''))].sort((a, b) => a - b);
        setGrades(gs);
      })
      .catch(() => {});
  }, []);

  const handleFile = (e) => {
    const f = e.target.files[0];
    setFile(f);
    setFileName(f ? f.name : '');
  };

  const toggleTarget = (code, kind) => {
    setTargets(prev => {
      let next = prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code];
      if (code === STUDENT_ALL && prev.includes(code) === false) {
        next = next.filter(c => !STUDENT_KIND(c) || c === STUDENT_ALL);
      } else if (kind === 'student' && code !== STUDENT_ALL) {
        next = next.filter(c => c !== STUDENT_ALL);
      }
      if (code === TEACHER_ALL && prev.includes(code) === false) {
        next = next.filter(c => !TEACHER_KIND(c) || c === TEACHER_ALL);
      } else if (kind === 'teacher' && code !== TEACHER_ALL) {
        next = next.filter(c => c !== TEACHER_ALL);
      }
      return next;
    });
  };

  const submit = async (e) => {
    e.preventDefault();
    setSending(true); setMsg('');
    const fd = new FormData();
    fd.append('title', form.title);
    fd.append('content', form.content);
    if (file) fd.append('file', file);
    fd.append('targets', JSON.stringify(targets));
    try {
      const res = await api.post('/admin/ads', fd);
      const n = res.data.notification;
      setCreated({ ...n, _id: n._id || Date.now(), createdAt: n.createdAt || new Date().toISOString() });
      setMsg('Announcement published.');
      setForm({ title: '', content: '' });
      setTargets([]);
      setFileName('');
      setFile(null);
    } catch (err) {
      setMsg(err.response?.data?.error || 'Failed to create announcement.');
    }
    setSending(false);
  };

  const TARGET_OPTIONS = [
    { code: STUDENT_ALL, label: 'All Students', kind: 'student' },
    ...grades.map(g => ({ code: `grade_${g}`, label: `Grade ${g} Students`, kind: 'student' })),
    { separators: true },
    { code: TEACHER_ALL, label: 'All Teachers', kind: 'teacher' },
    { code: 'homeroom_teachers', label: 'Homeroom Teachers', kind: 'teacher' },
    { code: 'subject_teachers', label: 'Subject Teachers', kind: 'teacher' },
  ];

  const fileUrl = created?.filePath ? created.filePath : '';
  const isImage = /\.(jpg|jpeg|png|gif|webp)(\?|$)/i.test(fileUrl);

  return (
    <div className="page fade-in">
      <div className="page-head">
        <div>
          <h2 className="page-title">Announcements</h2>
          <p className="text-muted">Broadcast important updates to students and teachers</p>
        </div>
      </div>

      <div className="glass panel" style={{ marginBottom: 20 }}>
        <div className="panel-title flex items-center gap-2">
          <Icon name="megaphone" size={18} />
          From the platform owner
        </div>
        <p className="text-muted" style={{ fontSize: 13, marginBottom: 12 }}>
          Platform notices sent to your school. Replies go directly to the platform team.
        </p>
        {noticeMsg && (
          <div className={noticeMsg.includes('Could not') ? 'error-text' : 'success-text'} style={{ marginBottom: 10 }}>
            {noticeMsg}
          </div>
        )}
        {noticesLoading ? (
          <div className="spinner" />
        ) : notices.length === 0 ? (
          <div className="empty">No platform notices right now.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {notices.map(n => (
              <div key={n._id} style={{ border: '1px solid var(--card-border)', borderRadius: 12, padding: 14, background: 'var(--surface)' }}>
                <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
                  {n.pinned && <Icon name="star" size={13} />}
                  <strong style={{ fontSize: 15 }}>{n.title}</strong>
                  {n.isRead === false && <span className="tag tag-amber">New</span>}
                  <span className="text-muted" style={{ fontSize: 11.5, marginLeft: 'auto' }}>
                    {fmtDate(n.publishedAt || n.createdAt)}
                  </span>
                </div>
                {n.body && (
                  <p style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap', marginTop: 8 }}>{n.body}</p>
                )}
                {(n.replies || []).length > 0 && (
                  <div style={{ marginTop: 10, borderTop: '1px solid var(--card-border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {n.replies.map(r => (
                      <div key={r._id || `${r.createdAt}-${r.body}`}>
                        <div className="text-muted" style={{ fontSize: 11.5 }}>
                          {r.authorName}{r.authorRole ? ` (${String(r.authorRole).replace(/_/g, ' ')})` : ''} - {fmtDate(r.createdAt)}
                        </div>
                        <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{r.body}</div>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                  <textarea
                    rows={2}
                    placeholder="Reply to the platform owner..."
                    value={drafts[n._id] || ''}
                    onChange={(e) => setDrafts(d => ({ ...d, [n._id]: e.target.value }))}
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => sendReply(n._id)}
                    disabled={replying === n._id || !(drafts[n._id] || '').trim()}
                  >
                    {replying === n._id ? 'Sending...' : 'Reply'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 20 }}>
        <div className="glass panel">
          <div className="panel-title flex items-center gap-2">
            <Icon name="megaphone" size={18} />
            Create Announcement
          </div>
          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label className="lb">Title</label>
              <input
                placeholder="Announcement title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="lb">Content</label>
              <textarea
                rows={4}
                placeholder="Announcement content..."
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="lb">Targets (select one or more)</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 240, overflowY: 'auto', padding: 12, borderRadius: 12, border: '1px solid var(--card-border)', background: 'var(--surface)' }}>
                {TARGET_OPTIONS.map((opt) =>
                  opt.separators ? (
                    <div key="sep" className="text-muted" style={{ fontSize: 12, margin: '4px 0 0', borderTop: '1px solid var(--card-border)', paddingTop: 10, fontWeight: 600 }}>Teachers</div>
                  ) : (
                    <label key={opt.code} className="flex items-center gap-3" style={{ fontSize: 14, cursor: 'pointer', padding: 8, borderRadius: 8, background: targets.includes(opt.code) ? 'rgba(99,102,241,.12)' : 'transparent', transition: 'background .15s' }}>
                      <input
                        type="checkbox"
                        checked={targets.includes(opt.code)}
                        onChange={() => toggleTarget(opt.code, opt.kind)}
                        style={{ width: 18, height: 18 }}
                      />
                      {opt.label}
                    </label>
                  )
                )}
              </div>
            </div>
            <div>
              <label className="lb">Media Attachment (optional)</label>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.gif,.webp,.mp4,.webm,.mov,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip"
                onChange={handleFile}
                style={{ padding: '8px 0' }}
              />
              {fileName && <div className="text-muted mt-2" style={{ fontSize: 13 }}>📎 {fileName}</div>}
            </div>
            {msg && <div className={msg.includes('Failed') ? 'error-text' : 'success-text'}>{msg}</div>}
            <button className="btn btn-primary" disabled={sending}>
              {sending ? 'Publishing...' : 'Publish Announcement'}
            </button>
          </form>
        </div>

        {created && (
          <div className="glass panel">
            <div className="panel-title">Latest Announcement</div>
            <div style={{ marginBottom: 8, fontWeight: 600, fontSize: 16 }}>{created.title}</div>
            <div style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 12 }}>
              {fmtDate(created.createdAt)}
              {' · '}{created.audiences && created.audiences.length
                ? created.audiences.map(a => a.replace(/_/g, ' ')).join(', ')
                : (created.recipientId ? 'Targeted' : 'Broadcast')}
            </div>
            <div style={{ fontSize: 14, lineHeight: 1.6 }}>{created.content}</div>
            {(created.filePath || created.fileName) && (
              <div className="mt-3" style={{ borderTop: '1px solid var(--card-border)', paddingTop: 12 }}>
                {created.filePath && isImage ? (
                  <a href={created.filePath} target="_blank" rel="noopener noreferrer">
                    <img src={created.filePath} alt={created.fileName || 'attachment'} style={{ width: '100%', maxHeight: 280, objectFit: 'contain', borderRadius: 12, border: '1px solid var(--card-border)' }} />
                  </a>
                ) : (
                  <a className="btn btn-outline btn-sm" href={created.filePath} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <Icon name="file" size={14} /> View / Download: {created.fileName || 'attachment'}
                  </a>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
