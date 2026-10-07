import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRoleFlags } from '../../utils/portal';
import api from '../../api';
import '../pages.css';

export default function AdminClassList() {
  const { base, isRegistrar } = useRoleFlags();
  const navigate = useNavigate();
  const [students, setStudents] = useState([]);
  const [metrics, setMetrics] = useState({});
  const [sections, setSections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({
    search: '', grade: '', section: '', sex: '', stream: '', year: '', suspended: ''
  });

  const fetchStudents = () => {
    setLoading(true);
    const params = {};
    Object.entries(filters).forEach(([k, v]) => { if (v) params[k] = v; });
    api.get('/admin/class-list', { params })
      .then((res) => {
        setStudents(res.data.students || []);
        setMetrics(res.data.metrics || {});
        setSections(res.data.sections || []);
      })
      .catch(() => { setStudents([]); setMetrics({}); setSections([]); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchStudents(); }, []);

  const applyFilters = () => { fetchStudents(); };

  // Group by grade+section while preserving sort order.
  const groups = [];
  const groupMap = {};
  students.forEach((s) => {
    const key = `${s.grade || s.grade_level}|${s.section}`;
    if (!groupMap[key]) {
      groupMap[key] = { key, grade: s.grade || s.grade_level, section: s.section, students: [] };
      groups.push(groupMap[key]);
    }
    groupMap[key].students.push(s);
  });

  const metricFor = (s) => {
    const key = `${s.grade || s.grade_level}|${s.section}`;
    const list = metrics[key] || [];
    return list.find((m) => m.studentId === (s.studentId || s.student_id));
  };

  return (
    <div className="page fade-in">
      <div className="page-head">
        <h2 className="page-title" style={{ marginBottom: 0 }}>Class List</h2>
      </div>

      <div className="glass panel mb-4">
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
          <select value={filters.section} onChange={(e) => setFilters({ ...filters, section: e.target.value })}>
            <option value="">All Sections</option>
            {(sections.length ? sections : ['A','B','C','D']).map((sec) => (
              <option key={sec} value={sec}>Section {sec}</option>
            ))}
          </select>
          <select value={filters.sex} onChange={(e) => setFilters({ ...filters, sex: e.target.value })}>
            <option value="">All Sex</option>
            <option value="M">Male</option>
            <option value="F">Female</option>
          </select>
          <select value={filters.stream} onChange={(e) => setFilters({ ...filters, stream: e.target.value })}>
            <option value="">All Streams</option>
            <option value="STEM">STEM</option>
            <option value="ABM">ABM</option>
            <option value="HUMSS">HUMSS</option>
            <option value="GAS">GAS</option>
            <option value="TVL">TVL</option>
          </select>
          <input
            placeholder="Year"
            style={{ width: 100 }}
            value={filters.year}
            onChange={(e) => setFilters({ ...filters, year: e.target.value })}
          />
          <select value={filters.suspended} onChange={(e) => setFilters({ ...filters, suspended: e.target.value })}>
            <option value="">All Status</option>
            <option value="true">Suspended</option>
            <option value="false">Active</option>
          </select>
          <button className="btn btn-primary btn-sm" onClick={applyFilters}>Filter</button>
        </div>
      </div>

      {loading ? (
        <div className="spinner" />
      ) : students.length === 0 ? (
        <div className="glass panel empty">No students found.</div>
      ) : (
        groups.map((group) => (
          <div className="glass panel mb-4" key={group.key}>
            <div className="panel-title">
              Grade {group.grade} — Section {group.section}
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Name</th>
                    <th>Student ID</th>
                    <th>Stream</th>
                    <th>Sex</th>
                    <th>Average</th>
                    <th>Rank</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {group.students.map((s, idx) => {
                    const m = metricFor(s);
                    return (
                      <tr key={s._id}>
                        <td className="text-muted">{idx + 1}</td>
                        <td style={{ fontWeight: 600 }}>{s.first_name || s.firstName} {s.last_name || s.lastName}</td>
                        <td className="text-muted">{s.student_id || s.studentId}</td>
                        <td>{s.stream || '-'}</td>
                        <td>{s.sex || '-'}</td>
                        <td>
                          {m?.avg != null
                            ? <span style={{ fontWeight: 600 }}>{m.avg}</span>
                            : <span className="text-muted">—</span>}
                        </td>
                        <td>
                          {m?.rank != null
                            ? <span className="tag tag-blue">#{m.rank}</span>
                            : <span className="text-muted">—</span>}
                        </td>
                        <td>
                          {s.is_suspended || s.isSuspended ? (
                            <span className="tag tag-red">Suspended</span>
                          ) : (
                            <span className="tag tag-green">Active</span>
                          )}
                        </td>
                        <td>
                          {!isRegistrar && (
                            <button className="btn btn-outline btn-sm" onClick={() => navigate(`${base}/student-marks/${s._id}`)}>View Marks</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
