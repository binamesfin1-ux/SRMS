import { useState } from 'react';
import { NavLink, Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { staffLanding } from '../RootRedirect';
import Icon from '../Icon';
import ThemeToggle from '../ThemeToggle';
import NotificationBell from '../NotificationBell';
import LogoutButton from '../LogoutButton';
import useMobileNavHidden from '../../hooks/useMobileNavHidden';
import './admin.css';

const directorLinks = [
  { to: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { to: 'my-ratings', label: 'My Ratings', icon: 'star' },
  { to: 'students', label: 'Students', icon: 'users' },
  { to: 'class-list', label: 'Class List', icon: 'clipboard' },
  { to: 'teachers', label: 'Teachers', icon: 'grad' },
  { to: 'behavior', label: 'Behavior', icon: 'shield' },
  { to: 'attendance', label: 'Attendance', icon: 'checkCircle' },
  { to: 'timetable', label: 'Timetable', icon: 'clock' },
  { to: 'assignments', label: 'Assignments', icon: 'clipboardList' },
  { to: 'events', label: 'Events', icon: 'calendar' },
  { to: 'chat-monitor', label: 'Chat Monitor', icon: 'search' },
  { to: 'exams', label: 'Exams', icon: 'fileText' },
  { to: 'practice-quizzes', label: 'Practice Quizzes', icon: 'fileText' },
  { to: 'subjects', label: 'Subjects', icon: 'book' },
  { to: 'learning-resources', label: 'Learning Resources', icon: 'layers' },
  { to: 'discussion-moderation', label: 'Discussion Moderation', icon: 'shield' },
  { to: 'rating-criteria', label: 'Rating Config', icon: 'star' },
  { to: 'analytics-report', label: 'Analytics Report', icon: 'trend' },
  { to: 'family-portal', label: 'Family Portal', icon: 'chat' },
  { to: 'polls', label: 'Polls', icon: 'star' },
  { to: 'absence', label: 'Leave & Absence', icon: 'checkCircle' },
{ to: 'settings', label: 'Settings', icon: 'settings' },
  { to: 'activity', label: 'Activity Log', icon: 'history' },
  { to: 'export', label: 'Export', icon: 'export' },
  { to: 'ads', label: 'Ads', icon: 'megaphone' },
  { to: 'premium', label: 'Premium', icon: 'crown' },
  { to: 'billing', label: 'Billing & Payment', icon: 'creditCard' },
  { to: 'fees', label: 'Student Fees', icon: 'creditCard' },
  { to: 'bnexus', label: 'BnexusAI', icon: 'bot' }
];

// The director also has oversight links into the two standalone staff
// workspaces. Those accounts get their own sidebars; this is only the director's
// way in to check on them.
const directorWorkspaceLinks = [
  { to: '/academics/dashboard', label: 'Academics Workspace', icon: 'book', external: true },
  { to: '/registrar/dashboard', label: 'Registrar Workspace', icon: 'clipboardList', external: true }
];

const homeroomLinks = [
  { to: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { to: 'my-ratings', label: 'My Ratings', icon: 'star' },
  { to: 'chat', label: 'Messages', icon: 'chat' },
  { to: 'class-list', label: 'Class List', icon: 'clipboard' },
  { to: 'marks-entry', label: 'Marks Entry', icon: 'clipboard' },
  { to: 'attendance', label: 'Attendance', icon: 'checkCircle' },
  { to: 'family-portal', label: 'Family Portal', icon: 'chat' },
  { to: 'absence', label: 'Leave & Absence', icon: 'checkCircle' },
  { to: 'learning-resources', label: 'Learning Resources', icon: 'layers' },
  { to: 'exams', label: 'My Exams', icon: 'fileText' },
  { to: 'practice-quizzes', label: 'Practice Quizzes', icon: 'fileText' },
  { to: 'bnexus', label: 'BnexusAI', icon: 'bot' }
];

const subjectLinks = [
  { to: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { to: 'my-ratings', label: 'My Ratings', icon: 'star' },
  { to: 'chat', label: 'Messages', icon: 'chat' },
  { to: 'marks-entry', label: 'Marks Entry', icon: 'clipboard' },
  { to: 'exams', label: 'My Exams', icon: 'fileText' },
  { to: 'practice-quizzes', label: 'Practice Quizzes', icon: 'fileText' },
  { to: 'exam-questions', label: 'My Questions', icon: 'bookOpen' },
  { to: 'learning-resources', label: 'Learning Resources', icon: 'layers' },
  { to: 'family-portal', label: 'Family Portal', icon: 'chat' },
  { to: 'bnexus', label: 'BnexusAI', icon: 'bot' }
];

export default function AdminLayout() {
const { session } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const scrollHidden = useMobileNavHidden();
  if (!session || session.portal !== 'admin') return <Navigate to="/" replace />;
  const role = session.role;
  // Academics, the registrar and the cafeteria manager have their own workspaces,
  // so they never land in the director's sidebar at all.
  if (role === 'academics' || role === 'registrar' || role === 'cafeteria_manager') {
    return <Navigate to={staffLanding(session)} replace />;
  }
  const links = role === 'homeroom_teacher' ? homeroomLinks : role === 'subject_teacher' ? subjectLinks : directorLinks;
  const isDirector = role === 'admin' || role === 'director';
  // The director chooses which workspaces show in this sidebar. Hidden means
  // "still reachable by URL, just not linked", so it is reversible on the
  // workspace's own banner.
  const vis = session.workspace_visibility || {};
  const workspaceLinks = isDirector
    ? directorWorkspaceLinks.filter((l) =>
        l.to.startsWith('/academics') ? vis.academics !== false : vis.registrar !== false)
    : [];

return (
    <div className="admin-shell">
      <aside
        className={`admin-sidebar${collapsed ? ' collapsed' : ''}${scrollHidden ? ' scroll-hidden' : ''}`}
      >
        <button className="admin-collapse-toggle" onClick={() => setCollapsed(c => !c)} title={collapsed ? 'Expand' : 'Collapse'}>
          <Icon name={collapsed ? 'menu' : 'x'} size={18} />
        </button>
        <div className="admin-brand">
          <Icon name="zap" size={22} style={{ color: 'var(--primary)' }} />
          {!collapsed && <span>EduOS</span>}
        </div>
        <nav className="admin-nav">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to}
              className={({ isActive }) => 'admin-nav-link' + (isActive ? ' active' : '')}
              title={l.label}>
              <Icon name={l.icon} size={19} />
              {!collapsed && <span>{l.label}</span>}
            </NavLink>
          ))}
          {workspaceLinks.map((l) => (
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
          <NotificationBell isAdmin to="/admin/notifications" className="btn btn-ghost btn-sm admin-bell" />
          <LogoutButton className="btn btn-ghost btn-sm admin-signout-mobile" iconOnly />
        </div>
        <LogoutButton className="btn btn-danger btn-sm admin-signout" />
      </aside>
      <main className={`admin-main${collapsed ? ' collapsed' : ''}`}>
        <Outlet />
      </main>
    </div>
  );
}
