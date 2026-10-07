import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import api from '../../api';
import ExamActionButton from '../../components/ExamActionButton';
import { examAvailability } from '../../utils/exam';
import '../pages.css';

export default function Dashboard() {
  useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/student/dashboard')
      .then((res) => setData(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page"><div className="spinner" /></div>;
  if (!data) return <div className="page"><div className="empty">Failed to load dashboard.</div></div>;

  const {
    student, passMark, subjectRows, overallAvg, eesAvg, evaluationAvg,
    status, classRank, allRecorded, exams, unreadWarnings, hasEES
  } = data;

  const grade = student.grade || student.year_level || '';
  const initials = `${(student.first_name || '')[0] || ''}${(student.last_name || '')[0] || ''}`.toUpperCase();
  const age = student.age || student.birth_date
    ? (() => { if (!student.birth_date) return student.age || ''; const d = new Date(); const b = new Date(student.birth_date); let a = d.getFullYear() - b.getFullYear(); const m = d.getMonth() - b.getMonth(); if (m < 0 || (m === 0 && d.getDate() < b.getDate())) a--; return a; })()
    : '';

  return (
    <div className="page fade-in">
      <h2 className="page-title">Student Dashboard</h2>

      <div className="grid" style={{ gridTemplateColumns: '1fr 2fr', gap: 24 }}>

        <div className="flex flex-col gap-4">
          <div className="glass card">
            <div className="flex items-center gap-3 mb-4">
              {student.profile_image ? (
                <img
                  src={student.profile_image}
                  alt=""
                  style={{ width: 52, height: 52, borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--card-border)' }}
                />
              ) : (
                <div className="avatar-sm" style={{ width: 52, height: 52, fontSize: 20 }}>{initials}</div>
              )}
              <div>
                <div style={{ fontWeight: 700, fontSize: 16 }}>{student.first_name} {student.last_name}</div>
                <div className="text-muted" style={{ fontSize: 13 }}>ID: {student.student_id || student._id}</div>
              </div>
            </div>
            <div className="mb-2">
              {status === 'Passed' || status === 'Promoted' ? (
                <span className="tag tag-green">{status}</span>
              ) : (
                <span className="tag tag-red">{status || 'Pending'}</span>
              )}
            </div>
            <div style={{ fontSize: 13 }} className="flex flex-col gap-2">
              <div className="flex justify-between"><span className="text-muted">Grade / Section</span><span>{grade}{student.section ? ` - ${student.section}` : ''}</span></div>
              <div className="flex justify-between"><span className="text-muted">Sex</span><span>{student.sex || student.gender || '-'}</span></div>
              <div className="flex justify-between"><span className="text-muted">Age</span><span>{age || '-'}</span></div>
              <div className="flex justify-between"><span className="text-muted">Stream</span><span>{student.stream || '-'}</span></div>
            </div>
          </div>

          <div className="glass card">
            <div className="panel-title">Available Exams</div>
            {(!exams || exams.length === 0) ? (
              <div className="text-muted" style={{ fontSize: 13 }}>No exams available.</div>
            ) : (
              <div className="flex flex-col gap-3">
                {exams.slice(0, 3).map((item) => (
                  <div key={item.exam._id} className="glass" style={{ padding: 12, borderRadius: 10 }}>
                    <div className="flex justify-between items-center gap-2" style={{ flexWrap: 'wrap' }}>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{item.exam.title}</div>
                      <span className={`tag ${item.exam.status === 'active' ? 'tag-green' : item.exam.status === 'closed' ? 'tag-red' : 'tag-amber'}`}>
                        {item.exam.status}
                      </span>
                    </div>
                    <div className="text-muted" style={{ fontSize: 12, margin: '4px 0 10px' }}>
                      {examAvailability(item)}
                    </div>
                    <ExamActionButton item={item} />
                  </div>
                ))}
                {exams.length > 3 && (
                  <Link to="/student/exams" className="text-muted" style={{ fontSize: 12, textAlign: 'center' }}>
                    View all {exams.length} exams
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-4">
          {unreadWarnings && unreadWarnings.length > 0 && (
            <div className="glass card" style={{ borderColor: 'var(--danger)' }}>
              <div className="flex items-center gap-2 mb-2" style={{ color: 'var(--danger)', fontWeight: 700, fontSize: 15 }}>
                ⚠ Warnings ({unreadWarnings.length})
              </div>
              {unreadWarnings.map((w, i) => (
                <div key={i} style={{ fontSize: 13, padding: '6px 0', borderBottom: '1px solid rgba(239,68,68,.15)' }}>
                  {w.message || w.text || w}
                </div>
              ))}
            </div>
          )}

          <div className="glass card">
            {Number(grade) >= 11 && hasEES ? (
              <div className="stat-cards">
                <div className="stat-card glass">
                  <div className="stat-value" style={{ color: 'var(--secondary)' }}>{eesAvg != null ? Number(eesAvg).toFixed(2) : '-'}</div>
                  <div className="stat-label">EES Average</div>
                </div>
                <div className="stat-card glass">
                  <div className="stat-value" style={{ color: 'var(--accent)' }}>{evaluationAvg != null ? Number(evaluationAvg).toFixed(2) : '-'}</div>
                  <div className="stat-label">Evaluation Average</div>
                </div>
                <div className="stat-card glass">
                  <div className="stat-value" style={{ color: 'var(--primary)' }}>{classRank || '-'}</div>
                  <div className="stat-label">Class Rank</div>
                </div>
              </div>
            ) : (
              <div className="stat-cards">
                <div className="stat-card glass">
                  <div className="stat-value" style={{ color: 'var(--secondary)' }}>{overallAvg != null ? Number(overallAvg).toFixed(2) : '-'}</div>
                  <div className="stat-label">Total Average</div>
                </div>
                <div className="stat-card glass">
                  <div className="stat-value" style={{ color: 'var(--accent)' }}>{overallAvg != null ? Number(overallAvg).toFixed(2) : '-'}</div>
                  <div className="stat-label">Overall Average</div>
                </div>
                <div className="stat-card glass">
                  <div className="stat-value" style={{ color: 'var(--primary)' }}>{classRank || '-'}</div>
                  <div className="stat-label">Class Rank</div>
                </div>
              </div>
            )}
          </div>

          <div className="glass card">
            <div className="panel-title">Academic Results</div>
            {!allRecorded && (
              <div style={{ background: 'rgba(239,68,68,.12)', border: '1px solid rgba(239,68,68,.3)', borderRadius: 10, padding: '10px 14px', marginBottom: 14, fontSize: 13, color: 'var(--danger)', fontWeight: 600 }}>
                ⚠ Some marks have not been recorded yet. Results may be incomplete.
              </div>
            )}
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    {Number(grade) >= 11 && <th>EES</th>}
                    <th>Sem 1</th>
                    <th>Sem 2</th>
                    <th>Overall Year</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {subjectRows && subjectRows.map((row, i) => {
                    const s1 = row.sem1 != null ? Number(row.sem1).toFixed(2) : '-';
                    const s2 = row.sem2 != null ? Number(row.sem2).toFixed(2) : '-';
                    const ov = row.sem1 != null && row.sem2 != null
                      ? ((Number(row.sem1) + Number(row.sem2)) / 2).toFixed(2)
                      : row.sem1 != null ? Number(row.sem1).toFixed(2) : '-';
                    const rowStatus = row.status || (ov !== '-' && Number(ov) >= passMark ? 'Passed' : 'Failed');
                    return (
                      <tr key={i}>
                        <td style={{ fontWeight: 600 }}>{row.subject?.name || row.subject}</td>
                        {Number(grade) >= 11 && (
                          <td><span className={`tag ${row.isEes ? 'tag-blue' : 'tag-amber'}`}>{row.isEes ? 'Yes' : 'No'}</span></td>
                        )}
                        <td>{s1}</td>
                        <td>{s2}</td>
                        <td style={{ fontWeight: 600 }}>{ov}</td>
                        <td>
                          <span className={`tag ${rowStatus === 'Passed' || rowStatus === 'Promoted' ? 'tag-green' : 'tag-red'}`}>
                            {rowStatus}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                  {(!subjectRows || subjectRows.length === 0) && (
                    <tr><td colSpan={Number(grade) >= 11 ? 6 : 5} className="text-center text-muted">No results available.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
