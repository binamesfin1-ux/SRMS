import { useState, useEffect } from 'react';
import api from '../../api';
import { useRoleFlags } from '../../utils/portal';
import '../../components/portal.css';
import '../pages.css';

export default function AcademicStructure() {
  // The coordinator owns the curriculum. Everyone else who reaches this page —
  // including the director — sees it read-only.
  const { canEditCurriculum } = useRoleFlags();
  const [tab, setTab] = useState('years');
  const [years, setYears] = useState([]);
  const [terms, setTerms] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [scales, setScales] = useState([]);
  const [loading, setLoading] = useState(false);

  const [yForm, setYForm] = useState({ name: '', startDate: '', endDate: '', isCurrent: false });
  const [tForm, setTForm] = useState({ academicYearId: '', name: '', startDate: '', endDate: '', order: 1 });
  const [sForm, setSForm] = useState({ termId: '', name: '', startDate: '', endDate: '', order: 1 });
  const [scForm, setScForm] = useState({ gradeLevel: 9, gradeLetter: '', minScore: 0, maxScore: 100, points: 0, isPass: true, order: 0 });

  const refetch = async (t) => {
    setLoading(true);
    try {
      if (t === 'years' || t === 'terms' || t === 'semesters') {
        const [yr, tm, sm] = await Promise.all([
          api.get('/academic/years'),
          api.get('/academic/terms'),
          api.get('/academic/semesters')
        ]);
        setYears(yr.data.academicYears || []);
        setTerms(tm.data.terms || []);
        setSemesters(sm.data.semesters || []);
      } else {
        const res = await api.get('/academic/grade-scales');
        setScales(res.data.gradeScales || []);
      }
    } catch  {}
    setLoading(false);
  };

  useEffect(() => { refetch(tab); }, []);

  const post = async (url, body) => { try { await api.post(url, body); refetch(tab); } catch (e) { alert(e.response?.data?.error || 'Failed'); } };
  const put = async (url, body) => { try { await api.put(url, body); refetch(tab); } catch (e) { alert(e.response?.data?.error || 'Failed'); } };
  const del = async (url) => { try { await api.delete(url); refetch(tab); } catch (e) { alert(e.response?.data?.error || 'Failed'); } };

  const tabs = [
    { key: 'years', label: 'Academic Years' },
    { key: 'terms', label: 'Terms' },
    { key: 'semesters', label: 'Semesters' },
    { key: 'scales', label: 'Grade Scales' }
  ];

  if (loading) return <div className="page fade-in"><div className="spinner" /></div>;

  return (
    <div className="page fade-in">
      <div className="portal-kicker">Academics Workspace</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <h2 className="page-title" style={{ marginBottom: 0 }}>Academic Structure</h2>
        {!canEditCurriculum && <span className="tag tag-blue">Read Only</span>}
      </div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
        {tabs.map(t => (
          <button key={t.key} className={`btn btn-sm${tab === t.key ? ' btn-primary' : ' btn-ghost'}`} onClick={() => { setTab(t.key); refetch(t.key); }}>{t.label}</button>
        ))}
      </div>

      {tab === 'years' && (
        <div style={{ display: 'grid', gridTemplateColumns: canEditCurriculum ? '340px 1fr' : '1fr', gap: 20 }}>
          {canEditCurriculum && (
          <div className="glass panel">
            <div className="panel-title">New Academic Year</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input placeholder="Name (e.g. 2025-26)" value={yForm.name} onChange={e => setYForm({ ...yForm, name: e.target.value })} />
              <input type="date" value={yForm.startDate} onChange={e => setYForm({ ...yForm, startDate: e.target.value })} />
              <input type="date" value={yForm.endDate} onChange={e => setYForm({ ...yForm, endDate: e.target.value })} />
              <label style={{ fontSize: 13 }}><input type="checkbox" checked={yForm.isCurrent} onChange={e => setYForm({ ...yForm, isCurrent: e.target.checked })} /> Set as current</label>
              <button className="btn btn-primary" onClick={() => post('/academic/years', yForm)}>Create</button>
            </div>
          </div>
          )}
          <div className="glass panel">
            <div className="panel-title">Academic Years</div>
            {years.length === 0 ? <div className="empty">No academic years yet.</div> : years.map(y => (
              <div key={y._id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--card-border)' }}>
                <div>
                  <strong>{y.name}</strong> {y.isCurrent && <span className="tag tag-blue">Current</span>}
                  <div className="text-muted" style={{ fontSize: 12 }}>{new Date(y.startDate).toLocaleDateString()} → {new Date(y.endDate).toLocaleDateString()}</div>
                </div>
                {canEditCurriculum && (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn btn-sm btn-primary" onClick={() => put(`/academic/years/${y._id}`, { isCurrent: true })}>Set Current</button>
                  <button className="btn btn-sm btn-danger" onClick={() => del(`/academic/years/${y._id}`)}>Delete</button>
                </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'terms' && (
        <div style={{ display: 'grid', gridTemplateColumns: canEditCurriculum ? '340px 1fr' : '1fr', gap: 20 }}>
          {canEditCurriculum && (
          <div className="glass panel">
            <div className="panel-title">New Term</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <select value={tForm.academicYearId} onChange={e => setTForm({ ...tForm, academicYearId: e.target.value })}>
                <option value="">Select academic year…</option>
                {years.map(y => <option key={y._id} value={y._id}>{y.name}</option>)}
              </select>
              <input placeholder="Term name (e.g. First Term)" value={tForm.name} onChange={e => setTForm({ ...tForm, name: e.target.value })} />
              <input type="date" value={tForm.startDate} onChange={e => setTForm({ ...tForm, startDate: e.target.value })} />
              <input type="date" value={tForm.endDate} onChange={e => setTForm({ ...tForm, endDate: e.target.value })} />
              <button className="btn btn-primary" onClick={() => post('/academic/terms', tForm)}>Create</button>
            </div>
          </div>
          )}
          <div className="glass panel">
            <div className="panel-title">Terms</div>
            {terms.length === 0 ? <div className="empty">No terms.</div> : terms.map(t => (
              <div key={t._id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--card-border)' }}>
                <div><strong>{t.name}</strong> <span className="text-muted">({years.find(y => String(y._id) === t.academicYearId)?.name})</span></div>
                {canEditCurriculum && <button className="btn btn-sm btn-danger" onClick={() => del(`/academic/terms/${t._id}`)}>Delete</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'semesters' && (
        <div style={{ display: 'grid', gridTemplateColumns: canEditCurriculum ? '340px 1fr' : '1fr', gap: 20 }}>
          {canEditCurriculum && (
          <div className="glass panel">
            <div className="panel-title">New Semester</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <select value={sForm.termId} onChange={e => setSForm({ ...sForm, termId: e.target.value })}>
                <option value="">Select term…</option>
                {terms.map(t => <option key={t._id} value={t._id}>{t.name}</option>)}
              </select>
              <input placeholder="Semester name" value={sForm.name} onChange={e => setSForm({ ...sForm, name: e.target.value })} />
              <input type="date" value={sForm.startDate} onChange={e => setSForm({ ...sForm, startDate: e.target.value })} />
              <input type="date" value={sForm.endDate} onChange={e => setSForm({ ...sForm, endDate: e.target.value })} />
              <button className="btn btn-primary" onClick={() => post('/academic/semesters', sForm)}>Create</button>
            </div>
          </div>
          )}
          <div className="glass panel">
            <div className="panel-title">Semesters</div>
            {semesters.length === 0 ? <div className="empty">No semesters.</div> : semesters.map(s => (
              <div key={s._id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--card-border)' }}>
                <div><strong>{s.name}</strong> <span className="text-muted">({terms.find(t => String(t._id) === s.termId)?.name})</span></div>
                {canEditCurriculum && <button className="btn btn-sm btn-danger" onClick={() => del(`/academic/semesters/${s._id}`)}>Delete</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'scales' && (
        <div className="glass panel">
          <div className="panel-title">Grade Scale Configuration</div>
          <div className="text-muted" style={{ fontSize: 13, marginBottom: 12 }}>
            Define the grade letters and score ranges for each grade level. The GPA shown in analytics uses this configuration.
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Grade</th><th>Letter</th><th>Min</th><th>Max</th><th>Points</th><th>Pass</th>{canEditCurriculum && <th></th>}</tr></thead>
              <tbody>
                {[9, 10, 11, 12].map(g => (
                  <tr key={g}>
                    <td><strong>Grade {g}</strong></td>
                    {scales.filter(s => s.gradeLevel === g).map(s => (
                      <td key={s._id} colSpan={1} style={{ textAlign: 'center' }}>{s.gradeLetter}</td>
                    ))}
                    <td colSpan={3} style={{ textAlign: 'center' }}>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {scales.filter(s => s.gradeLevel === g).map(s => `${s.gradeLetter}(${s.minScore}-${s.maxScore})`).join(' / ') || '—'}
                      </span>
                    </td>
                    <td />
                    {canEditCurriculum && (
                    <td>
                      <button className="btn btn-sm btn-primary" onClick={() => {
                        const existing = scales.find(s => s.gradeLevel === g);
                        if (existing) { setScForm({ gradeLevel: g, gradeLetter: existing.gradeLetter, minScore: existing.minScore, maxScore: existing.maxScore, points: existing.points, isPass: existing.isPass, order: existing.order }); }
                        else { setScForm({ gradeLevel: g, gradeLetter: 'B', minScore: 80, maxScore: 89, points: 3, isPass: true, order: 0 }); }
                      }}>Edit</button>
                    </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canEditCurriculum && (
          <div style={{ display: 'grid', gridTemplateColumns: '100px 80px 80px 80px 60px 60px 80px', gap: 8, marginTop: 12, alignItems: 'center' }}>
            <input placeholder="Letter" value={scForm.gradeLetter} onChange={e => setScForm({ ...scForm, gradeLetter: e.target.value })} style={{ textAlign: 'center' }} />
            <input type="number" placeholder="Min" value={scForm.minScore} onChange={e => setScForm({ ...scForm, minScore: e.target.value })} style={{ textAlign: 'center' }} />
            <input type="number" placeholder="Max" value={scForm.maxScore} onChange={e => setScForm({ ...scForm, maxScore: e.target.value })} style={{ textAlign: 'center' }} />
            <input type="number" placeholder="Points" value={scForm.points} onChange={e => setScForm({ ...scForm, points: e.target.value })} style={{ textAlign: 'center' }} />
            <select value={scForm.isPass} onChange={e => setScForm({ ...scForm, isPass: e.target.value === 'true' })} style={{ textAlign: 'center' }}>
              <option value="true">Pass</option>
              <option value="false">Fail</option>
            </select>
            <button className="btn btn-primary" style={{ gridColumn: '1 / -1' }} onClick={() => post('/academic/grade-scales', scForm)}>
              Save Scale for Grade {scForm.gradeLevel}
            </button>
          </div>
          )}
        </div>
      )}
    </div>
  );
}