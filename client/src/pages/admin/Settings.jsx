import { useState, useEffect } from 'react';
import api from '../../api';
import { useRoleFlags } from '../../utils/portal';
import '../pages.css';

const defaultPass = { 1:50,2:50,3:50,4:50,5:50,6:50,7:50,8:50,9:80,10:80,11:75,12:75 };

export default function Settings() {
  // Pass rules are marks policy, so the academic coordinator owns them. The
  // director reviews but does not change them.
  const { canEditCurriculum } = useRoleFlags();
  const [rules, setRules] = useState({});
  const [subjects, setSubjects] = useState([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [loadingRules, setLoadingRules] = useState(true);
  const [loadingSubjects, setLoadingSubjects] = useState(true);

  useEffect(() => {
    api.get('/admin/settings/pass-rules')
      .then((res) => {
        const existing = {};
        (res.data.rules || []).forEach((r) => { existing[r.grade] = r.passMark; });
        for (let g = 1; g <= 12; g++) {
          if (!existing[g]) existing[g] = defaultPass[g];
        }
        setRules(existing);
      })
      .catch(() => {
        const fallback = {};
        for (let g = 1; g <= 12; g++) fallback[g] = defaultPass[g];
        setRules(fallback);
      })
      .finally(() => setLoadingRules(false));

    api.get('/admin/subjects')
      .then((res) => setSubjects(res.data.subjects || []))
      .catch(() => {})
      .finally(() => setLoadingSubjects(false));
  }, []);

  const handleRuleChange = (grade, val) => {
    setRules((prev) => ({ ...prev, [grade]: parseInt(val) || 0 }));
  };

  const saveRules = async () => {
    setSaving(true); setMsg('');
    try {
      const payload = [];
      for (let g = 1; g <= 12; g++) {
        payload.push({ grade: g, passMark: rules[g] ?? defaultPass[g] });
      }
      await api.post('/admin/settings/pass-rules', { rules: payload });
      setMsg('Pass rules saved.');
    } catch  {
      setMsg('Failed to save.');
    }
    setSaving(false);
  };

  const toggleEes = async (subj) => {
    try {
      await api.put(`/admin/subjects/${subj._id}`, { name: subj.name, isEes: !subj.isEes });
      setSubjects((prev) => prev.map((s) => s._id === subj._id ? { ...s, isEes: !s.isEes } : s));
    } catch  {}
  };

  return (
    <div className="page fade-in">
      <h2 className="page-title">Settings</h2>

      <div className="glass panel mb-4">
        <div className="panel-title">Pass Rules by Grade</div>
        {loadingRules ? <div className="spinner" /> : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((g) => (
                <div key={g}>
                  <label className="lb" style={{ fontSize: 13 }}>Grade {g}</label>
                  <input
                    disabled={!canEditCurriculum}
                    type="number"
                    min={0}
                    max={100}
                    value={rules[g] ?? defaultPass[g]}
                    onChange={(e) => handleRuleChange(g, e.target.value)}
                  />
                </div>
              ))}
            </div>
            <div className="flex items-center gap-3 mt-4">
              {canEditCurriculum && (
                <button className="btn btn-primary" disabled={saving} onClick={saveRules}>
                  {saving ? 'Saving...' : 'Save Rules'}
                </button>
              )}
              {!canEditCurriculum && <span className="tag tag-blue">Read Only</span>}
              {msg && <span className={msg.includes('Failed') ? 'error-text' : 'success-text'}>{msg}</span>}
            </div>
          </>
        )}
      </div>

      <div className="glass panel">
        <div className="panel-title">Failing / Pass-Fail Subjects</div>
        <div className="text-muted" style={{ fontSize: 13, marginBottom: 8 }}>
          Mark the subjects that must be considered for pass/fail evaluation.
          When none are selected, all of the student&apos;s subjects are considered.
        </div>
        {loadingSubjects ? <div className="spinner" /> : subjects.length === 0 ? (
          <div className="empty">No subjects found.</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Grade</th>
                  <th>Stream</th>
                  <th>Failing</th>
                </tr>
              </thead>
              <tbody>
                {subjects.map((s) => (
                  <tr key={s._id}>
                    <td style={{ fontWeight: 600 }}>{s.name}</td>
                    <td>Grade {s.gradeLevel}</td>
                    <td>{s.stream || '—'}</td>
                    <td>
                      <input
                        disabled={!canEditCurriculum}
                        type="checkbox"
                        checked={!!s.isEes}
                        onChange={() => toggleEes(s)}
                        style={{ width: 18, height: 18, cursor: canEditCurriculum ? 'pointer' : 'not-allowed' }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
