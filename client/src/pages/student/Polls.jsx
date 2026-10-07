import { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

export default function StudentPolls() {
  const [polls, setPolls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selection, setSelection] = useState({});

  const load = async () => {
    try {
      const res = await api.get('/polls');
      setPolls(res.data.polls || []);
    } catch { /* ignore */ }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const updatePoll = (poll) => setPolls(prev => prev.map(p => p._id === poll._id ? poll : p));

  const vote = async (pollId, options) => {
    try {
      const res = await api.post(`/polls/${pollId}/vote`, { choices: options });
      updatePoll(res.data.poll);
    } catch (e) {
      alert(e.response?.data?.error || 'Vote failed.');
      load();
    }
  };

  const toggleOption = (p, i) => {
    setSelection(sel => {
      const cur = sel[p._id] || [];
      return { ...sel, [p._id]: cur.includes(i) ? cur.filter(x => x !== i) : [...cur, i] };
    });
  };

  const pollStatus = (p) => p.closed ? 'Closed' : (p.closingDate ? `Closes ${new Date(p.closingDate).toLocaleDateString()}` : 'Open');

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  return (
    <div className="page fade-in">
      <h2 className="page-title">School Polls</h2>
      {polls.length === 0 ? (
        <div className="empty">No polls yet.</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 16 }}>
          {polls.map(p => {
            const sel = selection[p._id] || [];
            return (
              <div className="glass panel" key={p._id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 4 }}>
                  <div className="panel-title" style={{ marginRight: 8 }}>{p.title}</div>
                  <span style={{ fontSize: 12, color: p.closed ? 'var(--text-muted)' : 'var(--primary)', whiteSpace: 'nowrap' }}>{pollStatus(p)}</span>
                </div>
                {p.description && <p className="text-muted" style={{ fontSize: 13, marginBottom: 12 }}>{p.description}</p>}
                {p.multiple && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8 }}>Multiple selections allowed</div>}

                {p.myVote ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {p.options.map((opt, i) => {
                      const count = (p.voteCounts || [])[i] || 0;
                      const pct = p.totalVotes ? Math.round((count / p.totalVotes) * 100) : 0;
                      const mine = (p.myVote || []).includes(i);
                      return (
                        <div key={i} style={{ fontSize: 13 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                            <span>{opt} {mine && ' ✓'}</span>
                            <span className="text-muted">{count} · {pct}%</span>
                          </div>
                          <div style={{ height: 8, background: 'rgba(255,255,255,.06)', borderRadius: 999 }}>
                            <div style={{ width: `${pct}%`, height: '100%', background: mine ? 'linear-gradient(90deg,var(--primary),var(--secondary))' : 'rgba(255,255,255,.25)', borderRadius: 999 }} />
                          </div>
                        </div>
                      );
                    })}
                    <div className="text-muted" style={{ fontSize: 12 }}>
                      {p.totalVotes} vote{p.totalVotes === 1 ? '' : 's'}
                      {!p.closed && !p.multiple && (<button className="btn btn-ghost btn-sm" style={{ marginLeft: 10 }} onClick={() => { setSelection(sel => ({ ...sel, [p._id]: [] })); setPolls(prev => prev.map(x => x._id === p._id ? { ...x, myVote: null } : x)); }}>Change vote</button>)}
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {p.options.map((opt, i) => (
                      <button key={i}
                        className={`btn ${p.multiple && sel.includes(i) ? 'btn-primary' : 'btn-ghost'}`}
                        disabled={p.closed}
                        onClick={() => p.multiple ? toggleOption(p, i) : vote(p._id, i)}>
                        {p.multiple ? `${sel.includes(i) ? '☑ ' : '☐ '}` : ''}{opt}
                      </button>
                    ))}
                    {p.multiple && (
                      <button className="btn btn-primary btn-sm btn-block" style={{ marginTop: 6 }}
                        disabled={p.closed || sel.length === 0}
                        onClick={() => vote(p._id, sel)}>
                        Cast Vote{sel.length ? ` (${sel.length})` : ''}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}