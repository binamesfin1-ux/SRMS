import { useState, useEffect } from 'react';
import api from '../../api';
import Icon from '../../components/Icon';
import '../pages.css';

export default function Calendar() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/features/events/upcoming')
      .then((res) => setEvents(res.data.events || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  const catColor = (c) => {
    const map = { exam: 'tag-red', sport: 'tag-blue', meeting: 'tag-amber', holiday: 'tag-green' };
    return map[c] || 'tag-blue';
  };

  return (
    <div className="page fade-in">
      <h2 className="page-title">School Events</h2>
      {events.length === 0 ? (
        <div className="glass panel empty">No upcoming events.</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
          {events.map((e) => (
            <div key={e._id} className="glass card">
              <div className="flex items-center gap-3 mb-2">
                <div style={{ background: 'linear-gradient(135deg,var(--primary),var(--secondary))', borderRadius: 10, padding: '8px 10px', textAlign: 'center', color: '#fff', minWidth: 56 }}>
                  <div style={{ fontWeight: 800, fontSize: 18 }}>{new Date(e.date + 'T00:00:00').getUTCDate()}</div>
                  <div style={{ fontSize: 11 }}>{new Date(e.date + 'T00:00:00').toLocaleString('en', { month: 'short' })}</div>
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{e.title}</div>
                  <div className="text-muted" style={{ fontSize: 12 }}>{e.date}{e.time ? ` at ${e.time}` : ''}</div>
                </div>
              </div>
              {e.description && <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>{e.description}</div>}
              <div className="flex items-center gap-2">
                <span className={`tag ${catColor(e.category)}`}>{e.category}</span>
                {e.location && <span className="text-muted" style={{ fontSize: 12 }}><Icon name="calendar" size={13} /> {e.location}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
