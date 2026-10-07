import { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

const CATS = ['general', 'exam', 'sport', 'meeting', 'holiday'];

export default function AdminEvents() {
  const [events, setEvents] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', date: '', time: '', location: '', category: 'general' });
  const [msg, setMsg] = useState('');
  const [loading, setLoading] = useState(true);

  const load = () => {
    api.get('/features/events/admin')
      .then((res) => setEvents(res.data.events || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const create = async () => {
    if (!form.title.trim() || !form.date) return;
    setMsg('');
    try {
      await api.post('/features/events', form);
      setShowForm(false);
      setForm({ title: '', description: '', date: '', time: '', location: '', category: 'general' });
      load();
      setMsg('Event added.');
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to add event.');
    }
  };

  const remove = async (id) => {
    await api.delete(`/features/events/${id}`);
    load();
  };

  const catTag = (c) => {
    const map = { exam: 'tag-red', sport: 'tag-blue', meeting: 'tag-amber', holiday: 'tag-green' };
    return map[c] || 'tag-blue';
  };

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>School Events</h2>
        <button className="btn btn-primary" onClick={() => setShowForm(true)}>+ New Event</button>
      </div>

      {msg && <div className="glass panel mb-4" style={{ borderColor: 'var(--accent)' }}><div className="success-text">{msg}</div></div>}

      {showForm && (
        <div className="glass panel mb-4">
          <div className="panel-title">Add Event</div>
          <div className="filters">
            <input placeholder="Title" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
            <input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
            <input type="time" value={form.time} onChange={e => setForm({ ...form, time: e.target.value })} />
            <input placeholder="Location" value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} />
            <select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
              {CATS.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <textarea rows={2} placeholder="Description" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
          <div className="flex gap-2 mt-3">
            <button className="btn btn-success" onClick={create}>Add</button>
            <button className="btn btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </div>
      )}

      {events.length === 0 ? (
        <div className="glass panel empty">No events yet.</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
          {events.map(e => (
            <div key={e._id} className="glass card">
              <div className="flex items-center justify-between">
                <span className={`tag ${catTag(e.category)}`}>{e.category}</span>
                <button className="btn btn-danger btn-sm" onClick={() => remove(e._id)}>Delete</button>
              </div>
              <div style={{ fontWeight: 700, fontSize: 15, marginTop: 8 }}>{e.title}</div>
              <div className="text-muted" style={{ fontSize: 12 }}>{e.date}{e.time ? ` at ${e.time}` : ''}{e.location ? ` • ${e.location}` : ''}</div>
              {e.description && <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 6 }}>{e.description}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
