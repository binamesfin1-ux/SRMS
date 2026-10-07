import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import api from '../../api';
import '../pages.css';

export default function AdminTeachers() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [teachers, setTeachers] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchData = () => {
    setLoading(true);
    api.get('/admin/teachers')
      .then((res) => {
        setTeachers(res.data.teachers || []);
        setAssignments(res.data.assignments || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchData(); }, []);

  if (session?.role !== 'admin') {
    return (
      <div className="page fade-in">
        <div className="empty" style={{ paddingTop: 80 }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
          <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>Directors Only</div>
          <div className="text-muted">You do not have permission to manage teachers.</div>
        </div>
      </div>
    );
  }

  const getSubjectNames = (adminId) => {
    const ta = assignments.filter((a) => a.adminId === adminId && a.assignmentType === 'subject');
    return ta.map((a) => a.subjectId?.name || a.subjectId).join(', ') || '-';
  };

  const handleDelete = async (t) => {
    if (!window.confirm(`Delete teacher "${t.fullName || t.full_name}"?`)) return;
    try {
      await api.delete(`/admin/teachers/${t._id}`);
      fetchData();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to delete teacher.');
    }
  };

  const roleBadge = (role) => {
    if (role === 'admin') return <span className="tag tag-blue">Director</span>;
    if (role === 'academics') return <span className="tag tag-blue">Academics</span>;
    if (role === 'registrar') return <span className="tag tag-amber">Registrar</span>;
    if (role === 'cafeteria_manager') return <span className="tag tag-amber">Cafeteria</span>;
    if (role === 'homeroom_teacher') return <span className="tag tag-green">Homeroom</span>;
    return <span className="tag tag-green">Subject</span>;
  };

  // Academics and the registrar get their own workspace, so their account has no
  // class or subjects here even though they are staff.
  const isClassStaff = (role) => role === 'homeroom_teacher' || role === 'subject_teacher' || role === 'admin';

  return (
    <div className="page fade-in">
<div className="page-head">
          <h2 className="page-title" style={{ marginBottom: 0 }}>Staff</h2>
          <Link to="/admin/teacher-add" className="btn btn-primary">+ Add Staff</Link>
        </div>

      {loading ? (
        <div className="spinner" />
      ) : teachers.length === 0 ? (
        <div className="glass panel empty">No staff found.</div>
      ) : (
        <div className="glass panel">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Username</th>
                  <th>Role</th>
                  <th>Workspace</th>
                  <th>Homeroom</th>
                  <th>Subjects</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {teachers.map((t) => (
                  <tr key={t._id}>
                    <td style={{ fontWeight: 600 }}>{t.fullName || t.full_name}</td>
                    <td className="text-muted">{t.username}</td>
                    <td>{roleBadge(t.role)}</td>
                    <td className="text-muted" style={{ fontSize: 12 }}>
                      {t.role === 'academics' ? 'Academics' : t.role === 'registrar' ? 'Registrar' : t.role === 'cafeteria_manager' ? 'Cafeteria' : 'School Admin'}
                    </td>
                    <td>{t.homeroomGrade && t.homeroomSection ? `${t.homeroomGrade}-${t.homeroomSection}` : '-'}</td>
                    <td style={{ fontSize: 13, maxWidth: 200 }}>{isClassStaff(t.role) ? getSubjectNames(t._id) : '-'}</td>
                    <td>
                      {t.isOnline ? (
                        <span className="tag tag-green">Online</span>
                      ) : (
                        <span className="tag tag-red">Offline</span>
                      )}
                    </td>
                    <td>
                      <div className="flex gap-2">
                        <button className="btn btn-outline btn-sm" onClick={() => navigate(`/admin/teacher-edit/${t._id}`)}>Edit</button>
                        <button className="btn btn-danger btn-sm" onClick={() => handleDelete(t)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
