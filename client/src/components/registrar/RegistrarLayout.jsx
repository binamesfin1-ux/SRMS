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

// The admissions office. A separate workspace from Academics on purpose: the
// registrar admits students and corrects enrollment records, but never touches
// the curriculum or enters marks.
const registrarLinks = [
  { to: 'dashboard', label: 'Overview', icon: 'dashboard' },
  { to: 'admissions', label: 'Admissions Queue', icon: 'clipboardList' },
  { to: 'students', label: 'Students', icon: 'users' },
  { to: 'id-cards', label: 'ID Cards', icon: 'idCard' },
{ to: 'payment-settings', label: 'Payment Settings', icon: 'creditCard' },
  { to: 'chat', label: 'Messages', icon: 'chat' },
  { to: 'family-portal', label: 'Family Portal', icon: 'chat' },
  { to: 'learning-resources', label: 'Learning Resources', icon: 'layers' },
  { to: 'polls', label: 'Polls', icon: 'star' },
  { to: 'absence', label: 'Leave & Absence', icon: 'checkCircle' },
  { to: 'my-ratings', label: 'My Ratings', icon: 'star' },
  { to: 'bnexus', label: 'BnexusAI', icon: 'bot' }
];

export default function RegistrarLayout() {
const { session, setSession } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const scrollHidden = useMobileNavHidden();
  const vis = session?.workspace_visibility || {};
  const [workspaceVisible, setWorkspaceVisible] = useState(vis.registrar !== false);

  if (!session || session.portal !== 'admin') return <Navigate to="/" replace />;
  // The director may audit admissions but is read-only here.
  const isDirector = session.role === 'admin';
  if (session.role !== 'registrar' && !isDirector) {
    return <Navigate to="/" replace />;
  }

  const toggleWorkspace = async () => {
    const next = !workspaceVisible;
    setWorkspaceVisible(next);
    try {
      const res = await api.put('/admin/workspace-visibility', { registrar: next });
      if (res.data?.visibility) {
        setSession((s) => (s ? { ...s, workspace_visibility: res.data.visibility } : s));
      }
    } catch {
      setWorkspaceVisible(!next);
    }
  };

  return (
    <div className="portal-root portal-registrar" style={{ display: 'flex', minHeight: '100vh' }}>
      <aside className={`admin-sidebar${collapsed ? ' collapsed' : ''}${scrollHidden ? ' scroll-hidden' : ''}`}>
        <button className="admin-collapse-toggle" onClick={() => setCollapsed(c => !c)} title={collapsed ? 'Expand' : 'Collapse'}>
          <Icon name={collapsed ? 'menu' : 'x'} size={18} />
        </button>
        <div className="admin-brand">
          <Icon name="zap" size={22} style={{ color: 'var(--portal-accent)' }} />
          {!collapsed && <span>Registrar</span>}
        </div>
<nav className="admin-nav">
          {registrarLinks.filter((l) => !(isDirector && (l.to === 'id-cards' || l.to === 'chat'))).map((l) => (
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
          <NotificationBell isAdmin to="/registrar/notifications" className="btn btn-ghost btn-sm admin-bell" />
          <LogoutButton className="btn btn-ghost btn-sm admin-signout-mobile" iconOnly />
        </div>
        <LogoutButton className="btn btn-danger btn-sm admin-signout" />
      </aside>
      <main className={`admin-main${collapsed ? ' collapsed' : ''}`}>
{isDirector && (
          <div className="portal-readonly-banner">
            <strong>Read-only oversight.</strong> You can review the admissions queue and payment rules, but
            only the registrar can approve, reject or enroll.
            <label className="workspace-visibility-toggle">
              <input type="checkbox" checked={workspaceVisible} onChange={toggleWorkspace} />
              <span>{workspaceVisible ? 'Show' : 'Hide'} the Registrar Workspace in my sidebar</span>
            </label>
          </div>
        )}
        <WorkspaceScopeProvider value="registrar">
          <Outlet />
        </WorkspaceScopeProvider>
      </main>
    </div>
  );
}