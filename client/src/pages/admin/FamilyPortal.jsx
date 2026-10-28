import { useState, useEffect, useRef } from 'react';
import api, { WS_URL } from '../../api';
import { VoiceRecorder, VoicePlayer } from '../../components/VoiceMessage';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import '../pages.css';

const REPORT_TAG = { ready: 'tag-green', generating: 'tag-amber', failed: 'tag-red' };

function fmtTime(d) { return d ? new Date(d).toLocaleString() : '—'; }

export default function FamilyPortal() {
  const [threads, setThreads] = useState([]);
  const [active, setActive] = useState(null);
  const [messages, setMessages] = useState([]);
  const [content, setContent] = useState('');
  const [sending, setSending] = useState(false);
  const [threadsLoading, setThreadsLoading] = useState(true);
  const [msg, setMsg] = useState('');

  const [reports, setReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(true);
  const [reportStudent, setReportStudent] = useState('');
  const [semester, setSemester] = useState('1');
  const [requesting, setRequesting] = useState(false);
  const [openReport, setOpenReport] = useState(null);

  const pollTimer = useRef(null);
  const bottomRef = useRef(null);
  // Mirrors `active` so the socket callback can read the open thread without
  // being re-created (and the socket dropped) on every thread switch.
  const activeRef = useRef(null);

  const stopPolling = () => {
    if (pollTimer.current) {
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
  };

  const loadReports = () => {
    api.get('/family/staff/reports')
      .then(res => {
        const list = res.data.reports || [];
        setReports(list);
        if (!list.some(r => r.status === 'generating')) stopPolling();
      })
      .catch(() => {});
  };

  const startPolling = () => {
    if (pollTimer.current) return;
    pollTimer.current = setInterval(() => {
      api.get('/family/staff/reports')
        .then(res => {
          const list = res.data.reports || [];
          setReports(list);
          if (!list.some(r => r.status === 'generating')) stopPolling();
        })
        .catch(() => {});
    }, 3000);
  };

  useEffect(() => {
    api.get('/family/staff/threads')
      .then(res => setThreads(res.data.threads || []))
      .catch(e => setMsg(e.response?.data?.error || 'Failed to load threads.'))
      .finally(() => setThreadsLoading(false));
    api.get('/family/staff/reports')
      .then(res => {
        const list = res.data.reports || [];
        setReports(list);
        setReportsLoading(false);
        if (list.some(r => r.status === 'generating')) startPolling();
      })
      .catch(() => setReportsLoading(false));
    return stopPolling;
  }, []);

  const openThread = async (sid) => {
    activeRef.current = sid;
    setActive(sid); setMsg('');
    setMessages([]);
    markThreadRead(sid);
    try {
      const res = await api.get(`/family/staff/messages/${sid}`);
      setMessages(res.data.messages || []);
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to load messages.');
    }
  };

  useEffect(() => {
    if (bottomRef.current) bottomRef.current.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // This page had no socket at all, so a message from a parent or a student
  // only surfaced on the next manual reload. It listens on the same hub the
  // staff and student chats use and refreshes the thread list on every
  // family_message so unread badges stay honest.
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
      ws.onclose = () => {
        if (!closed) retry = setTimeout(connect, 4000);
      };
      ws.onerror = () => { try { ws.close(); } catch { /* already closing */ } };
      ws.onmessage = (e) => {
        let d;
        try { d = JSON.parse(e.data); } catch { return; }
        if (d.type !== 'family_message' || !d.message) return;
        if (String(activeRef.current || '') === String(d.message.studentId)) {
          setMessages(cur => (cur.some(m => m._id === d.message._id) ? cur : [...cur, d.message]));
        } else {
          setThreads(cur => cur.map(t => (
            t.studentId === d.message.studentId ? { ...t, unread: (t.unread || 0) + 1 } : t
          )));
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      if (ws) ws.close();
    };
  }, []);

  const send = async (e) => {
    e.preventDefault();
    if (!active || !content.trim()) return;
    setSending(true); setMsg('');
    try {
      const res = await api.post(`/family/staff/messages/${active}`, { content: content.trim() });
      setMessages(prev => [...prev, res.data.message]);
      setContent('');
      markThreadRead(active);
    } catch (err) {
      setMsg(err.response?.data?.error || 'Failed to send message.');
    }
    setSending(false);
  };

  const sendVoice = async (formData) => {
    const res = await api.post(`/family/staff/voice/${active}`, formData);
    setMessages(prev => [...prev, res.data.message]);
    markThreadRead(active);
  };

  const markThreadRead = (studentId) => {
    setThreads(prev => prev.map(t => (t.studentId === studentId ? { ...t, unread: 0 } : t)));
  };

  const requestReport = async (e) => {
    e.preventDefault();
    if (!reportStudent.trim()) { setMsg('Enter a student ID to generate a report.'); return; }
    setRequesting(true); setMsg('');
    try {
      await api.post(`/family/staff/report/${reportStudent.trim()}/${semester}`);
      setMsg('Report generation started. Status refreshes automatically.');
      loadReports();
      startPolling();
    } catch (err) {
      setMsg(err.response?.data?.error || 'Failed to request report.');
    }
    setRequesting(false);
  };

  const students = [...threads, ...reports.map(r => ({ studentId: r.studentId, fullName: r.studentName || r.studentId }))]
    .filter((v, i, arr) => arr.findIndex(x => x.studentId === v.studentId) === i);

  return (
    <div className="page fade-in">
      <div className="page-head">
        <div>
          <h2 className="page-title" style={{ marginBottom: 0 }}>Family Portal (Staff)</h2>
          <p className="text-muted">Communicate with parents and generate AI family reports</p>
        </div>
      </div>

      {msg && <div className="glass panel mb-4" style={{ borderColor: msg.includes('Failed') ? 'var(--danger)' : 'var(--accent)' }}>
        <div className={msg.includes('Failed') ? 'error-text' : 'success-text'}>{msg}</div>
      </div>}

      <div className="glass panel mb-4">
        <div className="panel-title">Family Threads</div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
          <div>
            {threadsLoading ? <div className="spinner" /> : threads.length === 0 ? (
              <div className="empty">No family threads yet.</div>
            ) : (
              <div className="flex-col" style={{ gap: 8 }}>
                {threads.map(t => (
                  <button key={t.studentId} className="btn btn-ghost btn-block" style={{ justifyContent: 'space-between', textAlign: 'left', padding: '10px 14px', border: active === t.studentId ? '1px solid var(--primary)' : '1px solid var(--card-border)', borderRadius: 10 }}
                    onClick={() => openThread(t.studentId)}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{t.fullName} <span className="text-muted" style={{ fontSize: 12 }}>({t.studentId})</span></div>
                      <div className="text-muted" style={{ fontSize: 12 }}>Grade {t.grade ?? '—'} · Section {t.section || '—'}</div>
                      {t.last && (
                        <div className="text-muted" style={{ fontSize: 12, marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 260 }}>
                          {t.last.isVoice ? '🎙️ Voice note' : (t.last.content || '').slice(0, 60)}
                        </div>
                      )}
                    </div>
                    {t.unread > 0 && <span className="tag tag-amber">{t.unread} new</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex-col" style={{ gap: 12 }}>
            {!active ? (
              <div className="empty">Select a family thread to read and reply.</div>
            ) : (
              <>
                <div className="flex-col" style={{ gap: 10, maxHeight: 420, overflowY: 'auto', paddingRight: 4 }}>
                  {messages.length === 0 ? <div className="empty">No messages in this thread yet.</div> : messages.map(m => {
                    const mine = m.senderType === 'admin';
                    return (
                      <div key={m._id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%' }}>
                        <div style={{
                          padding: '10px 14px', borderRadius: mine ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                          background: mine ? 'linear-gradient(135deg, #6366f1, #a855f7)' : 'rgba(30,41,59,.9)',
                          border: mine ? 'none' : '1px solid var(--card-border)', color: '#fff'
                        }}>
                          <div style={{ fontSize: 11, opacity: .7, marginBottom: 3 }}>
                            {m.senderName || m.senderType} · {fmtTime(m.createdAt).split(' ').pop()}
                          </div>
                          {m.isVoice ? (
                            <VoicePlayer src={m.filePath || ''} durationSeconds={m.duration} mine={mine} />
                          ) : (
                            <div style={{ fontSize: 14, whiteSpace: 'pre-wrap' }}>{m.content || '—'}</div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  <div ref={bottomRef} />
                </div>
                <form onSubmit={send} className="flex gap-2" style={{ alignItems: 'center' }}>
                  <input value={content} onChange={e => setContent(e.target.value)} placeholder="Type a reply…" disabled={!active} />
                  <VoiceRecorder onSend={sendVoice} disabled={!active} />
                  <button className="btn btn-primary btn-sm" disabled={!active || sending || !content.trim()}>{sending ? 'Sending...' : 'Send'}</button>
                </form>
                <div className="text-muted" style={{ fontSize: 11 }}>
                  Voice notes are recorded in the browser and sent to this family thread. Keep messages factual and school-related.
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="glass panel">
        <div className="panel-title">AI Family Reports</div>

        <div className="glass panel mb-4" style={{ border: '1px solid var(--card-border)' }}>
          <div className="panel-title" style={{ fontSize: 14 }}>Request Report</div>
          <form onSubmit={requestReport} className="flex gap-3" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div style={{ minWidth: 220, flex: 1 }}>
              <label className="lb">Student</label>
              <input list="family-students" value={reportStudent} onChange={e => setReportStudent(e.target.value)} placeholder="Student ID" />
              <datalist id="family-students">
                {students.map(s => <option key={s.studentId} value={s.studentId}>{s.fullName}</option>)}
              </datalist>
            </div>
            <div>
              <label className="lb">Semester</label>
              <select value={semester} onChange={e => setSemester(e.target.value)}>
                <option value="1">Semester 1</option>
                <option value="2">Semester 2</option>
              </select>
            </div>
            <button className="btn btn-primary btn-sm" disabled={requesting}>{requesting ? 'Generating...' : 'Generate Report'}</button>
          </form>
        </div>

        {reportsLoading ? <div className="spinner" /> : reports.length === 0 ? (
          <div className="empty">No reports generated yet.</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Student</th><th>Semester</th><th>Year</th><th>Status</th><th>Created</th><th></th></tr>
              </thead>
              <tbody>
                {reports.map(r => (
                  <tr key={r._id}>
                    <td style={{ fontWeight: 600 }}>{r.studentName || r.studentId} <span className="text-muted" style={{ fontSize: 12 }}>({r.studentId})</span></td>
                    <td>{r.semester}</td>
                    <td>{r.academicYear || '—'}</td>
                    <td>
                      <span className={`tag ${REPORT_TAG[r.status] || 'tag-blue'}`}>{r.status}</span>
                      {r.status === 'failed' && r.error && <div className="text-muted" style={{ fontSize: 11 }}>{r.error}</div>}
                    </td>
                    <td>{fmtTime(r.createdAt)}</td>
                    <td>
                      {r.status === 'ready' && (
                        <button className="btn btn-ghost btn-sm" onClick={() => setOpenReport(openReport === r._id ? null : r._id)}>
                          {openReport === r._id ? 'Hide' : 'View'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {openReport && (() => {
          const r = reports.find(x => x._id === openReport);
          if (!r) return null;
          return (
            <div className="glass panel mt-4" style={{ borderColor: 'var(--primary)' }}>
              <div className="panel-title" style={{ fontSize: 14 }}>Report — {r.studentName || r.studentId} · Sem {r.semester} · {r.academicYear || '—'}</div>
              <div className="report-body" dangerouslySetInnerHTML={{ __html: sanitizeHtml(r.html || '<div>No content.</div>') }} />
            </div>
          );
        })()}
      </div>
    </div>
  );
}