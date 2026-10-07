import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import ThemeToggle from '../ThemeToggle';
import Icon from '../Icon';
import LogoutButton from '../LogoutButton';
import './SuperAdminLayout.css';

const NAV = [
  { to: '/superadmin/dashboard', label: 'Overview', icon: 'dashboard' },
  { to: '/superadmin/payments', label: 'Payments & Plans', icon: 'wallet' },
  { to: '/superadmin/activity', label: 'Activity', icon: 'history' }
];

export default function SuperAdminLayout({ children }) {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="sa-shell">
      <aside className={`sa-sidebar ${open ? 'open' : ''}`}>
        <div className="sa-brand">
          <span className="sa-brand-mark"><Icon name="shield" size={18} /></span>
          <div className="sa-brand-text">
            <strong>EduOS</strong>
            <small>Platform owner</small>
          </div>
        </div>

        <nav className="sa-nav">
          <span className="sa-nav-label">Manage</span>
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => `sa-nav-link ${isActive ? 'active' : ''}`}
              onClick={close}
            >
              <Icon name={item.icon} size={17} />
              <span>{item.label}</span>
            </NavLink>
          ))}

          <span className="sa-nav-label" style={{ marginTop: 18 }}>Account</span>
          <NavLink
            to="/superadmin/change-password"
            className={({ isActive }) => `sa-nav-link ${isActive ? 'active' : ''}`}
              onClick={close}
          >
            <Icon name="lock" size={17} />
            <span>Password</span>
          </NavLink>
          <Link to="/welcome" className="sa-nav-link" onClick={close}>
            <Icon name="bookOpen" size={17} />
            <span>Public site</span>
          </Link>
        </nav>

        <div className="sa-user">
          <span className="sa-user-avatar"><Icon name="user" size={15} /></span>
          <div className="sa-user-meta">
            <strong>{session?.username || 'owner'}</strong>
            <small>Super admin</small>
          </div>
<LogoutButton className="sa-icon-btn" iconOnly size={16} />
        </div>
      </aside>

      {open && <div className="sa-scrim" onClick={close} />}

      <div className="sa-main">
        <header className="sa-topbar">
          <button className="sa-icon-btn sa-burger" onClick={() => setOpen(true)} aria-label="Open menu">
            <Icon name="menu" size={18} />
          </button>
          <div className="sa-topbar-spacer" />
          <ThemeToggle />
        </header>
        <main className="sa-content">{children}</main>
      </div>
    </div>
  );
}