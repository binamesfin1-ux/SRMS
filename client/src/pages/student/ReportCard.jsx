import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import api from '../../api';
import '../pages.css';

const printStyles = `
  @media print {
    body * { visibility: hidden; }
    .report-card, .report-card * { visibility: visible; }
    .report-card { position: absolute; left: 0; top: 0; width: 100%; }
    .print-btn { display: none !important; }
  }
`;

export default function ReportCard() {
  useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/student/report-card')
      .then((res) => setData(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page"><div className="spinner" /></div>;
  if (!data) return <div className="page"><div className="empty">Failed to load report card.</div></div>;

  const {
    student, passMark, subjectRows, overallAvg, eesAvg, evaluationAvg,
    status, classRank
  } = data;

  const grade = student.grade || student.year_level || '';
  const schoolYear = student.school_year || student.academic_year || new Date().getFullYear();
  const showEES = Number(grade) >= 11;

  return (
    <div className="page fade-in">
      <style>{printStyles}</style>
      <div className="flex justify-between items-center mb-4">
        <h2 className="page-title" style={{ margin: 0 }}>Report Card</h2>
        <button className="btn btn-primary print-btn" onClick={() => window.print()}>Print Report</button>
      </div>

      <div className="report-card" style={{
        background: '#ffffff', color: '#1a1a2e', borderRadius: 16, padding: 40, maxWidth: 900, margin: '0 auto',
        boxShadow: '0 4px 24px rgba(0,0,0,.15)'
      }}>
        <div style={{ textAlign: 'center', borderBottom: '3px double #1a1a2e', paddingBottom: 20, marginBottom: 24 }}>
          <div style={{ fontSize: 22, fontWeight: 800, fontFamily: 'Outfit', letterSpacing: 1, color: '#1a1a2e' }}>
            Official Academic Report
          </div>
          <div style={{ fontSize: 14, color: '#555', marginTop: 4 }}>School Year: {schoolYear}</div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 28, fontSize: 14 }}>
          <div className="flex flex-col gap-1">
            <div><strong>Student Name:</strong> {student.first_name} {student.last_name}</div>
            <div><strong>ID:</strong> {student.student_id || student._id}</div>
          </div>
          <div className="flex flex-col gap-1">
            <div><strong>Grade / Section:</strong> {grade}{student.section ? ` - ${student.section}` : ''}</div>
            <div><strong>Sex:</strong> {student.sex || student.gender || '-'}</div>
          </div>
        </div>

        <div style={{ marginBottom: 24 }}>
          <div className="table-wrap">
            <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr>
                  <th style={{ borderBottom: '2px solid #ccc', padding: '8px 10px', textAlign: 'left' }}>Subject</th>
                  {showEES && <th style={{ borderBottom: '2px solid #ccc', padding: '8px 10px', textAlign: 'center' }}>EES</th>}
                  <th style={{ borderBottom: '2px solid #ccc', padding: '8px 10px', textAlign: 'center' }}>Sem 1</th>
                  <th style={{ borderBottom: '2px solid #ccc', padding: '8px 10px', textAlign: 'center' }}>Sem 2</th>
                  <th style={{ borderBottom: '2px solid #ccc', padding: '8px 10px', textAlign: 'center' }}>Overall</th>
                  <th style={{ borderBottom: '2px solid #ccc', padding: '8px 10px', textAlign: 'center' }}>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {subjectRows && subjectRows.map((row, i) => {
                  const s1 = row.sem1 != null ? Number(row.sem1).toFixed(2) : '-';
                  const s2 = row.sem2 != null ? Number(row.sem2).toFixed(2) : '-';
                  const ov = row.sem1 != null && row.sem2 != null
                    ? ((Number(row.sem1) + Number(row.sem2)) / 2).toFixed(2)
                    : row.sem1 != null ? Number(row.sem1).toFixed(2) : '-';
                  const passed = ov !== '-' && Number(ov) >= passMark;
                  return (
                    <tr key={i}>
                      <td style={{ padding: '8px 10px', borderBottom: '1px solid #eee', fontWeight: 600 }}>{row.subject?.name || row.subject}</td>
                      {showEES && <td style={{ padding: '8px 10px', borderBottom: '1px solid #eee', textAlign: 'center' }}>{row.isEes ? 'Yes' : 'No'}</td>}
                      <td style={{ padding: '8px 10px', borderBottom: '1px solid #eee', textAlign: 'center' }}>{s1}</td>
                      <td style={{ padding: '8px 10px', borderBottom: '1px solid #eee', textAlign: 'center' }}>{s2}</td>
                      <td style={{ padding: '8px 10px', borderBottom: '1px solid #eee', textAlign: 'center', fontWeight: 600 }}>{ov}</td>
                      <td style={{ padding: '8px 10px', borderBottom: '1px solid #eee', textAlign: 'center', color: passed ? '#16a34a' : '#dc2626', fontWeight: 600 }}>
                        {ov === '-' ? '-' : passed ? 'Passed' : 'Failed'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: showEES ? '1fr 1fr' : '1fr', gap: 20, marginBottom: 28 }}>
          {showEES && (
            <div style={{ border: '1px solid #ccc', borderRadius: 12, padding: 18 }}>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10, color: '#1a1a2e' }}>EES Performance Summary</div>
              <div className="flex flex-col gap-2" style={{ fontSize: 13 }}>
                <div className="flex justify-between"><span style={{ color: '#555' }}>EES Average</span><span style={{ fontWeight: 700 }}>{eesAvg != null ? Number(eesAvg).toFixed(2) : '-'}</span></div>
                <div className="flex justify-between"><span style={{ color: '#555' }}>Evaluation Average</span><span style={{ fontWeight: 700 }}>{evaluationAvg != null ? Number(evaluationAvg).toFixed(2) : '-'}</span></div>
              </div>
            </div>
          )}
          <div style={{ border: '1px solid #ccc', borderRadius: 12, padding: 18 }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10, color: '#1a1a2e' }}>Overall Summary</div>
            <div className="flex flex-col gap-2" style={{ fontSize: 13 }}>
              <div className="flex justify-between"><span style={{ color: '#555' }}>Total Average</span><span style={{ fontWeight: 700 }}>{overallAvg != null ? Number(overallAvg).toFixed(2) : '-'}</span></div>
              <div className="flex justify-between"><span style={{ color: '#555' }}>Status</span><span style={{ fontWeight: 700, color: (status === 'Passed' || status === 'Promoted') ? '#16a34a' : '#dc2626' }}>{status || 'Pending'}</span></div>
              <div className="flex justify-between"><span style={{ color: '#555' }}>Class Rank</span><span style={{ fontWeight: 700 }}>{classRank || '-'}</span></div>
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 20, marginTop: 48, paddingTop: 20, borderTop: '1px solid #ddd' }}>
          {[{ label: 'Adviser', name: student.adviser || '' }, { label: 'Principal', name: '' }, { label: 'School Head', name: '' }].map((sig, i) => (
            <div key={i} style={{ textAlign: 'center' }}>
              <div style={{ borderBottom: '1px solid #999', marginBottom: 6, paddingBottom: 40 }}>{sig.name}</div>
              <div style={{ fontSize: 12, color: '#555' }}>{sig.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
