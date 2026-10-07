import { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import api from '../../api';
import '../pages.css';

const STATUSES = ['present', 'absent', 'late', 'excused'];
const STATUS_COLOR = { present: 'var(--success)', absent: 'var(--danger)', late: 'var(--warning)', excused: 'var(--info)', granted_leave: '#22c55e', approved_absence: '#3b82f6' };
const STATUS_BG = { present: 'rgba(16,185,129,.22)', absent: 'rgba(239,68,68,.22)', late: 'rgba(245,158,11,.22)', excused: 'rgba(59,130,246,.22)', granted_leave: 'rgba(34,197,94,.22)', approved_absence: 'rgba(59,130,246,.22)' };
const STATUS_LABEL = { present: 'Present', absent: 'Absent', late: 'Late', excused: 'Excused', granted_leave: 'Granted Leave', approved_absence: 'Approved Absence' };

export default function AdminAttendance() {
  const { session } = useAuth();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [grade, setGrade] = useState('');
  const [section, setSection] = useState('');
  const [data, setData] = useState(null);
  const [statuses, setStatuses] = useState({});
  const [reasons, setReasons] = useState({});
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const isDirector = session?.role === 'admin' || session?.role === 'director';
  const isHroom = session?.role === 'homeroom_teacher';
  const readOnly = data?.readOnly ?? isDirector;

  useEffect(() => {
    if (grade || section) load();
  }, [grade, section]);

  const load = () => {
    setLoading(true);
    setMsg('');
    api.get('/features/attendance/class', { params: { date, grade, section } })
      .then((res) => {
        setData(res.data);
        const st = res.data.statuses || {};
        const rs = res.data.reasons || {};
        if (Object.keys(st).length === 0 && !res.data.readOnly) {
          const defaults = {};
          res.data.students.forEach(s => defaults[s.studentId] = 'present');
          setStatuses(defaults);
        } else {
          setStatuses(st);
        }
        setReasons(rs);
      })
      .catch(() => setMsg('Failed to load class.'))
      .finally(() => setLoading(false));
  };

  const setAll = (status) => {
    const next = {};
    (data?.students || []).forEach(s => next[s.studentId] = status);
    setStatuses(next);
  };

  const save = async () => {
    setSaving(true);
    setMsg('');
    try {
      const records = (data?.students || []).map(s => ({ studentId: s.studentId, status: statuses[s.studentId] || 'present', reason: reasons[s.studentId] || '' }));
      const res = await api.post('/features/attendance/mark', { date, records });
      setMsg(`Saved ${res.data.saved} attendance record(s) for ${date}.`);
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to save.');
    }
    setSaving(false);
  };

  const statusDisplay = (sid) => {
    const st = statuses[sid];
    if (!st) return <span className="text-muted">—</span>;
    return (
      <span style={{ padding: '3px 8px', borderRadius: 6, fontSize: 12, fontWeight: 600, background: STATUS_BG[st] || 'transparent', color: STATUS_COLOR[st] || 'var(--text-muted)' }}>
        {STATUS_LABEL[st] || st}
      </span>
    );
  };

  if (!isDirector && !isHroom) {
    return (
      <div className="page fade-in">
        <div className="empty" style={{ paddingTop: 80 }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
          <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Homeroom Teachers Only</div>
          <div className="text-muted">Only homeroom teachers can take attendance. Directors have read-only access.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>
          Attendance
          {readOnly && <span className="tag tag-blue" style={{ marginLeft: 10, fontSize: 12 }}>Read Only</span>}
        </h2>
      </div>

      <div className="glass panel mb-4">
        <div className="filters">
          <input type="date" value={date} onChange={e => setDate(e.target.value)} />
          <select value={grade} onChange={e => setGrade(e.target.value)}>
            <option value="">Grade</option>
            {[7, 8, 9, 10, 11, 12].map(g => <option key={g} value={g}>Grade {g}</option>)}
          </select>
          <select value={section} onChange={e => setSection(e.target.value)}>
            <option value="">Section</option>
            {['A', 'B', 'C', 'D'].map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <button className="btn btn-primary btn-sm" onClick={load} disabled={loading}>{loading ? 'Loading...' : 'Load Class'}</button>
        </div>
      </div>

      {msg && <div className="glass panel mb-4" style={{ borderColor: msg.includes('Failed') || msg.includes('Only') ? 'var(--danger)' : 'var(--accent)' }}>
        <div className={msg.includes('Failed') || msg.includes('Only') ? 'error-text' : 'success-text'}>{msg}</div>
      </div>}

      {!grade && !section ? (
        <div className="glass panel empty">Select a grade/section to {readOnly ? 'view' : 'take'} attendance.</div>
      ) : data && data.students.length === 0 ? (
        <div className="glass panel empty">No students found for this class.</div>
      ) : data && (
        <div className="glass panel">
          <div className="flex items-center justify-between mb-3">
            <div className="panel-title" style={{ marginBottom: 0 }}>
              {readOnly ? 'View' : 'Mark'} Attendance — {date}
            </div>
            {!readOnly && (
              <div className="flex gap-2">
                {STATUSES.map(s => (
                  <button key={s} className="btn btn-ghost btn-sm" onClick={() => setAll(s)}>All {s}</button>
                ))}
              </div>
            )}
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Student</th><th>Status</th>{!readOnly && <th>Reason</th>}</tr>
              </thead>
              <tbody>
                {data.students.map((s) => (
                  <tr key={s._id}>
                    <td style={{ fontWeight: 600 }}>{s.firstName} {s.lastName} <span className="text-muted">({s.studentId})</span></td>
                    <td>
                      {readOnly ? (
                        statusDisplay(s.studentId)
                      ) : (
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {STATUSES.map(st => (
                            <button key={st} onClick={() => s.canMark && setStatuses({ ...statuses, [s.studentId]: st })}
                              disabled={!s.canMark}
                              style={{ padding: '4px 8px', borderRadius: 6, fontSize: 12, cursor: s.canMark ? 'pointer' : 'not-allowed', border: statuses[s.studentId] === st ? '2px solid ' + STATUS_COLOR[st] : '1px solid var(--card-border)', background: statuses[s.studentId] === st ? STATUS_BG[st] : 'transparent', color: statuses[s.studentId] === st ? STATUS_COLOR[st] : 'var(--text-muted)', fontWeight: statuses[s.studentId] === st ? 700 : 400, opacity: s.canMark ? 1 : 0.4 }}>
                              {st}
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                    {!readOnly && (
                      <td><input style={{ width: 160 }} placeholder="Reason (if absent/late)" value={reasons[s.studentId] || ''} onChange={e => setReasons({ ...reasons, [s.studentId]: e.target.value })} disabled={!s.canMark} /></td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!readOnly && (
            <div className="mt-3">
              <button className="btn btn-success" onClick={save} disabled={saving}>{saving ? 'Saving...' : 'Save Attendance'}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
