import { useCallback, useEffect, useState } from 'react';
import api from '../../api';
import Icon from '../../components/Icon';
import './ActivityLog.css';

const ACTOR_LABELS = {
  superadmin: 'Platform owner',
  admin: 'School staff',
  system: 'System',
  ai: 'AI'
};

const RANGES = [
  { value: '', label: 'All time' },
  { value: '1', label: 'Last 24h' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' }
];

function humanize(action) {
  return String(action || '')
    .split('_')
    .filter(Boolean)
    .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(' ');
}

function detailBits(details) {
  if (!details || typeof details !== 'object') return [];
  return Object.entries(details)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .slice(0, 4)
    .map(([k, v]) => `${k.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${v}`);
}

function when(iso) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(then).toLocaleDateString();
}

// Director-facing view of the audit trail. The server scopes the response to
// the caller's own school, so nothing here needs to filter by school itself.
export default function AdminActivityLog() {
  const [entries, setEntries] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [action, setAction] = useState('');
  const [actorType, setActorType] = useState('');
  const [days, setDays] = useState('7');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (action) params.set('action', action);
      if (actorType) params.set('actorType', actorType);
      if (days) params.set('days', days);
      params.set('limit', '150');
      // Use the shared api client so the absolute baseURL is applied; a bare
      // fetch('/api/...') returns the dev server's HTML and breaks res.json().
      const res = await api.get(`/admin/audit?${params.toString()}`);
      const data = res.data;
      setEntries(data.entries || []);
      setTotal(data.total || 0);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [action, actorType, days]);

  useEffect(() => { load(); }, [load]);

  const knownActions = [...new Set(entries.map((e) => e.action))].sort();

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Activity Log</h1>
          <p className="text-muted">
            A record of changes made in your school: attendance, marks, behaviour,
            accounts and settings.
          </p>
        </div>
        <button className="btn btn-outline btn-sm" onClick={load} disabled={loading}>
          <Icon name="refresh" /> {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      <div className="toolbar">
        <select value={action} onChange={(e) => setAction(e.target.value)} aria-label="Filter by action">
          <option value="">All actions</option>
          {knownActions.map((a) => <option key={a} value={a}>{humanize(a)}</option>)}
        </select>
        <select value={actorType} onChange={(e) => setActorType(e.target.value)} aria-label="Filter by actor">
          <option value="">Everyone</option>
          {Object.entries(ACTOR_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={days} onChange={(e) => setDays(e.target.value)} aria-label="Filter by period">
          {RANGES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading && entries.length === 0 ? (
        <div className="empty-state">Loading activity…</div>
      ) : entries.length === 0 ? (
        <div className="empty-state">
          <Icon name="history" />
          <p>No activity recorded for this period.</p>
        </div>
      ) : (
        <>
          <p className="text-muted" style={{ fontSize: 12, marginBottom: 10 }}>
            Showing {entries.length} of {total} entries
          </p>
          <div className="panel">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Action</th>
                    <th>Who</th>
                    <th>Details</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e, i) => {
                    const bits = detailBits(e.details);
                    return (
                      <tr key={e._id || `${e.action}-${e.createdAt}-${i}`}>
                        <td><strong>{humanize(e.action)}</strong></td>
                        <td>
                          <span className={`tag tag-${e.actorType}`}>
                            {e.actorName || ACTOR_LABELS[e.actorType] || e.actorType}
                          </span>
                        </td>
                        <td className="text-muted" style={{ fontSize: 12 }}>
                          {bits.length ? bits.join(' · ') : '—'}
                        </td>
                        <td className="text-muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}
                          title={new Date(e.createdAt).toLocaleString()}>
                          {when(e.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}