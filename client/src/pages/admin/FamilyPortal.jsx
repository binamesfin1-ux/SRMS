import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import api, { WS_URL } from '../../api';
import Icon from '../../components/Icon';
import { VoiceRecorder, VoicePlayer } from '../../components/VoiceMessage';
import '../pages.css';
import '../../components/premium.css';
import '../parent/familyPortal.css';

const TYPE_META = {
  frequent_absence: { label: 'Frequent absences', icon: '📋' },
  low_marks: { label: 'Low marks', icon: '📉' },
  grade_decline: { label: 'Grade decline', icon: '📊' },
  unacknowledged_absence: { label: 'Unanswered absence alert', icon: '🔔' }
};

const SEVERITY_LABEL = { watch: 'Watch', high: 'High', critical: 'Critical' };
const SEVERITY_COLOR = { watch: 'var(--amber)', high: '#f97316', critical: 'var(--danger)' };
const SEVERITY_ORDER = { critical: 0, high: 1, watch: 2 };

function initials(text = '') {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() || '')
    .join('') || '?';
}

function fmtTime(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function fmtDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function isOpen(report) {
  return report.status !== 'acknowledged' && report.status !== 'dismissed' && report.status !== 'resolved';
}

export default function FamilyPortal() {
  const location = useLocation();
  // The dedicated conversations workspace lives one segment below this page in
  // whichever staff tree opened it (/admin, /teacher, /academics, /registrar).
  const portalPath = location.pathname.replace(/\/+$/, '') || '/';

  const [threads, setThreads] = useState([]);
  const [active, setActive] = useState(null);
  const [messages, setMessages] = useState([]);
  const [content, setContent] = useState('');
  const [sending, setSending] = useState(false);
  const [threadsLoading, setThreadsLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [msgError, setMsgError] = useState(false);

  const [attention, setAttention] = useState([]);
  const [attentionLoading, setAttentionLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [genSemester, setGenSemester] = useState(1);
  const [statusFilter, setStatusFilter] = useState('open');
  const [severityFilter, setSeverityFilter] = useState('all');

  const bottomRef = useRef(null);
  const activeRef = useRef(null);

  const notify = (text, error = false) => {
    setMsg(text);
    setMsgError(error);
  };

  const loadThreads = () => {
    api.get('/family/staff/threads')
      .then(res => {
        const next = res.data.threads || [];
        // The open conversation is being read on screen, so it must never
        // keep an unread badge after a live message arrives.
        setThreads(activeRef.current
          ? next.map(t => (String(t.studentId) === String(activeRef.current) ? { ...t, unread: 0 } : t))
          : next);
      })
      .catch(e => notify(e.response?.data?.error || 'Failed to load family threads.', true))
      .finally(() => setThreadsLoading(false));
  };

  const loadAttention = () => {
    setAttentionLoading(true);
    api.get('/family/staff/attention-reports')
      .then(res => setAttention(res.data.reports || []))
      .catch(e => notify(e.response?.data?.error || 'Failed to load attention reports.', true))
      .finally(() => setAttentionLoading(false));
  };

  useEffect(() => {
    loadThreads();
    loadAttention();
  }, []);

  const openThread = async (studentId) => {
    activeRef.current = studentId;
    setActive(studentId);
    setMessages([]);
    notify('');
    setThreads(prev => prev.map(t => (t.studentId === studentId ? { ...t, unread: 0 } : t)));
    try {
      const res = await api.get(`/family/staff/messages/${studentId}`);
      setMessages(res.data.messages || []);
    } catch (e) {
      notify(e.response?.data?.error || 'Failed to load this conversation.', true);
    }
  };

  useEffect(() => {
    if (bottomRef.current) bottomRef.current.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Live updates: a message from a parent or student updates the open thread,
  // and the list badge when another thread receives it.
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return undefined;

    let ws;
    let closed = false;
    let retry;

    const connect = () => {
      if (closed) return;
      try {
        ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}&portal=admin`);
      } catch {
        retry = setTimeout(connect, 4000);
        return;
      }
      ws.onclose = () => { if (!closed) retry = setTimeout(connect, 4000); };
      ws.onerror = () => { try { ws.close(); } catch { /* already closing */ } };
      ws.onmessage = (event) => {
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        if (data.type !== 'family_message' || !data.message) return;
        const isActive = String(activeRef.current || '') === String(data.message.studentId);
        if (isActive) {
          setMessages(cur => (cur.some(m => m._id === data.message._id) ? cur : [...cur, data.message]));
          // Opening the thread marks its messages read on the server. Do the
          // same for a live frame so the badge does not return on reload.
          api.get(`/family/staff/messages/${data.message.studentId}`)
            .then(res => setMessages(res.data.messages || []))
            .catch(() => {});
        }
        // A brand-new family thread may not be in the list yet, so always
        // refetch instead of only updating threads that already exist.
        loadThreads();
      };
    };

    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      if (ws) ws.close();
    };
  }, []);

  const send = async (event) => {
    event.preventDefault();
    if (!active || !content.trim()) return;
    setSending(true);
    notify('');
    try {
      const res = await api.post(`/family/staff/messages/${active}`, { content: content.trim() });
      setMessages(prev => [...prev, res.data.message]);
      setContent('');
      loadThreads();
    } catch (e) {
      notify(e.response?.data?.error || 'Failed to send message.', true);
    }
    setSending(false);
  };

  const sendVoice = async (formData) => {
    if (!active) return;
    try {
      const res = await api.post(`/family/staff/voice/${active}`, formData);
      setMessages(prev => [...prev, res.data.message]);
      loadThreads();
    } catch (e) {
      notify(e.response?.data?.error || 'Failed to send the voice note.', true);
    }
  };

  const generateAttention = async () => {
    setGenerating(true);
    notify('');
    try {
      const res = await api.post('/family/staff/attention-reports/generate', {
        semester: genSemester
      });
      notify(`Generated ${res.data.generated} attention report${res.data.generated === 1 ? '' : 's'}.`);
      loadAttention();
    } catch (e) {
      notify(e.response?.data?.error || 'Failed to generate attention reports.', true);
    }
    setGenerating(false);
  };

  const filteredAttention = useMemo(() => {
    return attention
      .filter(r => (statusFilter === 'open' ? isOpen(r) : true))
      .filter(r => (severityFilter === 'all' ? true : r.severity === severityFilter))
      .sort((a, b) => {
        const sev = (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3);
        if (sev !== 0) return sev;
        return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      });
  }, [attention, statusFilter, severityFilter]);

  const openCount = attention.filter(isOpen).length;
  const criticalCount = attention.filter(r => isOpen(r) && r.severity === 'critical').length;
  const unreadCount = threads.reduce((total, thread) => total + (thread.unread || 0), 0);
  const activeReport = attention.find(report => report.studentId === active);
  const activeThread = threads.find(t => t.studentId === active) || (activeReport ? {
    studentId: activeReport.studentId,
    fullName: activeReport.studentName,
    grade: activeReport.grade,
    section: activeReport.section
  } : null);

  return (
    <div className="pm-page fade-in">
      <section className="pm-hero">
        <div className="pm-hero-copy">
          <span className="pm-kicker"><span className="pm-kicker-dot" />Staff workspace</span>
          <h1 className="pm-title">Family portal</h1>
          <p className="pm-subtitle">
            Talk to families and follow up on the students the system has flagged for frequent absence,
            low marks, grade decline or an unanswered absence alert.
          </p>
          <div className="pm-chips">
            <span className={`pm-chip ${unreadCount ? 'is-warning' : 'is-ok'}`}>
              <Icon name={unreadCount ? 'bell' : 'checkCircle'} size={13} />
              {unreadCount ? `${unreadCount} unread` : 'Inbox clear'}
            </span>
            <span className="pm-chip">{openCount} students flagged</span>
          </div>
        </div>
      </section>

      <div className="pm-stat-grid">
        <div className="pm-stat pm-tone-blue">
          <span className="pm-stat-icon"><Icon name="chat" size={18} /></span>
          <div className="pm-stat-body">
            <span className="pm-stat-value">{threads.length}</span>
            <span className="pm-stat-label">Family threads</span>
            <span className="pm-stat-hint">Conversations with families</span>
          </div>
        </div>
        <div className={`pm-stat ${unreadCount ? 'pm-tone-amber' : 'pm-tone-green'}`}>
          <span className="pm-stat-icon"><Icon name={unreadCount ? 'bell' : 'checkCircle'} size={18} /></span>
          <div className="pm-stat-body">
            <span className="pm-stat-value">{unreadCount}</span>
            <span className="pm-stat-label">Unread messages</span>
            <span className="pm-stat-hint">{unreadCount ? 'Waiting for a reply' : 'All caught up'}</span>
          </div>
        </div>
        <div className={`pm-stat ${openCount ? 'pm-tone-red' : 'pm-tone-green'}`}>
          <span className="pm-stat-icon"><Icon name="alert" size={18} /></span>
          <div className="pm-stat-body">
            <span className="pm-stat-value">{openCount}</span>
            <span className="pm-stat-label">Students flagged</span>
            <span className="pm-stat-hint">Open attention reports</span>
          </div>
        </div>
        <div className={`pm-stat ${criticalCount ? 'pm-tone-red' : 'pm-tone-violet'}`}>
          <span className="pm-stat-icon"><Icon name="alertTriangle" size={18} /></span>
          <div className="pm-stat-body">
            <span className="pm-stat-value">{criticalCount}</span>
            <span className="pm-stat-label">Critical flags</span>
            <span className="pm-stat-hint">Need urgent follow-up</span>
          </div>
        </div>
      </div>

      {msg && <div className={`alert ${msgError ? 'alert-error' : 'alert-info'}`}>{msg}</div>}

      <div className="fp-split fp-messaging">
        <div className="pm-panel">
          <div className="fp-section-head" style={{ margin: '0 0 12px' }}>
            <div>
              <h2 className="fp-section-title" style={{ fontSize: 15 }}>Family threads</h2>
              <p className="fp-section-sub">Choose a family to read and reply.</p>
            </div>
            <div className="fp-row">
              <Link className="btn btn-outline btn-sm" to={portalPath + '/chat'}>Open conversations</Link>
              <button className="btn btn-ghost btn-sm" onClick={loadThreads} disabled={threadsLoading}>Refresh</button>
            </div>
          </div>

          {threadsLoading ? (
            <div className="spinner spinner-sm" />
          ) : threads.length === 0 ? (
            <div className="fp-empty">
              <div className="fp-empty-icon" aria-hidden="true">💬</div>
              <div className="fp-empty-title">No family threads yet</div>
              <div className="fp-empty-hint">A thread starts when a parent or student messages the school.</div>
            </div>
          ) : (
            <div className="fp-thread-list">
              {threads.map(thread => (
                <button
                  key={thread.studentId}
                  type="button"
                  className={`fp-thread${active === thread.studentId ? ' is-active' : ''}`}
                  onClick={() => openThread(thread.studentId)}
                >
                  <span className="fp-thread-avatar">{initials(thread.fullName || thread.studentId)}</span>
                  <span className="fp-thread-main">
                    <span className="fp-thread-name" style={{ display: 'block' }}>
                      {thread.fullName || thread.studentId}
                      <span> ({thread.studentId})</span>
                    </span>
                    <span className="fp-thread-sub" style={{ display: 'block' }}>
                      Grade {thread.grade ?? '—'}{thread.section ? ` · Section ${thread.section}` : ''}
                    </span>
                    {thread.last && (
                      <span className="fp-thread-preview" style={{ display: 'block' }}>
                        {thread.last.isVoice ? '🎙️ Voice note' : (thread.last.content || 'No messages yet')}
                      </span>
                    )}
                  </span>
                  {thread.unread > 0 && <span className="fp-badge">{thread.unread}</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="pm-panel fp-conversation">
          <div className="fp-section-head" style={{ margin: '0 0 12px' }}>
            <div>
              <h2 className="fp-section-title" style={{ fontSize: 15 }}>
                {activeThread ? (activeThread.fullName || activeThread.studentId) : 'Conversation'}
              </h2>
              <p className="fp-section-sub">
                {activeThread
                  ? `${activeThread.studentId} · Grade ${activeThread.grade ?? '—'}${activeThread.section ? ` · Section ${activeThread.section}` : ''}`
                  : 'Select a family thread to read and reply.'}
              </p>
            </div>
          </div>

          {!active ? (
            <div className="fp-empty">
              <div className="fp-empty-icon" aria-hidden="true">✉️</div>
              <div className="fp-empty-title">No conversation selected</div>
              <div className="fp-empty-hint">Pick a family from the list to see the messages and reply.</div>
            </div>
          ) : (
            <>
              <div className="fp-chat">
                {messages.length === 0 ? (
                  <div className="fp-muted">No messages in this thread yet. Send the first one below.</div>
                ) : messages.map(message => {
                  const mine = message.senderType === 'admin';
                  return (
                    <div key={message._id} className={`fp-bubble-row${mine ? ' is-mine' : ''}`}>
                      <div className="fp-bubble">
                        <div className="fp-bubble-meta">
                          {message.senderName || message.senderType} · {fmtTime(message.createdAt)}
                        </div>
                        {message.isVoice ? (
                          <VoicePlayer
                            src={message.filePath || ''}
                            durationSeconds={message.durationSeconds || message.duration}
                            mine={mine}
                          />
                        ) : (
                          <div className="fp-bubble-text">{message.content || '—'}</div>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              <form className="fp-composer" onSubmit={send}>
                <input
                  value={content}
                  onChange={event => setContent(event.target.value)}
                  placeholder="Write a reply…"
                  aria-label="Reply to family"
                />
                <VoiceRecorder onSend={sendVoice} disabled={!active} />
                <button className="btn btn-primary btn-sm" disabled={sending || !content.trim()}>
                  {sending ? 'Sending…' : 'Send'}
                </button>
              </form>
              <div className="fp-composer-note">
                Voice notes are recorded in the browser and sent to this family thread. Keep messages factual and school-related.
              </div>
            </>
          )}
        </div>
      </div>

      <div className="fp-section-head">
        <div>
          <h2 className="fp-section-title">
            Students needing attention
            {openCount > 0 && <span className="fp-count">{openCount}</span>}
          </h2>
          <p className="fp-section-sub">
            Generated automatically every day at 02:00 from attendance and marks. Run it now to refresh after new data.
          </p>
        </div>
        <div className="fp-row">
          <div className="fp-tabs" role="tablist" aria-label="Report status">
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'open'}
              className={`fp-tab${statusFilter === 'open' ? ' is-active' : ''}`}
              onClick={() => setStatusFilter('open')}
            >
              Open{openCount ? ` (${openCount})` : ''}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'all'}
              className={`fp-tab${statusFilter === 'all' ? ' is-active' : ''}`}
              onClick={() => setStatusFilter('all')}
            >
              All
            </button>
          </div>
          <select value={severityFilter} onChange={event => setSeverityFilter(event.target.value)} aria-label="Filter by severity">
            <option value="all">All severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="watch">Watch</option>
          </select>
          <select value={genSemester} onChange={event => setGenSemester(Number(event.target.value))} aria-label="Semester to check">
            <option value={1}>Semester 1</option>
            <option value={2}>Semester 2</option>
          </select>
          <button className="btn btn-primary btn-sm" onClick={generateAttention} disabled={generating}>
            {generating ? 'Generating…' : 'Run now'}
          </button>
        </div>
      </div>

      {attentionLoading ? (
        <div className="fp-grid fp-grid--attention">
          <div className="fp-skeleton" />
          <div className="fp-skeleton" />
          <div className="fp-skeleton" />
        </div>
      ) : filteredAttention.length === 0 ? (
        <div className="pm-panel">
          <div className="fp-empty">
            <div className="fp-empty-icon" aria-hidden="true">✅</div>
            <div className="fp-empty-title">No students need attention</div>
            <div className="fp-empty-hint">
              Nothing matches this filter. Run the check after attendance or marks are updated, or switch to All.
            </div>
          </div>
        </div>
      ) : (
        <div className="fp-grid fp-grid--attention">
          {filteredAttention.slice(0, 60).map(report => {
            const meta = TYPE_META[report.type] || { label: report.type, icon: '🔔' };
            const open = isOpen(report);
            return (
              <article
                key={report._id}
                className="fp-card fp-card--attention"
                style={{ '--sev-color': open ? (SEVERITY_COLOR[report.severity] || 'var(--amber)') : 'var(--divider)' }}
              >
                <div className="fp-attention-head">
                  <span className="fp-attention-icon" aria-hidden="true">{meta.icon}</span>
                  <div style={{ minWidth: 0 }}>
                    <div className="fp-attention-title">{report.studentName || report.studentId}</div>
                    <div className="fp-attention-child">
                      {meta.label} · Grade {report.grade ?? '—'}
                      {report.section ? ` · ${report.section}` : ''}
                    </div>
                  </div>
                  <span className={`fp-pill ${open ? `fp-pill--${report.severity || 'watch'}` : report.status === 'resolved' ? 'fp-pill--muted' : 'fp-pill--ok'}`} style={{ marginLeft: 'auto' }}>
                    {open
                      ? (SEVERITY_LABEL[report.severity] || report.severity)
                      : report.status === 'resolved' ? 'Resolved' : 'Acknowledged'}
                  </span>
                </div>

                <p className="fp-attention-body">{report.body || report.title}</p>

                {Array.isArray(report.triggers) && report.triggers.length > 0 && (
                  <div className="fp-triggers">
                    {report.triggers.map((trigger, index) => (
                      <span className="fp-trigger" key={`${trigger.kind || 'trigger'}-${index}`}>
                        {trigger.label}: <b>{typeof trigger.value === 'number' ? Math.round(trigger.value * 100) / 100 : trigger.value}</b>
                      </span>
                    ))}
                  </div>
                )}

                <div className="fp-attention-foot">
                  <span className="fp-attention-date">{fmtDate(report.createdAt)}</span>
                  <button className="btn btn-ghost btn-sm" onClick={() => openThread(report.studentId)}>
                    Message family
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
