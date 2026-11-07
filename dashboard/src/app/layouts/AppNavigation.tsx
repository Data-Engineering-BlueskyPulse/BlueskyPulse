import { useState } from 'react';
import { Link, NavLink } from 'react-router';
import { canAccessPage, navigationPages } from './navigation';

export function AppNavigation({ permissions }: { permissions: string[] }) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  return (
    <aside className="sidebar">
      <Link className="brand" to="/" onClick={() => setIsMenuOpen(false)}>
        <span className="brand-symbol" aria-hidden="true">
          ⌁
        </span>
        BlueskyPulse
      </Link>
      <button
        type="button"
        className="menu-toggle"
        aria-expanded={isMenuOpen}
        aria-controls="main-nav"
        onClick={() => setIsMenuOpen((value) => !value)}
      >
        {isMenuOpen ? 'Close menu' : 'Open menu'}
      </button>
      <nav
        id="main-nav"
        className={isMenuOpen ? 'navigation is-open' : 'navigation'}
        aria-label="Main navigation"
      >
        {navigationPages
          .filter((item) => canAccessPage(item.path, permissions))
          .map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end
              onClick={() => setIsMenuOpen(false)}
            >
              <span className="nav-mark" aria-hidden="true">
                {item.mark}
              </span>
              <span>{item.label}</span>
            </NavLink>
          ))}
        <NavLink to="/preferences" onClick={() => setIsMenuOpen(false)}>
          Viewing preferences
        </NavLink>
        {permissions.includes('workspace.read') && (
          <NavLink
            to="/workspace/settings"
            onClick={() => setIsMenuOpen(false)}
          >
            Workspace settings
          </NavLink>
        )}
      </nav>
      <div className="sidebar-note">
        <span className="sidebar-dot" />
        Internal development build
      </div>
    </aside>
  );
}
