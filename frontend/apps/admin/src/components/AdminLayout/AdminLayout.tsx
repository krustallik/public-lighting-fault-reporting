import { useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { adminPath } from '@admin/config/adminRoutes';
import { useAdminAuth } from '@admin/context/AdminAuthContext';
import { useAusemioForwarding } from '@admin/hooks/useAusemioForwarding';
import { useAdminTheme } from '@admin/hooks/useAdminTheme';
import styles from './AdminLayout.module.css';

const links = [
  { to: adminPath(), label: 'Prehľad', end: true },
  { to: adminPath('street-lights'), label: 'Svetelné body' },
  { to: adminPath('reports'), label: 'Hlásenia porúch', end: true },
  { to: adminPath('logs'), label: 'Záznamy', end: true },
  { to: adminPath('accounts'), label: 'Administrátori', end: true },
];

export function AdminLayout() {
  const { admin, logout } = useAdminAuth();
  const [theme, chooseTheme] = useAdminTheme();
  const { setting: forwarding } = useAusemioForwarding();
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname, search } = useLocation();

  const handleLogout = async () => {
    await logout();
    window.location.assign(adminPath('login'));
  };

  // Without its last slash the start page would not be marked in the navigation.
  if (`${pathname}/` === adminPath()) return <Navigate to={`${adminPath()}${search}`} replace />;

  return (
    <div className={styles.wrapper}>
      <header className={styles.topbar}>
        <h2 className={styles.brand}>Admin panel</h2>
        <button
          type="button"
          className={styles.menuToggle}
          aria-controls="admin-primary-navigation"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? 'Zavrieť' : 'Menu'}
        </button>
        <nav
          id="admin-primary-navigation"
          className={`${styles.nav} ${menuOpen ? styles.navOpen : ''}`}
          aria-label="Hlavná navigácia"
        >
          {links.map(({ to, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setMenuOpen(false)}
              className={({ isActive }) => (isActive ? styles.navLinkActive : styles.navLink)}
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <div className={styles.tools}>
          {admin && (
            <span className={styles.identity} title={admin.fullName || admin.username}>
              {admin.fullName || admin.username}
            </span>
          )}
          <button
            type="button"
            className={styles.themeToggle}
            aria-label={theme === 'dark' ? 'Prepnúť na svetlý režim' : 'Prepnúť na tmavý režim'}
            title={theme === 'dark' ? 'Svetlý režim' : 'Tmavý režim'}
            onClick={() => chooseTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? '☀' : '☾'}
          </button>
          <button type="button" className={styles.logout} onClick={handleLogout}>
            Odhlásiť sa
          </button>
        </div>
      </header>
      {forwarding?.enabled && (
        <p className={styles.liveBanner} role="status">
          <strong>Odosielanie do AUSEMIO je zapnuté.</strong> Hlásenia obyvateľov idú mestu.{' '}
          <NavLink to={adminPath()} end>
            Vypnúť na prehľade
          </NavLink>
        </p>
      )}
      <main className={styles.content}>
        <Outlet />
      </main>
    </div>
  );
}
