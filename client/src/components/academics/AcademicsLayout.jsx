import { useState } from 'react';
import { NavLink, Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { WorkspaceScopeProvider } from '../../context/WorkspaceScope';
import api from '../../api';
import Icon from '../Icon';
import ThemeToggle from '../ThemeToggle';
import NotificationBell from '../NotificationBell';
import LogoutButton from '../LogoutButton';
import useMobileNavHidden from '../../hooks/useMobileNavHidden';
import '../admin/admin.css';
import '../portal.css';

// The academic coordinator's workspace. Deliberately its own layout and its own
// navigation: an academic account never renders the director's sidebar, and the
// /admin routes reject it server-side too.
const academicsLinks = [
  { to: 'dashboard', label: 'Overview', icon: 'dashboard' },
  { to: 'structure', label: 'Academic Structure', icon: 'book' },
  { to: 'subjects', label: 'Subjects', icon: 'layers' },
  { to: 'coverage', label: 'Curriculum Coverage', icon: 'checkCircle' },
  { to: 'exam-schedule', label: 'Exam Schedule', icon: 'calendar' },
  { to: 'students', label: 'Students', icon: 'users' },
  { to: 'class-list', label: 'Class List', icon: 'clipboard' },
  { to: 'marks-entry', label: 'Marks Entry', icon: 'clipboardList' },
{ to: 'exams', label: 'Exams', icon: 'fileText' },
  { to: 'practice-quizzes', label: 'Practice Quizzes', icon: 'fileText' },
  { to: 'analytics', label: 'Analytics', icon: 'trend' },
  { to: 'absence', label: 'Leave & Absence', icon: 'checkCircle' },
  { to: 'learning-resources', label: 'Learning Resources', icon: 'layers' },
  { to: 'chat', label: 'Messages', icon: 'chat' },
  { to: 'family-portal', label: 'Family Portal', icon: 'chat' },
  { to: 'bnexus', label: 'BnexusAI', icon: 'bot' }
];

export default function AcademicsLayout() {
const { session, setSession } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const scrollHidden = useMobileNavHidden();
  const vis = session?.workspace_visibility || {};
  const [workspaceVisible, setWorkspaceVisible] = useState(vis.academics !== false);

  if (!session || session.portal !== 'admin') return <Navigate to="/" replace />;
  // The director keeps oversight access to the academic workspace but is
  // read-only here; everyone else (teachers, registrar) is bounced to their own
  // landing page.
  const isDirector = session.role === 'admin';
  if (session.role !== 'academics' && !isDirector) {
    return <Navigate to="/" replace />;
  }

  const toggleWorkspace = async () => {
    const next = !workspaceVisible;
    setWorkspaceVisible(next);
    try {
      const res = await api.put('/admin/workspace-visibility', { academics: next });
      if (res.data?.visibility) {
        setSession((s) => (s ? { ...s, workspace_visibility: res.data.visibility } : s));
      }
    } catch {
      setWorkspaceVisible(!next);
    }
  };

  return (
    <div className="portal-root portal-academics" style={{ display: 'flex', minHeight: '100vh' }}>
      <aside className={`admin-sidebar${collapsed ? ' collapsed' : ''}${scrollHidden ? ' scroll-hidden' : ''}`}>
        <button className="admin-collapse-toggle" onClick={() => setCollapsed(c => !c)} title={collapsed ? 'Expand' : 'Collapse'}>
          <Icon name={collapsed ? 'menu' : 'x'} size={18} />
        </button>
        <div className="admin-brand">
          <Icon name="zap" size={22} style={{ color: 'var(--portal-accent)' }} />
          {!collapsed && <span>Academics</span>}
        </div>
<nav className="admin-nav">
          {academicsLinks.filter((l) => !(isDirector && l.to === 'chat')).map((l) => (
            <NavLink key={l.to} to={l.to}
              className={({ isActive }) => 'admin-nav-link' + (isActive ? ' active' : '')}
              title={l.label}>
              <Icon name={l.icon} size={19} />
              {!collapsed && <span>{l.label}</span>}
            </NavLink>
          ))}
        </nav>
<div className="admin-bell-row">
          <ThemeToggle className="admin-theme-toggle" />
          <NotificationBell isAdmin to="/academics/notifications" className="btn btn-ghost btn-sm admin-bell" />
          <LogoutButton className="btn btn-ghost btn-sm admin-signout-mobile" iconOnly />
        </div>
        <LogoutButton className="btn btn-danger btn-sm admin-signout" />
      </aside>
      <main className={`admin-main${collapsed ? ' collapsed' : ''}`}>
{isDirector && (
          <div className="portal-readonly-banner">
            <strong>Read-only oversight.</strong> You can review everything in the Academics workspace, but
            only the academic coordinator can change the curriculum, grade scales or pass rules.
            <label className="workspace-visibility-toggle">
              <input type="checkbox" checked={workspaceVisible} onChange={toggleWorkspace} />
              <span>{workspaceVisible ? 'Show' : 'Hide'} the Academics Workspace in my sidebar</span>
            </label>
          </div>
        )}
        <WorkspaceScopeProvider value="academics">
          <Outlet />
        </WorkspaceScopeProvider>
      </main>
    </div>
  );
}