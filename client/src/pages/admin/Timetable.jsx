import { useState, useEffect, useMemo } from 'react';
import api from '../../api';
import '../pages.css';
import './Timetable.css';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
export const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];
const ALL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const PALETTE = [
  ['#6366f1', '#818cf8'],
  ['#0ea5e9', '#38bdf8'],
  ['#10b981', '#34d399'],
  ['#f59e0b', '#fbbf24'],
  ['#ec4899', '#f472b6'],
  ['#8b5cf6', '#a78bfa'],
  ['#ef4444', '#f87171'],
  ['#14b8a6', '#2dd4bf'],
  ['#f97316', '#fb923c']
];

function colorFor(label) {
  const key = (label || '').trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

export default function AdminTimetable() {
  const [grade, setGrade] = useState('');
  const [section, setSection] = useState('');
  const [entries, setEntries] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [form, setForm] = useState({ day: 1, period: 1, subjectName: '', teacherName: '' });
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [editingId, setEditingId] = useState(null);

  useEffect(() => {
    api.get('/features/timetable/teachers')
      .then(res => setTeachers(res.data.teachers || []))
      .catch(() => {});
  }, []);

  const load = () => {
    if (!grade) return;
    setLoading(true);
    setMsg('');
    api.get('/features/timetable/admin', { params: { grade, section } })
      .then((res) => setEntries(res.data.entries || []))
      .catch(() => setMsg('Failed to load timetable.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (grade) load();
  }, [grade, section]);

  const saveEntry = async (day, period) => {
    if (!form.subjectName.trim()) return;
    setMsg('');
    try {
      const payload = { ...form, day, period, gradeLevel: Number(grade), section: section || '' };
      await api.post('/features/timetable', payload);
      setMsg(`Saved ${ALL_DAYS[day - 1]} Period ${period}.`);
      setEditingId(null);
      setForm({ day: 1, period: 1, subjectName: '', teacherName: '' });
      load();
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to save.');
    }
  };

  const removeEntry = async (id) => {
    await api.delete(`/features/timetable/${id}`);
    load();
  };

  const byKey = useMemo(() => {
    const map = {};
    entries.forEach(e => { map[`${e.day}-${e.period}`] = e; });
    return map;
  }, [entries]);

  const grid = useMemo(() => {
    const cells = [];
    for (const period of PERIODS) {
      for (const day of DAYS) {
        const key = `${DAYS.indexOf(day) + 1}-${period}`;
        cells.push({ day: DAYS.indexOf(day) + 1, period, entry: byKey[key] || null });
      }
    }
    return cells;
  }, [byKey]);

  const colors = useMemo(() => {
    const c = {};
    entries.forEach(e => { if (e.subjectName && !c[e.subjectName]) c[e.subjectName] = colorFor(e.subjectName); });
    return c;
  }, [entries]);

  return (
    <div className="page fade-in">
      <div className="page-head"><h2 className="page-title" style={{ marginBottom: 0 }}>Class Timetable</h2></div>

      <div className="glass panel mb-4">
        <div className="filters">
          <select value={grade} onChange={e => setGrade(e.target.value)}>
            <option value="">Grade</option>
            {[7, 8, 9, 10, 11, 12].map(g => <option key={g} value={g}>Grade {g}</option>)}
          </select>
          <select value={section} onChange={e => setSection(e.target.value)}>
            <option value="">Section</option>
            {['A', 'B', 'C', 'D'].map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <button className="btn btn-primary btn-sm" onClick={load} disabled={!grade || loading}>{loading ? 'Loading...' : 'Load'}</button>
        </div>
      </div>

      {msg && <div className="glass panel mb-4" style={{ borderColor: 'var(--accent)' }}><div className="success-text">{msg}</div></div>}

      {!grade ? (
        <div className="glass panel empty">Select a grade to manage its timetable.</div>
      ) : (
        <>
          {editingId && (
            <div className="glass panel mb-4">
              <div className="panel-title">Edit: {ALL_DAYS[form.day - 1]} • Period {form.period}</div>
              <div className="filters">
                <select value={form.day} onChange={e => setForm({ ...form, day: Number(e.target.value) })}>
                  {ALL_DAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
                </select>
                <select value={form.period} onChange={e => setForm({ ...form, period: Number(e.target.value) })}>
                  {PERIODS.map(p => <option key={p} value={p}>Period {p}</option>)}
                </select>
                <input placeholder="Subject" value={form.subjectName} onChange={e => setForm({ ...form, subjectName: e.target.value })} />
                <select value={form.teacherName} onChange={e => setForm({ ...form, teacherName: e.target.value })}>
                  <option value="">Teacher…</option>
                  {teachers.map(t => <option key={t._id} value={t.name}>{t.name}</option>)}
                </select>
                <button className="btn btn-success btn-sm" onClick={() => saveEntry(form.day, form.period)}>Save</button>
                <button className="btn btn-ghost btn-sm" onClick={() => setEditingId(null)}>Cancel</button>
              </div>
              <div className="text-muted" style={{ fontSize: 12, marginTop: 8 }}>Click any empty cell below to add an entry for that slot.</div>
            </div>
          )}

          <div className="glass panel">
            <div className="flex items-center justify-between">
              <div className="panel-title" style={{ margin: 0 }}>Weekly Timetable — Grade {grade}{section ? ' / ' + section : ''}</div>
              {!editingId && <button className="btn btn-outline btn-sm" onClick={() => setEditingId('new')}>+ Add Entry</button>}
            </div>

            <div style={{ overflowX: 'auto', marginTop: 16 }}>
              <div className="tt-grid">
                <div className="tt-corner">Period</div>
                {DAYS.map(d => <div key={d} className="tt-day-head">{d.slice(0, 3)}</div>)}
                {PERIODS.map(period => (
                  <PeriodRow
                    key={period}
                    period={period}
                    days={DAYS}
                    grid={grid}
                    colors={colors}
                    onCellClick={(day, existing) => {
                      setForm({ day, period, subjectName: existing?.subjectName || '', teacherName: existing?.teacherName || '' });
                      setEditingId(existing ? existing._id : 'new');
                    }}
                    onDelete={removeEntry}
                  />
                ))}
              </div>
            </div>

            {entries.length > 0 && (
              <div className="tt-legend">
                {Object.entries(colors).map(([name, palette]) => (
                  <div key={name} className="tt-legend-item">
                    <span className="tt-swatch" style={{ background: palette[0] }} />
                    {name}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function PeriodRow({ period, days, grid, colors, onCellClick, onDelete }) {
  return (
    <>
      <div className="tt-period-label">P{period}</div>
      {days.map((d, di) => {
        const cell = grid.find(g => g.day === di + 1 && g.period === period);
        const entry = cell && cell.entry;
        return (
          <div key={d} className={`tt-cell ${entry ? '' : 'addable'}`} onClick={() => onCellClick(di + 1, entry)}>
            {entry && (
              <div className="tt-card" style={{ background: `linear-gradient(135deg, ${colors[entry.subjectName][0]}, ${colors[entry.subjectName][1]})` }}>
                <div className="tt-subject">{entry.subjectName || '—'}</div>
                <div className="tt-meta">
                  <span>{entry.teacherName || '—'}</span>
                </div>
                <button className="tt-del" onClick={(e) => { e.stopPropagation(); onDelete(entry._id); }}>Delete</button>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
