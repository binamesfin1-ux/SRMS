import { useState, useEffect } from 'react';
import api from '../../api';
import RowMenu from '../../components/ui/RowMenu';
import '../pages.css';

function fmtTime(d) {
  return d ? new Date(d).toLocaleString() : '—';
}

function pollState(p) {
  if (p.state) return p.state;
  if (p.status === 'draft') return 'draft';
  if (p.status === 'closed' || p.closed) return 'closed';
  if (p.openingDate && new Date(p.openingDate).getTime() > Date.now()) return 'upcoming';
  if (p.closingDate && new Date(p.closingDate).getTime() <= Date.now()) return 'closed';
  return 'open';
}

function stateLabel(state) {
  if (state === 'draft') return 'Draft';
  if (state === 'upcoming') return 'Upcoming';
  if (state === 'closed') return 'Closed';
  return 'Open';
}

function stateClass(state) {
  if (state === 'draft') return 'tag';
  if (state === 'upcoming') return 'tag tag-blue';
  return state === 'closed' ? 'tag tag-red' : 'tag tag-green';
}

function audienceLabel(p) {
  const a = p.audience || {};
  const parts = [];
  if (a.gradeLevel) parts.push(`Grade ${a.gradeLevel}`);
  if (a.section) parts.push(`Section ${a.section}`);
  if (a.stream) parts.push(a.stream);
  return parts.length ? parts.join(' · ') : 'Whole school';
}

function resultsRule(p) {
  if (p.resultsPolicy === 'after_vote') return 'After a student votes';
  if (p.resultsPolicy === 'after_close') return 'When the poll closes';
  if (p.resultsPolicy === 'scheduled') return p.resultsReleaseAt ? `Scheduled ${fmtTime(p.resultsReleaseAt)}` : 'Scheduled';
  return 'Visible while open';
}

const EMPTY_FORM = {
  title: '',
  description: '',
  category: 'General',
  options: '',
  multiple: false,
  openingDate: '',
  closingDate: '',
  gradeLevel: '',
  section: '',
  stream: '',
  anonymous: false,
  allowVoteChange: true,
  resultsPolicy: 'always',
  resultsReleaseAt: ''
};

export default function Polls() {
  const [polls, setPolls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [creating, setCreating] = useState('');
  const [acting, setActing] = useState('');

  const load = () => {
    setLoading(true);
    setMsg('');
    api.get('/polls')
      .then(res => setPolls(res.data.polls || []))
      .catch(e => setMsg(e.response?.data?.error || 'Failed to load polls.'))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));

  const create = async (status) => {
    const options = form.options.split(',').map(item => item.trim()).filter(Boolean);
    if (!form.title.trim()) { setMsg('Enter a poll title.'); return; }
    if (options.length < 2) { setMsg('Enter at least two options separated by commas.'); return; }
    if (form.openingDate && form.closingDate
      && new Date(form.closingDate).getTime() <= new Date(form.openingDate).getTime()) {
      setMsg('The closing time must be after the opening time.');
      return;
    }
    if (form.closingDate && new Date(form.closingDate).getTime() <= Date.now()) {
      setMsg('The closing time must be in the future.');
      return;
    }
    if (form.resultsPolicy === 'scheduled' && !form.resultsReleaseAt) {
      setMsg('Choose when results should be released.');
      return;
    }
    if (form.resultsPolicy === 'scheduled'
      && new Date(form.resultsReleaseAt).getTime() <= Date.now()) {
      setMsg('The results release time must be in the future.');
      return;
    }
    setCreating(status);
    setMsg('');
    try {
      await api.post('/polls', {
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category.trim() || 'General',
        options,
        multiple: form.multiple,
        openingDate: form.openingDate || null,
        closingDate: form.closingDate || null,
        gradeLevel: form.gradeLevel || null,
        section: form.section.trim(),
        stream: form.stream.trim(),
        anonymous: form.anonymous,
        allowVoteChange: form.allowVoteChange,
        resultsPolicy: form.resultsPolicy,
        resultsReleaseAt: form.resultsPolicy === 'scheduled' ? form.resultsReleaseAt : null,
        status
      });
      setForm(EMPTY_FORM);
      load();
      setMsg(status === 'draft' ? 'Poll saved as a draft. Publish it when you are ready.' : 'Poll published to its audience.');
    } catch (err) {
      setMsg(err.response?.data?.error || 'Failed to create poll.');
    }
    setCreating('');
  };

  const publish = async (p) => {
    if (!window.confirm(`Publish "${p.title}" to ${audienceLabel(p)}?`)) return;
    setActing(p._id);
    setMsg('');
    try {
      await api.post(`/polls/${p._id}/publish`);
      load();
      setMsg('Poll published.');
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to publish poll.');
    }
    setActing('');
  };

  const closePoll = async (p) => {
    if (!window.confirm(`Close poll "${p.title}"? Students will no longer be able to vote.`)) return;
    setActing(p._id);
    setMsg('');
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
    if (!window.confirm(`Delete poll "${p.title}" and all its votes? This cannot be undone.`)) return;
    setActing(p._id);
    setMsg('');
    try {
      await api.delete(`/polls/${p._id}`);
      load();
      setMsg('Poll deleted.');
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to delete poll.');
    }
    setActing('');
  };

  let visibleFormNote = 'Results are always visible to staff. This rule controls when students can see them.';
  if (form.resultsPolicy === 'after_vote') visibleFormNote = 'Students see results only after they submit a vote.';
  if (form.resultsPolicy === 'after_close') visibleFormNote = 'Students see results after the poll closes.';
  if (form.resultsPolicy === 'scheduled') visibleFormNote = 'Students see results after the release time you choose below.';

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>Polls</h2>
        <span className="text-muted" style={{ fontSize: 12 }}>Create, publish and manage school polls.</span>
      </div>

      {msg && (
        <div className="glass panel mb-4" style={{ borderColor: msg.includes('Failed') || msg.includes('Enter') || msg.includes('Choose') ? 'var(--danger)' : 'var(--accent)' }}>
          <div className={msg.includes('Failed') || msg.includes('Enter') || msg.includes('Choose') ? 'error-text' : 'success-text'}>{msg}</div>
        </div>
      )}

      <div className="glass panel mb-4">
        <div className="panel-title">Create a poll</div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <div>
            <label className="lb">Title</label>
            <input value={form.title} onChange={e => set('title', e.target.value)} required placeholder="What should students decide?" maxLength={200} />
          </div>
          <div>
            <label className="lb">Category</label>
            <input value={form.category} onChange={e => set('category', e.target.value)} placeholder="General" maxLength={80} />
          </div>
          <div>
            <label className="lb">Options (comma-separated, min 2)</label>
            <input value={form.options} onChange={e => set('options', e.target.value)} required placeholder="Option 1, Option 2, Option 3" />
          </div>
          <div>
            <label className="lb">Opening date (optional)</label>
            <input type="datetime-local" value={form.openingDate} onChange={e => set('openingDate', e.target.value)} />
          </div>
          <div>
            <label className="lb">Closing date (optional)</label>
            <input type="datetime-local" value={form.closingDate} onChange={e => set('closingDate', e.target.value)} />
          </div>
          <div>
            <label className="lb">Audience grade (optional)</label>
            <select value={form.gradeLevel} onChange={e => set('gradeLevel', e.target.value)}>
              <option value="">Whole school</option>
              {Array.from({ length: 12 }, (_, i) => i + 1).map(grade => (
                <option key={grade} value={grade}>Grade {grade}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="lb">Audience section (optional)</label>
            <input value={form.section} onChange={e => set('section', e.target.value)} placeholder="e.g. A" maxLength={30} />
          </div>
          <div>
            <label className="lb">Audience stream (optional)</label>
            <input value={form.stream} onChange={e => set('stream', e.target.value)} placeholder="e.g. Natural" maxLength={30} />
          </div>
          <div>
            <label className="lb">Student results release</label>
            <select value={form.resultsPolicy} onChange={e => set('resultsPolicy', e.target.value)}>
              <option value="always">Visible while poll is open</option>
              <option value="after_vote">After a student votes</option>
              <option value="after_close">When the poll closes</option>
              <option value="scheduled">At a scheduled time</option>
            </select>
          </div>
          {form.resultsPolicy === 'scheduled' && (
            <div>
              <label className="lb">Results release time</label>
              <input type="datetime-local" value={form.resultsReleaseAt} onChange={e => set('resultsReleaseAt', e.target.value)} required />
            </div>
          )}
          <div style={{ gridColumn: '1 / -1' }}>
            <label className="lb">Description (optional)</label>
            <textarea value={form.description} onChange={e => set('description', e.target.value)} placeholder="Add context students need before voting" rows={3} maxLength={4000} />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, gridColumn: '1 / -1', paddingTop: 2 }}>
            <label className="flex items-center" style={{ gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={form.multiple} onChange={e => set('multiple', e.target.checked)} style={{ width: 'auto' }} />
              Allow multiple choices
            </label>
            <label className="flex items-center" style={{ gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={form.anonymous} onChange={e => set('anonymous', e.target.checked)} style={{ width: 'auto' }} />
              Private choice (anonymous results)
            </label>
            <label className="flex items-center" style={{ gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={form.allowVoteChange} onChange={e => set('allowVoteChange', e.target.checked)} style={{ width: 'auto' }} disabled={form.anonymous} />
              Allow vote changes while open
            </label>
          </div>
          <div style={{ gridColumn: '1 / -1', fontSize: 11, color: 'var(--text-muted)' }}>
            {visibleFormNote}
            {form.anonymous && ' Private-choice polls do not allow vote changes, so the recorded choice cannot be reviewed or edited.'}
          </div>
          <div style={{ display: 'flex', gap: 8, gridColumn: '1 / -1', paddingTop: 2 }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => create('open')} disabled={Boolean(creating)}>
              {creating === 'open' ? 'Publishing…' : 'Publish poll'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => create('draft')} disabled={Boolean(creating)}>
              {creating === 'draft' ? 'Saving…' : 'Save as draft'}
            </button>
          </div>
        </div>
      </div>

      <div className="glass panel">
        <div className="panel-title">All polls ({polls.length})</div>
        {loading ? <div className="spinner" /> : polls.length === 0 ? (
          <div className="empty">No polls yet. Create one above to give students a voice.</div>
        ) : (
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
            {polls.map(p => {
              const state = pollState(p);
              const closed = state === 'closed';
              const draft = state === 'draft';
              const max = Math.max(1, ...(p.voteCounts || []));
              const menu = [
                draft && { label: 'Publish poll', key: 'publish', disabled: acting === p._id, onClick: () => publish(p) },
                !draft && !closed && { label: 'Close poll', key: 'close', disabled: acting === p._id, onClick: () => closePoll(p) },
                { label: 'Delete', key: 'delete', danger: true, disabled: acting === p._id, onClick: () => del(p) }
              ].filter(Boolean);
              return (
                <div key={p._id} className="glass panel" style={{ display: 'flex', flexDirection: 'column' }}>
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <div className="panel-title" style={{ marginBottom: 4, fontSize: 14 }}>{p.title}</div>
                      <div className="text-muted" style={{ fontSize: 11 }}>{p.category || 'General'} · {audienceLabel(p)}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={stateClass(state)}>{stateLabel(state)}</span>
                      <RowMenu title="Poll actions" items={menu} />
                    </div>
                  </div>
                  {p.description && (
                    <p className="text-muted" style={{ fontSize: 12, lineHeight: 1.5, margin: '0 0 10px' }}>{p.description}</p>
                  )}
                  <div className="text-muted" style={{ fontSize: 11.5, marginBottom: 12, lineHeight: 1.6 }}>
                    {p.createdByName || 'Admin'}
                    {p.multiple ? ' · Multiple choice' : ' · Single choice'}
                    {' · '}{p.anonymous ? 'Private choice' : 'Named voter records kept private'}
                    {' · '}{p.totalVotes || 0} vote(s)
                    <br />
                    Opens {fmtTime(p.openingDate)} · Closes {fmtTime(p.closingDate)}
                    <br />
                    Student results: {resultsRule(p)}
                    {p.allowVoteChange === false ? ' · Vote changes off' : ''}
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
                          <div style={{ height: 8, background: 'var(--track)', borderRadius: 6, overflow: 'hidden' }}>
                            <div style={{ height: '100%', width: `${(count / max) * 100}%`, background: 'linear-gradient(90deg, var(--primary), var(--secondary))', borderRadius: 6 }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {draft && (
                    <div style={{ marginTop: 12, padding: '8px 10px', borderRadius: 8, background: 'var(--tint-amber)', color: 'var(--text-muted)', fontSize: 11 }}>
                      Draft: only staff can see this poll. Publish it from the actions menu when it is ready.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
