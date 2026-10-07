import { useState } from 'react';
import { NavLink, Outlet, Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import Icon from '../Icon';
import ThemeToggle from '../ThemeToggle';
import NotificationBell from '../NotificationBell';
import LogoutButton from '../LogoutButton';
import useMobileNavHidden from '../../hooks/useMobileNavHidden';
import '../admin/admin.css';
import '../portal.css';

// The cafeteria manager's workspace: the meal station and nothing else. No
// student records, no marks, no cards -- the meal endpoints are permission-gated
// to meals.* server-side and this layout is the only route tree that renders them.
const cafeteriaLinks = [
  { to: 'meal-station', label: 'Meal Station', icon: 'utensils' }
];

export default function CafeteriaLayout() {
  const { session } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const scrollHidden = useMobileNavHidden();

  if (!session || session.portal !== 'admin') return <Navigate to="/" replace />;
  if (session.role !== 'cafeteria_manager') {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="portal-root portal-cafeteria" style={{ display: 'flex', minHeight: '100vh' }}>
      <aside className={`admin-sidebar${collapsed ? ' collapsed' : ''}${scrollHidden ? ' scroll-hidden' : ''}`}>
        <button className="admin-collapse-toggle" onClick={() => setCollapsed(c => !c)} title={collapsed ? 'Expand' : 'Collapse'}>
          <Icon name={collapsed ? 'menu' : 'x'} size={18} />
        </button>
        <div className="admin-brand">
          <Icon name="zap" size={22} style={{ color: 'var(--portal-accent)' }} />
          {!collapsed && <span>Cafeteria</span>}
        </div>
        <nav className="admin-nav">
          {cafeteriaLinks.map((l) => (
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
          <NotificationBell isAdmin to="/cafeteria/notifications" className="btn btn-ghost btn-sm admin-bell" />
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