import { useState, useEffect } from 'react';
import api from '../../api';
import '../pages.css';

const PALETTE = [
  ['#6366f1', '#818cf8'],
  ['#0ea5e9', '#38bdf8'],
  ['#10b981', '#34d399'],
  ['#f59e0b', '#fbbf24'],
  ['#ec4899', '#f472b6'],
  ['#8b5cf6', '#a78bfa'],
  ['#ef4444', '#f87171'],
  ['#14b8a6', '#2dd4bf'],
  ['#f97316', '#fb923c'],
  ['#22d3ee', '#67e8f9'],
  ['#84cc16', '#a3e635'],
  ['#e879f9', '#f0abfc']
];

function colorFor(label) {
  const key = (label || '').trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

export default function Timetable() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [day, setDay] = useState(0);
  const [tab, setTab] = useState('week');
  const [exams, setExams] = useState(null);

  useEffect(() => {
    api.get('/features/timetable')
      .then((res) => setData(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (tab !== 'exam' || exams !== null) return;
    api.get('/student/exam-schedule')
      .then((res) => setExams(res.data.schedule || []))
      .catch(() => setExams([]));
  }, [tab, exams]);

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  const { grid = {}, days = [], periods = [] } = data || {};
  const currentDay = grid[day] || [];
  const periodNumbers = periods.length ? periods : [1, 2, 3, 4, 5, 6, 7, 8];

  const colors = {};
  currentDay.forEach(e => { if (e.subjectName && !colors[e.subjectName]) colors[e.subjectName] = colorFor(e.subjectName); });

  return (
    <div className="page fade-in">
      <h2 className="page-title">My Timetable</h2>

      <div className="filters" style={{ marginBottom: 16 }}>
        <button className={`btn btn-sm ${tab === 'week' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('week')}>Weekly Classes</button>
        <button className={`btn btn-sm ${tab === 'exam' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('exam')}>Exam Schedule</button>
      </div>

      {tab === 'exam' ? (
        <div className="glass panel">
          <div className="panel-title">Exam Schedule</div>
          {exams === null ? (
            <div className="spinner" />
          ) : exams.length === 0 ? (
            <div className="empty">No exams have been scheduled yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Date</th><th>Time</th><th>Subject</th><th>Exam</th><th>Room</th><th>Portion</th></tr>
                </thead>
                <tbody>
                  {exams.map((e) => (
                    <tr key={e._id}>
                      <td>{new Date(e.date).toLocaleDateString()}</td>
                      <td>{e.startTime ? `${e.startTime}${e.endTime ? `–${e.endTime}` : ''}` : '—'}</td>
                      <td>{e.subject || '—'}</td>
                      <td style={{ fontWeight: 600 }}>{e.title}</td>
                      <td>{e.room || '—'}</td>
                      <td>{(e.portionStart || e.portionEnd) ? `${e.portionStart || ''}${e.portionEnd ? ` – ${e.portionEnd}` : ''}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
      <>
      <div className="filters" style={{ marginBottom: 16 }}>
        {days.map((d, i) => (
          <button key={d} className={`btn btn-sm ${day === i ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setDay(i)}>{d}</button>
        ))}
      </div>

      <div className="glass panel">
        <div className="panel-title">{days[day]} Schedule</div>
        {currentDay.length === 0 ? (
          <div className="empty">No classes scheduled for {days[day]}.</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Period</th><th>Subject</th><th>Teacher</th></tr>
              </thead>
              <tbody>
                {periodNumbers.map((p) => {
                  const entry = currentDay.find(e => e.period === p);
                  const subj = entry ? (entry.subjectName || 'Subject') : null;
                  const pal = subj ? (colors[subj] || ['#475569', '#64748b']) : null;
                  return (
                    <tr key={p}>
                      <td style={{ fontWeight: 700 }}>P{p}</td>
                      <td>
                        {entry && subj && pal ? (
                          <span
                            style={{
                              display: 'inline-block', padding: '6px 14px', borderRadius: 8,
                              color: '#fff', fontWeight: 600, fontSize: 13,
                              background: `linear-gradient(135deg, ${pal[0]}, ${pal[1]})`
                            }}
                          >
                            {subj}
                          </span>
                        ) : '—'}
                      </td>
                      <td>{entry ? (entry.teacherName || '—') : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {Object.keys(colors).length > 0 && (
          <div className="tt-legend" style={{ marginTop: 12 }}>
            {Object.entries(colors).map(([name, pal]) => (
              <div key={name} className="tt-legend-item">
                <span className="tt-swatch" style={{ background: pal[0] }} />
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
