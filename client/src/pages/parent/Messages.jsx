import { useState, useEffect, useRef } from 'react';
import { WS_URL } from '../../api';
import api from '../../api';
import { VoiceRecorder, VoicePlayer } from '../../components/VoiceMessage';
import FamilySearch from '../../components/FamilySearch';
import '../pages.css';

export default function ParentMessages() {
  const [threads, setThreads] = useState([]);
  const [active, setActive] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [highlightId, setHighlightId] = useState(null);
  const bottomRef = useRef(null);
  // The socket effect opens once and would otherwise freeze `active` at its
  // first-render value (null), so reads go through this ref instead.
  const activeRef = useRef(null);

  useEffect(() => {
    api.get('/family/threads')
      .then(res => setThreads(res.data.threads || []))
      .catch(() => setError('Could not load your message threads.'));
  }, []);

  // One socket for the whole page, opened once.
//
// This used to open `new WebSocket(WS_URL)` with no token and then try to
// authenticate by sending a `register` frame, which the hub does not implement:
// the connection was rejected and closed straight away, so nothing the school
// sent ever arrived live and a message only showed up after a page refresh. The
// hub authenticates from the query string, exactly as the staff and student
// chats do.
useEffect(() => {
  const token = localStorage.getItem('token');
  if (!token) return undefined;

  let ws;
  let closed = false;
  let retry;

  const connect = () => {
    if (closed) return;
    try {
      ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}&portal=parent`);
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
      // Only append when the frame belongs to the thread on screen. A message
      // for another child must update the sidebar, not the open conversation.
      if (activeRef.current && d.studentId === activeRef.current.studentId) {
        setMessages(prev => (prev.some(m => m._id === d.message._id) ? prev : [...prev, d.message]));
      }
      api.get('/family/threads').then(r => setThreads(r.data.threads || [])).catch(() => {});
    };
  };

  connect();
  return () => {
    closed = true;
    if (retry) clearTimeout(retry);
    if (ws) ws.close();
  };
}, []);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  const openThread = async (t) => {
    setActive(t);
    activeRef.current = t;
    setError('');
    const res = await api.get(`/family/messages/${t.studentId}`).catch(() => null);
    setMessages(res ? res.data.messages || [] : []);
  };

  // A search hit carries the studentId, so the right thread opens even when it
  // is not the one currently selected.
  const jumpToHit = async (hit) => {
    setHighlightId(hit._id);
    if (!active || active.studentId !== hit.studentId) {
      const found = threads.find(t => t.studentId === hit.studentId);
      const target = found || { studentId: hit.studentId, fullName: hit.studentName };
      await openThread(target);
    }
  };

  useEffect(() => {
    if (!highlightId) return;
    const el = document.getElementById(`msg-${highlightId}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const t = setTimeout(() => setHighlightId(null), 2500);
    return () => clearTimeout(t);
  }, [highlightId, messages]);

  const send = async () => {
    if (!text.trim() || !active) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.post(`/family/messages/${active.studentId}`, { content: text.trim() });
      setMessages(prev => [...prev, res.data.message]);
      setText('');
    } catch (e) {
      setError(e?.response?.data?.error || 'Message could not be sent.');
    }
    setBusy(false);
  };

  const sendVoice = async (formData) => {
    const res = await api.post(`/family/voice/${active.studentId}`, formData);
    setMessages(prev => [...prev, res.data.message]);
  };

  return (
    <div className="page fade-in">
      <h2 className="page-title">Family Messages</h2>
      <div className="glass panel" style={{ marginBottom: 16 }}>
        <FamilySearch onPick={jumpToHit} />
      </div>
      {threads.length === 0 ? <div className="empty">No message threads yet. Messages from your child's school will appear here.</div> : (
        <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 20 }} className="respons-grid">
          <div className="glass panel">
            <div className="panel-title">Threads</div>
            {threads.map(t => (
              <button key={t.studentId} className={`btn btn-ghost btn-block${active && active.studentId === t.studentId ? ' active' : ''}`}
                style={{ textAlign: 'left', marginBottom: 8 }}
                onClick={() => openThread(t)}>
                <div><strong>{t.fullName}</strong> {t.unread > 0 && <span className="text-muted">({t.unread} new)</span>}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Grade {t.grade}{t.section ? ` · ${t.section}` : ''}</div>
                {t.last && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{t.last.isVoice ? '🎙️ Voice note' : (t.last.content || '').slice(0, 60)}</div>}
              </button>
            ))}
          </div>

          <div className="glass panel" style={{ minHeight: 420, display: 'flex', flexDirection: 'column' }}>
            <div className="panel-title">{active ? `Messages · ${active.fullName}` : 'Select a thread'}</div>
            {active && (
              <>
                <div style={{ flex: 1, overflowY: 'auto', maxHeight: 420, padding: '4px 2px' }}>
                  {messages.length === 0 && <div className="empty">No messages yet.</div>}
                  {messages.map((m, i) => {
                    const lit = highlightId && (m._id || `i${i}`) === highlightId;
                    return (
                    <div key={m._id || i} id={`msg-${m._id || `i${i}`}`}
                      style={{
                        marginBottom: 10, borderRadius: 12, padding: 2,
                        display: 'flex', justifyContent: m.senderType === 'parent' ? 'flex-end' : 'flex-start',
                        boxShadow: lit ? '0 0 0 2px var(--primary)' : 'none',
                        transition: 'box-shadow .2s'
                      }}>
                      <div style={{ maxWidth: '75%', padding: '8px 12px', borderRadius: 12,
                        background: m.senderType === 'parent' ? 'var(--primary)' : 'rgba(255,255,255,.08)' }}>
                        <div style={{ fontSize: 11, opacity: .7, marginBottom: 2 }}>
                          {m.senderName || m.senderType} · {new Date(m.createdAt).toLocaleTimeString()}
                        </div>
                        {m.isVoice
                          ? <VoicePlayer src={m.filePath || ''} durationSeconds={m.duration} mine={m.senderType === 'parent'} />
                          : <div style={{ fontSize: 14 }}>{m.content}</div>}
                      </div>
                    </div>
                    );
                  })}
                  <div ref={bottomRef} />
                </div>

                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
                  <input value={text} onChange={e => setText(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                    placeholder="Write a message…" disabled={busy} />
                  <VoiceRecorder onSend={sendVoice} disabled={!active} />
                  <button className="btn btn-primary" onClick={send} disabled={busy || !text.trim()}>Send</button>
                </div>
                {error && <div style={{ fontSize: 12, color: '#ef4444', marginTop: 8 }}>{error}</div>}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}