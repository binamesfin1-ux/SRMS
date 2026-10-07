import { useState, useEffect } from 'react';
import api from '../api';
import './bnexus.css';

export default function BnexusChat({ keyPrefix }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [model, setModel] = useState('');
  const [models, setModels] = useState([]);
  const [typing, setTyping] = useState(false);
  const [memory, setMemory] = useState({ name: '', job: '', hobbies: '', notes: '' });
  const [showMemory, setShowMemory] = useState(false);
  const [history, setHistory] = useState([]);

  useEffect(() => {
    loadModels();
    loadHistory();
    api.post('/bnexus', { action: 'load_memory' }).then(res => {
      if (res.data.memory) setMemory(res.data.memory);
    }).catch(() => {});
  }, []);

  const loadModels = async () => {
    try {
      const res = await api.post('/bnexus', { action: 'models' });
      setModels(res.data.models || []);
      const defaultModel = (res.data.models || []).find(m => m.includes('phi3')) || (res.data.models || [])[0] || 'phi3:latest';
      setModel(defaultModel);
    } catch {}
  };

  const loadHistory = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(`bnexus_history_${keyPrefix}`) || '[]');
      setHistory(saved);
    } catch { setHistory([]); }
  };

  const saveHistory = (h) => {
    setHistory(h);
    try { localStorage.setItem(`bnexus_history_${keyPrefix}`, JSON.stringify(h.slice(-50))); } catch {}
  };

  const send = async () => {
    const text = input.trim();
    if (!text) return;
    setInput('');
    setMessages(m => [...m, { role: 'user', content: text }]);
    setTyping(true);
    try {
      const last20 = messages.concat([{ role: 'user', content: text }]).slice(-20);
      const res = await api.post('/bnexus', { message: text, model, history: last20, action: 'chat' });
      const reply = res.data.reply || '';
      setMessages(m => [...m, { role: 'assistant', content: reply }]);
      const newHistory = [...history, { role: 'user', content: text }, { role: 'assistant', content: reply }];
      saveHistory(newHistory);
    } catch (err) {
      const data = err.response?.data || {};
      setMessages(m => [...m, { role: 'assistant', content: data.reply || data.error || 'Sorry, an error occurred. Please try again.' }]);
    } finally { setTyping(false); }
  };

  const newConversation = () => {
    setMessages([]);
  };

  const saveMemory = async () => {
    try {
      await api.post('/bnexus', { action: 'save_memory', memory });
      setShowMemory(false);
    } catch  {}
  };

  return (
    <div className="bnexus-container">
      <aside className="bnexus-sidebar">
        <div className="bnexus-logo">
          <span className="bnexus-n">N</span>
          <span className="bnexus-name">BNEXUSAI</span>
        </div>
        <button className="btn btn-new" onClick={newConversation}>+ New Conversation</button>
        <div className="bnexus-models">
          <label className="lb">Model</label>
          <select value={model} onChange={e => setModel(e.target.value)}>
            {models.length === 0 && <option>{model || 'phi3:latest'}</option>}
            {models.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
        <button className="btn btn-ghost" onClick={() => setShowMemory(v => !v)}>Memory & Personalization</button>
        <div className="bnexus-history">
          <h4>History</h4>
          {history.length === 0 && <p className="text-muted" style={{ fontSize: 13 }}>No conversations yet.</p>}
          {history.filter((_, i) => i % 2 === 0).map((h, i) => (
            <div className="hist-item" key={i} onClick={() => { const start = i * 2; setMessages(history.slice(start, start + 2)); }}>
              {h.content.slice(0, 40)}
            </div>
          ))}
        </div>
      </aside>

      <main className="bnexus-main">
        <div className="bnexus-chat">
          {messages.length === 0 && (
            <div className="bnexus-empty text-center">
              <div className="bnexus-n" style={{ width: 60, height: 60, fontSize: 28 }}>N</div>
              <h3>How can I help you?</h3>
              <p className="text-muted">Ask about students, exams, marks, or anything school-related.</p>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={m.role === 'user' ? 'msg user' : 'msg ai'}>
              {m.content}
            </div>
          ))}
          {typing && <div className="msg ai"><span className="typing-dots"><span></span><span></span><span></span></span></div>}
        </div>
        <div className="bnexus-input">
          <input
            placeholder="Ask BnexusAI anything..."
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') send(); }}
          />
          <button className="btn btn-primary" onClick={send}>Send</button>
        </div>
      </main>

      {showMemory && (
        <div className="modal-overlay" onClick={() => setShowMemory(false)}>
          <div className="modal glass" onClick={e => e.stopPropagation()}>
            <h3 style={{ marginBottom: 16 }}>Memory & Personalization</h3>
            {['name', 'job', 'hobbies', 'notes'].map(f => (
              <div key={f} style={{ marginBottom: 12 }}>
                <label className="lb" style={{ textTransform: 'capitalize' }}>{f}</label>
                <input value={memory[f]} onChange={e => setMemory({ ...memory, [f]: e.target.value })} />
              </div>
            ))}
            <div className="flex gap-2" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setShowMemory(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={saveMemory}>Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
