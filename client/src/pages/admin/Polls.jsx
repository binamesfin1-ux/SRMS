import { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

function fmtTime(d) { return d ? new Date(d).toLocaleString() : '—'; }

export default function Polls() {
  const [polls, setPolls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ title: '', options: '', multiple: false, closingDate: '' });
  const [creating, setCreating] = useState(false);
  const [acting, setActing] = useState('');

  const load = () => {
    setLoading(true); setMsg('');
    api.get('/polls')
      .then(res => setPolls(res.data.polls || []))
      .catch(e => setMsg(e.response?.data?.error || 'Failed to load polls.'))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const create = async (e) => {
    e.preventDefault();
    const options = form.options.split(',').map(s => s.trim()).filter(Boolean);
    if (options.length < 2) { setMsg('Enter at least two options separated by commas.'); return; }
    setCreating(true); setMsg('');
    try {
      await api.post('/polls', {
        title: form.title.trim(),
        options,
        multiple: form.multiple,
        closingDate: form.closingDate || null
      });
      setForm({ title: '', options: '', multiple: false, closingDate: '' });
      load();
      setMsg('Poll created.');
    } catch (err) {
      setMsg(err.response?.data?.error || 'Failed to create poll.');
    }
    setCreating(false);
  };

  const closePoll = async (p) => {
    if (!window.confirm(`Close poll "${p.title}"?`)) return;
    setActing(p._id); setMsg('');
    try {
      await api.post(`/polls/${p._id}/close`);
      load();
      setMsg('Poll closed.');
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to close poll.');
    }
    setActing('');
  };

  const del = async (p) => {
    if (!window.confirm(`Delete poll "${p.title}" and all its votes?`)) return;
    setActing(p._id); setMsg('');
    try {
      await api.delete(`/polls/${p._id}`);
      load();
      setMsg('Poll deleted.');
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to delete poll.');
    }
    setActing('');
  };

  const isClosed = (p) => p.closed || p.status === 'closed' || (p.closingDate && new Date(p.closingDate).getTime() <= Date.now());

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>Polls</h2>
      </div>

      {msg && <div className="glass panel mb-4" style={{ borderColor: msg.includes('Failed') ? 'var(--danger)' : 'var(--accent)' }}>
        <div className={msg.includes('Failed') ? 'error-text' : 'success-text'}>{msg}</div>
      </div>}

      <div className="glass panel mb-4">
        <div className="panel-title">Create Poll</div>
        <form onSubmit={create} className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <div>
            <label className="lb">Title</label>
            <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} required placeholder="Poll title" />
          </div>
          <div>
            <label className="lb">Options (comma-separated, min 2)</label>
            <input value={form.options} onChange={e => setForm({ ...form, options: e.target.value })} required placeholder="Option 1, Option 2, Option 3" />
          </div>
          <div>
            <label className="lb">Closing Date</label>
            <input type="datetime-local" value={form.closingDate} onChange={e => setForm({ ...form, closingDate: e.target.value })} />
          </div>
          <div className="flex items-center" style={{ gap: 8, paddingTop: 24 }}>
            <input type="checkbox" checked={form.multiple} onChange={e => setForm({ ...form, multiple: e.target.checked })} style={{ width: 'auto' }} />
            <span style={{ fontSize: 14 }}>Allow multiple choices</span>
          </div>
          <div style={{ paddingTop: 22 }}>
            <button className="btn btn-primary btn-sm" disabled={creating}>{creating ? 'Creating...' : 'Create Poll'}</button>
          </div>
        </form>
      </div>

      <div className="glass panel">
        <div className="panel-title">All Polls ({polls.length})</div>
        {loading ? <div className="spinner" /> : polls.length === 0 ? (
          <div className="empty">No polls yet.</div>
        ) : (
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
            {polls.map(p => {
              const closed = isClosed(p);
              const max = Math.max(1, ...(p.voteCounts || []));
              return (
                <div key={p._id} className="glass panel">
                  <div className="flex items-center justify-between mb-2">
                    <div className="panel-title" style={{ marginBottom: 0, fontSize: 14 }}>{p.title}</div>
                    <div className="flex gap-2">
                      <span className={`tag ${closed ? 'tag-red' : 'tag-green'}`}>{closed ? 'Closed' : 'Open'}</span>
                      {!closed && <button className="btn btn-ghost btn-sm" onClick={() => closePoll(p)} disabled={acting === p._id}>Close</button>}
                      <button className="btn btn-danger btn-sm" onClick={() => del(p)} disabled={acting === p._id}>Delete</button>
                    </div>
                  </div>
                  <div className="text-muted" style={{ fontSize: 12, marginBottom: 12 }}>
                    {p.createdByName || 'Admin'} {p.multiple ? '· Multiple choice' : ''} · {p.totalVotes || 0} vote(s) · closes {fmtTime(p.closingDate)}
                  </div>
                  <div className="flex-col" style={{ gap: 8 }}>
                    {(p.options || []).map((opt, i) => {
                      const count = p.voteCounts?.[i] || 0;
                      const pct = p.totalVotes ? Math.round((count / p.totalVotes) * 100) : 0;
                      return (
                        <div key={i}>
                          <div className="flex justify-between mb-1">
                            <span style={{ fontSize: 13 }}>{opt}</span>
                            <span className="text-muted" style={{ fontSize: 12 }}>{count} ({pct}%)</span>
                          </div>
                          <div style={{ height: 8, background: 'rgba(255,255,255,.08)', borderRadius: 6, overflow: 'hidden' }}>
                            <div style={{ height: '100%', width: `${(count / max) * 100}%`, background: 'linear-gradient(90deg, var(--primary), var(--secondary))', borderRadius: 6 }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}