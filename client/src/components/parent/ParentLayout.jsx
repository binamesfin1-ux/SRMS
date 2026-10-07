import { NavLink, Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import Icon from '../Icon';
import ThemeToggle from '../ThemeToggle';
import NotificationBell from '../NotificationBell';
import LogoutButton from '../LogoutButton';
import useMobileNavHidden from '../../hooks/useMobileNavHidden';
import '../admin/admin.css';

const links = [
  { to: '/parent/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { to: '/parent/messages', label: 'Messages', icon: 'chat' },
  { to: '/parent/analytics', label: 'Subject Analytics', icon: 'trend' },
  { to: '/parent/reports', label: 'AI Reports', icon: 'bot' },
  { to: '/parent/absence', label: 'Leave & Absence', icon: 'checkCircle' },
  { to: '/parent/fees', label: 'Fees & Payments', icon: 'creditCard' },
  { to: '/parent/change-password', label: 'Change Password', icon: 'settings' }
];

export default function ParentLayout() {
  const { session } = useAuth();
  const scrollHidden = useMobileNavHidden();
  if (!session || session.portal !== 'parent') return <Navigate to="/" replace />;

  return (
<div className="admin-shell">
      <aside className={`admin-sidebar${scrollHidden ? ' scroll-hidden' : ''}`}>
        <div className="admin-brand">
          <Icon name="zap" size={22} style={{ color: 'var(--primary)' }} />
          <span>EduOS Family</span>
        </div>
        <nav className="admin-nav">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to}
              className={({ isActive }) => 'admin-nav-link' + (isActive ? ' active' : '')}
              title={l.label}>
              <Icon name={l.icon} size={19} />
              <span>{l.label}</span>
            </NavLink>
          ))}
        </nav>
<div className="admin-bell-row">
          <ThemeToggle className="admin-theme-toggle" />
          <NotificationBell isParent to="/parent/messages" className="btn btn-ghost btn-sm admin-bell" />
          <LogoutButton className="btn btn-ghost btn-sm admin-signout-mobile" iconOnly />
        </div>
        <LogoutButton className="btn btn-danger btn-sm admin-signout" />
      </aside>
      <main className="admin-main">
        <Outlet />
      </main>
    </div>
  );
}