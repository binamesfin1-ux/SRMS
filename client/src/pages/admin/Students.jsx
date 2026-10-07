import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useRoleFlags } from '../../utils/portal';
import api from '../../api';
import Icon from '../../components/Icon';
import Modal from '../../components/ui/Modal';
import '../pages.css';

export default function AdminStudents() {
  const { isDirector, isRegistrar, isAcademic, workspaceScoped, viewAs, base } = useRoleFlags();
  const navigate = useNavigate();
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ search: '', grade: '', risk: '', suspended: '' });
  const [suspendModal, setSuspendModal] = useState(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [lifecycleModal, setLifecycleModal] = useState(null);
  const [lifecycleForm, setLifecycleForm] = useState({ reason: '', notes: '', transferredTo: '' });
  const [importOpen, setImportOpen] = useState(false);
  const [importForm, setImportForm] = useState({ file: null, grade: '', section: 'A', stream: 'Social Science' });
  const [importResult, setImportResult] = useState(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');

  // Admissions belongs to the registrar; the academic coordinator only reads the
  // roster. Suspending/promoting/transferring a student stays a director action.
  const canView = isDirector || isRegistrar || isAcademic;
  // Editing an enrollment is admissions work, so the director can read the roll
  // but not correct it. Student discipline (promote/transfer/suspend) is the
  // director's own authority and stays with them.
  const canEdit = isRegistrar;
  const canViewMarks = !isRegistrar;

  const fetchStudents = () => {
    setLoading(true);
    const params = {};
    if (filters.search) params.search = filters.search;
    if (filters.grade) params.grade = filters.grade;
    if (filters.risk) params.risk = filters.risk;
    if (filters.suspended) params.suspended = filters.suspended;
    api.get('/admin/students', { params })
      .then((res) => setStudents(res.data.students || res.data || []))
      .catch(() => setStudents([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchStudents(); }, []);

  if (!canView) {
    return (
      <div className="page fade-in">
        <div className="empty" style={{ paddingTop: 80 }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
          <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Restricted</div>
          <div className="text-muted">You do not have permission to view the student roster.</div>
        </div>
      </div>
    );
  }

  const applyFilters = () => { fetchStudents(); };

  const handleSuspend = async (id) => {
    try {
      await api.put(`/admin/students/${id}/suspend`, { reason: suspendReason });
      setSuspendModal(null);
      setSuspendReason('');
      fetchStudents();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to suspend student.');
    }
  };

  const handleLifecycle = async (studentId, action) => {
    try {
      const body = { reason: lifecycleForm.reason, notes: lifecycleForm.notes };
      if (action === 'transfer') body.transferredTo = lifecycleForm.transferredTo;
      await api.post(`/admin/lifecycle/${studentId}/${action}`, body);
      setLifecycleModal(null);
      setLifecycleForm({ reason: '', notes: '', transferredTo: '' });
      fetchStudents();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to perform action.');
    }
  };

  const handleImport = async (e) => {
    e.preventDefault();
    if (!importForm.file) { setImportError('Choose a CSV file first.'); return; }
    setImporting(true);
    setImportError('');
    setImportResult(null);
    const fd = new FormData();
    fd.append('file', importForm.file);
    if (importForm.grade) fd.append('grade', importForm.grade);
    if (importForm.section) fd.append('section', importForm.section);
    if (importForm.stream) fd.append('stream', importForm.stream);
    try {
      const res = await api.post('/admin/students/import', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setImportResult(res.data);
      fetchStudents();
    } catch (err) {
      setImportError(err.response?.data?.error || 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const getRiskClass = (risk) => {
    const r = (risk || '').toLowerCase();
    if (r === 'safe') return 'risk-safe';
    if (r === 'watch') return 'risk-watch';
    if (r === 'high risk' || r === 'high') return 'risk-high';
    if (r === 'critical') return 'risk-critical';
    return '';
  };

  return (
    <div className="page fade-in">
      <div className="page-head">
        <div>
          <h2 className="page-title" style={{ marginBottom: 0 }}>Students</h2>
          <p className="text-muted">Manage students, enrollments, and discipline</p>
        </div>
        {canEdit && (
            <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
              <button className="btn btn-outline flex items-center gap-2" onClick={() => { setImportOpen(true); setImportResult(null); setImportError(''); }}>
                <Icon name="upload" size={16} />
                Import CSV
              </button>
              <Link to={`${base}/student-add`} className="btn btn-primary flex items-center gap-2">
                <Icon name="plus" size={16} />
                Add Student
              </Link>
            </div>
          )}
      </div>

      <div className="glass panel mb-4">
        <div className="panel-title flex items-center gap-2">
          <Icon name="filter" size={16} />
          Filters
        </div>
        <div className="filters">
          <input
            placeholder="Search name or ID..."
            value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && applyFilters()}
          />
          <select value={filters.grade} onChange={(e) => setFilters({ ...filters, grade: e.target.value })}>
            <option value="">All Grades</option>
            {[7,8,9,10,11,12].map(g => <option key={g} value={g}>Grade {g}</option>)}
          </select>
          <select value={filters.risk} onChange={(e) => setFilters({ ...filters, risk: e.target.value })}>
            <option value="">All Risk Levels</option>
            <option value="Safe">Safe</option>
            <option value="Watch">Watch</option>
            <option value="High Risk">High Risk</option>
            <option value="Critical">Critical</option>
          </select>
          <select value={filters.suspended} onChange={(e) => setFilters({ ...filters, suspended: e.target.value })}>
            <option value="">All Status</option>
            <option value="true">Suspended</option>
            <option value="false">Active</option>
          </select>
          <button className="btn btn-primary btn-sm flex items-center gap-2" onClick={applyFilters}>
            <Icon name="search" size={14} />
            Apply
          </button>
        </div>
      </div>

      {loading ? (
        <div className="spinner" />
      ) : students.length === 0 ? (
        <div className="glass panel empty">No students found.</div>
      ) : (
        <div className="glass panel">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>ID</th>
                  <th>Grade</th>
                  <th>Section</th>
                  <th>Stream</th>
                  <th>Risk</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const initials = `${(s.first_name || s.firstName || '')[0] || ''}${(s.last_name || s.lastName || '')[0] || ''}`.toUpperCase();
                  return (
                    <tr key={s._id}>
                      <td>
                        <div className="flex items-center gap-2">
                          <div className="avatar-sm">{initials}</div>
                          <span style={{ fontWeight: 600 }}>{s.first_name || s.firstName} {s.last_name || s.lastName}</span>
                        </div>
                      </td>
                      <td className="text-muted">{s.student_id || s.studentId}</td>
                      <td>{s.grade || s.grade_level}</td>
                      <td>{s.section}</td>
                      <td>{s.stream || '-'}</td>
                      <td><span className={getRiskClass(s.risk_level || s.riskLevel)}>{s.risk_level || s.riskLevel || 'N/A'}</span></td>
                      <td>
                        {(() => {
                          const st = (s.status || 'active').toLowerCase();
                          const cls = st === 'active' ? 'tag-green' : st === 'graduated' ? 'tag-blue' : st === 'transferred' ? 'tag-yellow' : st === 'withdrawn' ? 'tag-red' : st === 'suspended' ? 'tag-red' : 'tag-gray';
                          return <span className={`tag ${cls}`}>{s.status || 'Active'}</span>;
                        })()}
                      </td>
                      <td>
                        <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                          {canEdit && (
                            <button className="btn btn-outline btn-sm" onClick={() => navigate(`${base}/student-edit/${s._id}`)}>Edit</button>
                          )}
                          {canViewMarks && (
                            <button className="btn btn-outline btn-sm" onClick={() => navigate(`${base}/student-marks/${s._id}`)}>Marks</button>
                          )}
                          {isDirector && (!s.status || s.status === 'active') && (
                            <>
                              <button className="btn btn-outline btn-sm" style={{ borderColor: 'var(--primary)', color: 'var(--primary)' }} onClick={() => { setLifecycleModal({ studentId: s.student_id || s.studentId, action: 'promote' }); setLifecycleForm({ reason: '', notes: '', transferredTo: '' }); }}>Promote</button>
                              <button className="btn btn-outline btn-sm" onClick={() => { setLifecycleModal({ studentId: s.student_id || s.studentId, action: 'transfer' }); setLifecycleForm({ reason: '', notes: '', transferredTo: '' }); }}>Transfer</button>
                              <button className="btn btn-danger btn-sm" onClick={() => setSuspendModal(s._id)}>Suspend</button>
                            </>
                          )}
                          {isDirector && (s.status === 'transferred' || s.status === 'withdrawn' || s.status === 'inactive') && (
                            <button className="btn btn-success btn-sm" onClick={() => { setLifecycleModal({ studentId: s.student_id || s.studentId, action: 'reactivate' }); setLifecycleForm({ reason: '', notes: '', transferredTo: '' }); }}>Reactivate</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {suspendModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}
          onClick={() => setSuspendModal(null)}>
          <div className="glass card" style={{ width: 400, padding: 28 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginBottom: 16, fontSize: 18 }}>Suspend Student</h3>
            <div className="mb-3">
              <label style={{ fontSize: 13, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>Reason</label>
              <textarea
                rows={3}
                placeholder="Enter reason for suspension..."
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
              />
            </div>
            <div className="flex gap-2" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setSuspendModal(null)}>Cancel</button>
              <button className="btn btn-danger btn-sm" onClick={() => handleSuspend(suspendModal)}>Confirm Suspend</button>
            </div>
          </div>
        </div>
      )}

      {lifecycleModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}
          onClick={() => setLifecycleModal(null)}>
          <div className="glass card" style={{ width: 420, padding: 28 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginBottom: 16, fontSize: 18, textTransform: 'capitalize' }}>
              {lifecycleModal.action} Student — {lifecycleModal.studentId}
            </h3>
            <div className="flex flex-col gap-3">
              {lifecycleModal.action === 'transfer' && (
                <div>
                  <label style={{ fontSize: 13, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>Transfer To (School)</label>
                  <input placeholder="Destination school name" value={lifecycleForm.transferredTo}
                    onChange={(e) => setLifecycleForm((f) => ({ ...f, transferredTo: e.target.value }))} />
                </div>
              )}
              <div>
                <label style={{ fontSize: 13, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>Reason</label>
                <textarea rows={2} placeholder="Enter reason..." value={lifecycleForm.reason}
                  onChange={(e) => setLifecycleForm((f) => ({ ...f, reason: e.target.value }))} />
              </div>
              <div>
                <label style={{ fontSize: 13, color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>Notes</label>
                <input placeholder="Optional notes" value={lifecycleForm.notes}
                  onChange={(e) => setLifecycleForm((f) => ({ ...f, notes: e.target.value }))} />
              </div>
            </div>
            <div className="flex gap-2 mt-4" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setLifecycleModal(null)}>Cancel</button>
              <button className="btn btn-primary btn-sm" onClick={() => handleLifecycle(lifecycleModal.studentId, lifecycleModal.action)}>
                Confirm {lifecycleModal.action}
              </button>
            </div>
          </div>
        </div>
      )}

      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Bulk Import Students"
        footer={
          <>
            <button className="btn btn-ghost btn-sm" onClick={() => setImportOpen(false)}>Close</button>
            <button
              className="btn btn-primary btn-sm"
              onClick={handleImport}
              disabled={importing}
            >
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
                onChange={(e) => setImportForm((f) => ({ ...f, file: e.target.files[0] }))}
                required
              />
            </div>
            <p className="text-muted" style={{ fontSize: 13, margin: 0 }}>
              Headers: firstName, lastName, sex, age, phone, email, faydaId, grade, section, stream,
              academicYear, guardianName, guardianPhone, guardianEmail. Blank grade/section/stream columns
              fall back to the values chosen here. Rows that fail are reported and skipped.
            </p>
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <div>
                <label className="lb">Default Grade</label>
                <select value={importForm.grade} onChange={(e) => setImportForm((f) => ({ ...f, grade: e.target.value }))}>
                  <option value="">Row value</option>
                  {[7,8,9,10,11,12].map(g => <option key={g} value={g}>Grade {g}</option>)}
                </select>
              </div>
              <div>
                <label className="lb">Default Section</label>
                <input value={importForm.section} onChange={(e) => setImportForm((f) => ({ ...f, section: e.target.value }))} />
              </div>
              <div>
                <label className="lb">Default Stream</label>
                <select value={importForm.stream} onChange={(e) => setImportForm((f) => ({ ...f, stream: e.target.value }))}>
                  <option value="Social Science">Social Science</option>
                  <option value="Natural Science">Natural Science</option>
                </select>
              </div>
            </div>
            {importError && <div className="error-text">{importError}</div>}
            {importResult && (
              <div className="glass" style={{ padding: 12, fontSize: 14 }}>
                <div>
                  <span className="tag tag-green">Imported {importResult.imported}</span>{' '}
                  <span className="tag tag-red">Failed {importResult.failed}</span>
                </div>
                {importResult.errors && importResult.errors.length > 0 && (
                  <ul className="list" style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', maxHeight: 180, overflow: 'auto' }}>
                    {importResult.errors.map((er, i) => (
                      <li key={i} className="text-muted" style={{ fontSize: 13, padding: '3px 0' }}>
                        Row {er.row}: {er.message}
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
