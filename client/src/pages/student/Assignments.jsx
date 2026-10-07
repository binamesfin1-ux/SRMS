import { useState, useEffect } from 'react';
import api from '../../api';
import Icon from '../../components/Icon';
import '../pages.css';

export default function Assignments() {
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState({});
  const [files, setFiles] = useState({});
  const [msg, setMsg] = useState('');

  const load = () => {
    api.get('/features/assignments/student')
      .then((res) => setAssignments(res.data.assignments || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const submit = async (assignmentId) => {
    setMsg('');
    try {
      const fd = new FormData();
      fd.append('content', drafts[assignmentId] || '');
      if (files[assignmentId]) fd.append('file', files[assignmentId]);
      await api.post(`/features/assignments/${assignmentId}/submit`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setMsg('Submitted successfully.');
      setFiles(f => ({ ...f, [assignmentId]: null }));
      load();
    } catch (e) {
      setMsg(e.response?.data?.error || 'Failed to submit.');
    }
  };

  const dueText = (d) => d ? new Date(d).toLocaleDateString() : 'No due date';

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  return (
    <div className="page fade-in">
      <h2 className="page-title">My Assignments</h2>
      {msg && <div className="glass panel mb-4" style={{ borderColor: msg.includes('Failed') ? 'var(--danger)' : 'var(--accent)' }}>
        <div className={msg.includes('Failed') ? 'error-text' : 'success-text'}>{msg}</div>
      </div>}

      {assignments.length === 0 ? (
        <div className="glass panel empty">No assignments yet.</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16 }}>
          {assignments.map((a) => (
            <div key={a._id} className="glass card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="flex items-center justify-between">
                <span className="tag tag-blue">{a.subjectName || 'General'}</span>
                {a.submission && a.submission.status === 'graded' ? (
                  <span className="tag tag-green">Graded: {a.submission.score}%</span>
                ) : a.submission ? (
                  <span className="tag tag-amber">Submitted</span>
                ) : (
                  <span className="tag tag-red">Not Submitted</span>
                )}
              </div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{a.title}</div>
              <div className="text-muted" style={{ fontSize: 13 }}>{a.description || 'No description.'}</div>
              <div className="flex items-center gap-2 text-muted" style={{ fontSize: 12 }}>
                <Icon name="clock" size={14} /> Due: {dueText(a.dueDate)} {a.maxScore ? `• ${a.maxScore} pts` : ''}
              </div>
              {a.fileName && <a href={a.filePath} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }}>📎 {a.fileName}</a>}
              {!a.submission ? (
                <>
                  <textarea rows={3} placeholder="Type your answer..." value={drafts[a._id] || ''} onChange={e => setDrafts({ ...drafts, [a._id]: e.target.value })} />
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input type="file" onChange={e => setFiles({ ...files, [a._id]: e.target.files[0] || null })} style={{ fontSize: 12, maxWidth: 220 }} />
                    {files[a._id] && <span style={{ fontSize: 12 }}>{files[a._id].name}</span>}
                  </div>
                  <button className="btn btn-primary btn-sm" onClick={() => submit(a._id)}>Submit Work</button>
                </>
              ) : (
                <>
                  {a.submission.fileName ? (
                    <div style={{ fontSize: 13, background: 'rgba(59,130,246,.08)', padding: 10, borderRadius: 8 }}>
                      <strong>Submitted file:</strong> <a href={a.submission.filePath} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>{a.submission.fileName}</a>
                    </div>
                  ) : null}
                  {a.submission.status === 'graded' && a.submission.feedback ? (
                    <div style={{ fontSize: 13, background: 'rgba(59,130,246,.08)', padding: 10, borderRadius: 8 }}>
                      <strong>Feedback:</strong> {a.submission.feedback}
                    </div>
                  ) : (
                    a.submission.status === 'submitted' ? <div className="text-muted" style={{ fontSize: 12 }}>Awaiting grade.</div> : null
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
