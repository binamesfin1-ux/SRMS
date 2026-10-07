import { useState, useEffect } from 'react';
import api from '../../api';
import { useRoleFlags } from '../../utils/portal';
import '../../components/portal.css';
import '../pages.css';

const EMPTY = {
  title: '', subject: '', gradeLevel: 9, date: '', startTime: '', endTime: '',
  room: '', portionStart: '', portionEnd: '', notes: ''
};

export default function ExamSchedule() {
  // The coordinator maintains the exam-day timetable. The director may open this
  // workspace for oversight, but the controls stay hidden for them.
  const { canEditCurriculum } = useRoleFlags();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);

  const load = async () => {
    try {
      const res = await api.get('/academics/exam-schedule');
      setEntries(res.data.schedule || []);
    } catch { /* keep whatever we had */ }
  };

  useEffect(() => {
    load().finally(() => setLoading(false));
  }, []);

  const reset = () => { setForm(EMPTY); setEditingId(null); };

  const save = async () => {
    try {
      if (editingId) await api.put(`/academics/exam-schedule/${editingId}`, form);
      else await api.post('/academics/exam-schedule', form);
      reset();
      await load();
    } catch (e) {
      alert(e.response?.data?.error || 'Could not save the schedule entry.');
    }
  };

  const startEdit = (e) => {
    setEditingId(e._id);
    setForm({
      title: e.title || '', subject: e.subject || '', gradeLevel: e.gradeLevel,
      date: e.date ? new Date(e.date).toISOString().slice(0, 10) : '',
      startTime: e.startTime || '', endTime: e.endTime || '', room: e.room || '',
      portionStart: e.portionStart || '', portionEnd: e.portionEnd || '', notes: e.notes || ''
    });
  };

  const remove = async (id) => {
    try { await api.delete(`/academics/exam-schedule/${id}`); await load(); }
    catch (e) { alert(e.response?.data?.error || 'Could not delete the entry.'); }
  };

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  const field = (props) => <input {...props} />;

  return (
    <div className="page fade-in">
      <div className="portal-kicker">Academics Workspace</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <h2 className="page-title" style={{ marginBottom: 0 }}>Exam Schedule</h2>
        {!canEditCurriculum && <span className="tag tag-blue">Read Only</span>}
      </div>
      <div className="text-muted" style={{ fontSize: 13, marginBottom: 16 }}>
        Plan when each paper is sat and which portion of the syllabus it covers. Students see the entries for their own grade.
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: canEditCurriculum ? '360px 1fr' : '1fr', gap: 20 }}>
        {canEditCurriculum && (
          <div className="glass panel">
            <div className="panel-title">{editingId ? 'Edit Entry' : 'New Entry'}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {field({ placeholder: 'Exam title (e.g. Mid-Term Mathematics)', value: form.title, onChange: e => setForm({ ...form, title: e.target.value }) })}
              {field({ placeholder: 'Subject', value: form.subject, onChange: e => setForm({ ...form, subject: e.target.value }) })}
              <select value={form.gradeLevel} onChange={e => setForm({ ...form, gradeLevel: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(g => <option key={g} value={g}>Grade {g}</option>)}
              </select>
              <input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <div className="text-muted" style={{ fontSize: 11 }}>Start time</div>
                  <input type="time" value={form.startTime} onChange={e => setForm({ ...form, startTime: e.target.value })} />
                </div>
                <div>
                  <div className="text-muted" style={{ fontSize: 11 }}>End time</div>
                  <input type="time" value={form.endTime} onChange={e => setForm({ ...form, endTime: e.target.value })} />
                </div>
              </div>
              {field({ placeholder: 'Room / venue', value: form.room, onChange: e => setForm({ ...form, room: e.target.value }) })}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {field({ placeholder: 'Portion from', value: form.portionStart, onChange: e => setForm({ ...form, portionStart: e.target.value }) })}
                {field({ placeholder: 'Portion to', value: form.portionEnd, onChange: e => setForm({ ...form, portionEnd: e.target.value }) })}
              </div>
              <textarea rows={2} placeholder="Notes (optional)" value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} />
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-primary" onClick={save}>{editingId ? 'Save Changes' : 'Add to Schedule'}</button>
                {editingId && <button className="btn btn-ghost" onClick={reset}>Cancel</button>}
              </div>
            </div>
          </div>
        )}

        <div className="glass panel">
          <div className="panel-title">Scheduled Exams</div>
          {entries.length === 0 ? (
            <div className="empty">No exams scheduled yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th><th>Time</th><th>Grade</th><th>Subject</th><th>Exam</th><th>Room</th><th>Portion</th>
                    {canEditCurriculum && <th></th>}
                  </tr>
                </thead>
                <tbody>
                  {entries.map(e => (
                    <tr key={e._id}>
                      <td>{new Date(e.date).toLocaleDateString()}</td>
                      <td>{e.startTime ? `${e.startTime}${e.endTime ? `–${e.endTime}` : ''}` : '—'}</td>
                      <td>Grade {e.gradeLevel}</td>
                      <td>{e.subject || '—'}</td>
                      <td style={{ fontWeight: 600 }}>{e.title}</td>
                      <td>{e.room || '—'}</td>
                      <td>{(e.portionStart || e.portionEnd) ? `${e.portionStart || ''}${e.portionEnd ? ` – ${e.portionEnd}` : ''}` : '—'}</td>
                      {canEditCurriculum && (
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button className="btn btn-sm btn-primary" onClick={() => startEdit(e)}>Edit</button>
                            <button className="btn btn-sm btn-danger" onClick={() => remove(e._id)}>Delete</button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}