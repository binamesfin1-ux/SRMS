import { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import api from '../../api';
import Icon from '../../components/Icon';
import Modal from '../../components/ui/Modal';
import '../pages.css';
import './marksEntry.css';

export default function MarksEntry() {
  const { session } = useAuth();
  const [students, setStudents] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [marks, setMarks] = useState({});
  const [allowedClasses, setAllowedClasses] = useState([]);
  const [requireSelection, setRequireSelection] = useState(false);
  const [grade, setGrade] = useState('');
  const [section, setSection] = useState('');
  const [lastClass, setLastClass] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [importResult, setImportResult] = useState(null);

  // The sheet is the same view for every subject, so selecting a different
  // subject must not send the teacher back to an empty class list. This used to
  // be dead state, which meant the page could not remember what was already
  // loaded and re-rendered an empty grid on return.
  useEffect(() => {
    if (lastClass && !grade && !section) {
      const [g, s] = lastClass.split('-');
      setGrade(g);
      setSection(s);
    }
  }, [lastClass, grade, section]);
  const [semester, setSemester] = useState('1');
  const [academicYear, setAcademicYear] = useState(new Date().getFullYear().toString());
  const [autoStatus, setAutoStatus] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [error, setError] = useState('');

  const isHomeroom = session?.role === 'homeroom_teacher';
  const isDirector = session?.role === 'admin' || session?.role === 'director';
  const isSubjectTeacher = session?.role === 'subject_teacher';

  const loadSheet = (g, s, sem, yr) => {
    setLoading(true);
    setSaveMsg(''); setError('');
    api.get('/admin/marks-entry/sheet', {
      params: { grade: g, section: s, semester: sem, academicYear: yr }
    }).then((res) => {
      setStudents(res.data.students || []);
      setSubjects(res.data.subjects || []);
      setMarks(res.data.marks || {});
      setAllowedClasses(res.data.allowedClasses || []);
      setRequireSelection(!!res.data.requireSelection);
      setAutoStatus(res.data.autoStatus || []);
      if (res.data.requireSelection) {
        setStudents([]); setSubjects([]); setMarks({}); setAutoStatus([]);
      }
      const cls = (g && s) ? `${g}-${s}` : '';
      setLastClass(cls);
    }).catch((err) => {
      setError(err.response?.data?.error || 'Failed to load sheet.');
      setStudents([]); setSubjects([]); setMarks({});
    }).finally(() => setLoading(false));
  };

  useEffect(() => {
    // Auto-load the homeroom teacher's default class.
    if (session?.role === 'homeroom_teacher') {
      if (session.homeroom_grade && session.homeroom_section) {
        setGrade(String(session.homeroom_grade));
        setSection(session.homeroom_section);
        loadSheet(String(session.homeroom_grade), session.homeroom_section, '1', new Date().getFullYear().toString());
      } else {
        loadSheet('', '', '1', new Date().getFullYear().toString());
      }
    } else if (session?.role === 'admin' || session?.role === 'director') {
      loadSheet('', '', '1', new Date().getFullYear().toString());
    } else {
      setLoading(false);
    }
  }, []);

  const changeClass = () => {
    loadSheet(grade, section, semester, academicYear);
  };

  const changeSemester = (val) => {
    setSemester(val);
    if (grade && section) loadSheet(grade, section, val, academicYear);
    else if (!isHomeroom) loadSheet(grade, section, val, academicYear);
  };

  const setCell = (studentId, subjectId, value) => {
    const key = `${studentId}|${subjectId}`;
    // Marks now come back as an object carrying provenance; keep that shape so
    // the source badge stays correct while the teacher types over it.
    setMarks(prev => {
      const existing = prev[key];
      const base = (existing && typeof existing === 'object') ? existing : {};
      return {
        ...prev,
        [key]: {
          ...base,
          score: value,
          manualScore: value === '' ? null : value,
          scoreSource: value === '' ? 'none' : 'manual'
        }
      };
    });
  };

  const cellValue = (studentId, subjectId) => {
    const m = marks[`${studentId}|${subjectId}`];
    if (m === undefined || m === null) return '';
    if (typeof m === 'object') return m.manualScore ?? m.score ?? '';
    return m;
  };

  const cellMeta = (studentId, subjectId) => {
    const m = marks[`${studentId}|${subjectId}`];
    return (m && typeof m === 'object') ? m : null;
  };

  const autoFor = (subjectId) => autoStatus.find(a => a.subjectId === subjectId) || null;

  const saveAll = async () => {
    if (!grade || !section) { setSaveMsg('Select grade and section first.'); return; }
    setSaving(true);
    setSaveMsg('');
    const rows = students.map(s => {
      const m = {};
      subjects.forEach(sub => {
        const raw = cellValue(s.studentId, sub._id);
        if (raw !== undefined && raw !== null && raw !== '') m[sub._id] = raw;
      });
      return { studentId: s.studentId, marks: m };
    }).filter(r => Object.keys(r.marks).length > 0);
    try {
      const res = await api.post('/admin/marks-entry/batch', {
        grade: Number(grade), section, semester: Number(semester), academicYear, rows
      });
      const autoCount = autoStatus.filter(a => a.autoCalculated).length;
      setSaveMsg(
        `Saved ${res.data.saved} score(s) for ${semester === '1' ? 'Semester 1' : 'Semester 2'}.`
        + (autoCount ? ` ${autoCount} subject(s) also calculate automatically from exams.` : '')
      );
      // Reload so exam-derived values and source badges refresh from the server.
      loadSheet(grade, section, semester, academicYear);
    } catch (err) {
      setSaveMsg(err.response?.data?.error || 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  const openImport = () => {
    setImportFile(null);
    setImportError('');
    setImportResult(null);
    setImportOpen(true);
  };

  const handleImport = async (e) => {
    e.preventDefault();
    if (!importFile) { setImportError('Choose a CSV file first.'); return; }
    setImporting(true);
    setImportError('');
    setImportResult(null);
    const fd = new FormData();
    fd.append('file', importFile);
    fd.append('semester', semester);
    fd.append('academicYear', academicYear);
    try {
      const res = await api.post('/admin/marks/import', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setImportResult(res.data);
      // Refresh the grid so any row just imported shows up immediately.
      if (grade && section) loadSheet(grade, section, semester, academicYear);
    } catch (err) {
      setImportError(err.response?.data?.error || 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  if (isSubjectTeacher) {
    return (
      <div className="page fade-in">
        <div className="empty" style={{ paddingTop: 80 }}>
          <Icon name="shield" size={48} style={{ marginBottom: 16, color: 'var(--danger)' }} />
          <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Homeroom Teachers Only</div>
          <div className="text-muted">Marks entry is available only to homeroom teachers for the class assigned to them.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>Marks Entry — Class Spreadsheet</h2>
        <div className="text-muted" style={{ fontSize: 13 }}>
          {isHomeroom ? 'You can enter marks only for your assigned class.' : isDirector ? 'Director — read-only view. Teachers enter marks for their classes.' : 'Director — all classes.'}
        </div>
      </div>

      <div className="glass panel mb-4">
        <div className="filters">
          {((isDirector && !isHomeroom) || allowedClasses.length > 1) && (
            <>
              <select value={grade} onChange={e => setGrade(e.target.value)}>
                <option value="">Grade</option>
                {new Set(students.map(s => s.grade)).size === 0 && [7,8,9,10,11,12].map(g => <option key={g} value={g}>Grade {g}</option>)}
                {[...new Set(students.map(s => s.grade))].map(g => <option key={g} value={g}>Grade {g}</option>)}
              </select>
              <select value={section} onChange={e => setSection(e.target.value)}>
                <option value="">Section</option>
                {(allowedClasses.length > 1 ? [...new Set(allowedClasses.map(c => c.section))] : []).map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <button className="btn btn-outline btn-sm" onClick={changeClass}>Load Class</button>
            </>
          )}
          {isHomeroom && allowedClasses.length <= 1 && grade && section && (
            <span className="text-muted" style={{ fontSize: 13 }}>
              Class: <strong>Grade {grade} — Section {section}</strong>
            </span>
          )}
          <select value={semester} onChange={e => changeSemester(e.target.value)}>
            <option value="1">Semester 1</option>
            <option value="2">Semester 2</option>
          </select>
          <input style={{ width: 120 }} placeholder="Year" value={academicYear} onChange={e => setAcademicYear(e.target.value)} />
          {!isHomeroom && (
            <button className="btn btn-primary btn-sm" onClick={changeClass} disabled={loading}>Load</button>
          )}
          {!isDirector && (
            <button className="btn btn-outline btn-sm flex items-center gap-2" onClick={openImport}>
              <Icon name="upload" size={14} /> Import CSV
            </button>
          )}
        </div>
      </div>

      {error && <div className="glass panel mb-4" style={{ borderColor: 'var(--danger)' }}><div className="error-text">{error}</div></div>}

      {loading ? (
        <div className="spinner" />
      ) : requireSelection ? (
        <div className="glass panel">
          {allowedClasses.length > 1 && (
            <>
              <div className="panel-title">Select your class</div>
              <div className="filters">
                <select value={grade} onChange={e => setGrade(e.target.value)}>
                  <option value="">Grade</option>
                  {[...new Set(allowedClasses.map(c => c.grade))].map(g => <option key={g} value={g}>Grade {g}</option>)}
                </select>
                <select value={section} onChange={e => setSection(e.target.value)}>
                  <option value="">Section</option>
                  {allowedClasses.filter(c => !grade || c.grade === Number(grade)).map(c => <option key={c.section} value={c.section}>{c.section}</option>)}
                </select>
                <button className="btn btn-primary btn-sm" onClick={changeClass} disabled={!grade || !section}>Open Class</button>
              </div>
            </>
          )}
          {(allowedClasses.length === 1) && (
            <button className="btn btn-primary" onClick={() => { setGrade(String(allowedClasses[0].grade)); setSection(allowedClasses[0].section); loadSheet(String(allowedClasses[0].grade), allowedClasses[0].section, semester, academicYear); }}>
              Open My Class (Grade {allowedClasses[0].grade} - {allowedClasses[0].section})
            </button>
          )}
        </div>
      ) : students.length === 0 || subjects.length === 0 ? (
        <div className="glass panel"><div className="empty">No students or subjects found for this class.</div></div>
      ) : (
        <div className="glass panel">
          <div className="table-wrap">
            <table className="ms-table">
              <thead>
                <tr>
                  <th className="ms-id">Student</th>
                  {subjects.map(sub => {
                    const auto = autoFor(sub._id);
                    return (
                      <th key={sub._id} className={sub.isEes ? 'ms-ees' : ''}>
                        {sub.name}
                        {sub.isEes ? <span className="ms-ees-tag">EES</span> : null}
                        {auto?.autoCalculated ? (
                          <span className="ms-auto-tag" title={`Calculated automatically from ${auto.contributingCount} exam(s). Manual entry still works and overrides this.`}>
                            Auto
                          </span>
                        ) : auto && auto.examCount > 0 ? (
                          <span className="ms-auto-tag ms-auto-off" title={`${auto.contributingCount} of ${auto.examCount} exam(s) count toward the mark, so manual entry is expected.`}>
                            Partial
                          </span>
                        ) : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {students.map(student => (
                  <tr key={student._id}>
                    <td className="ms-id">
                      <div className="ms-student">{student.firstName} {student.lastName}</div>
                      <div className="ms-student-id">{student.studentId}</div>
                    </td>
                    {subjects.map(sub => {
                      const meta = cellMeta(student.studentId, sub._id);
                      const examScore = meta?.examScore;
                      const auto = autoFor(sub._id);
                      const source = meta?.scoreSource;
                      return (
                        <td key={sub._id}>
                          <input
                            className={`ms-cell${source === 'exam' ? ' ms-cell-auto' : ''}`}
                            type="number"
                            min={0} max={100}
                            placeholder="—"
                            readOnly={isDirector}
                            value={cellValue(student.studentId, sub._id)}
                            onChange={e => setCell(student.studentId, sub._id, e.target.value)}
                            title={
                              source === 'exam'
                                ? `Auto-calculated: ${examScore}${meta?.examContributors?.length ? ` from ${meta.examContributors.map(c => `${c.title} (${c.score})`).join(', ')}` : ''}. Type a value to override.`
                                : source === 'manual'
                                  ? 'Entered manually. Clear the cell to fall back to the exam result.'
                                  : auto?.autoCalculated
                                    ? 'Auto-calculated from exams. Manual entry is optional.'
                                    : ''
                            }
                          />
                          {source === 'exam' && <div className="ms-cell-note">from exam</div>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {isDirector ? (
            <div className="text-muted" style={{ marginTop: 12, fontSize: 13 }}>
              You're viewing marks read-only. Only teachers can enter or edit marks.
            </div>
          ) : (
            <div className="flex items-center gap-3 mt-3">
              <button className="btn btn-success" onClick={saveAll} disabled={saving || !grade || !section}>
                {saving ? 'Saving...' : 'Save All Marks'}
              </button>
              {saveMsg && <span className={saveMsg.includes('Failed') || saveMsg.includes('first') ? 'error-text' : 'success-text'}>{saveMsg}</span>}
            </div>
          )}
        </div>
      )}

      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Marks CSV"
        footer={
          <>
            <button className="btn btn-ghost btn-sm" onClick={() => setImportOpen(false)}>Close</button>
            <button className="btn btn-primary btn-sm" onClick={handleImport} disabled={importing}>
              {importing ? 'Importing...' : 'Import CSV'}
            </button>
          </>
        }
      >
        <form onSubmit={handleImport}>
          <div className="flex flex-col gap-3">
            <div>
              <label className="lb">CSV File</label>
              <input
                type="file"
                accept=".csv,.txt"
                onChange={(e) => setImportFile(e.target.files[0])}
                required
              />
            </div>
            <p className="text-muted" style={{ fontSize: 13, margin: 0 }}>
              Headers: Student ID, Subject, Score, Semester, Acad Year (the marks sheet from Export Data imports
              unchanged). Blank Semester/Acad Year columns use the semester and year chosen on this page. Rows
              whose score is calculated from exams are skipped so they stay attached to their exams, and rows
              that fail are reported without stopping the rest of the file.
            </p>
            {importError && <div className="error-text">{importError}</div>}
            {importResult && (
              <div className="glass" style={{ padding: 12, fontSize: 14 }}>
                <div>
                  <span className="tag tag-green">Imported {importResult.imported}</span>{' '}
                  {(importResult.updated || 0) > 0 && <span className="tag tag-green">Updated {importResult.updated}</span>}{' '}
                  {(importResult.skipped || 0) > 0 && <span className="tag tag-amber">Skipped {importResult.skipped}</span>}{' '}
                  <span className="tag tag-red">Failed {importResult.failed}</span>
                </div>
                {importResult.errors?.length > 0 && (
                  <ul className="list" style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', maxHeight: 140, overflow: 'auto' }}>
                    {importResult.errors.map((er, i) => (
                      <li key={i} className="error-text" style={{ fontSize: 13, padding: '3px 0' }}>
                        Row {er.row}: {er.message}
                      </li>
                    ))}
                  </ul>
                )}
                {importResult.notes?.length > 0 && (
                  <ul className="list" style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', maxHeight: 140, overflow: 'auto' }}>
                    {importResult.notes.map((n, i) => (
                      <li key={i} className="text-muted" style={{ fontSize: 13, padding: '3px 0' }}>
                        Row {n.row}: {n.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </form>
      </Modal>
    </div>
  );
}
