import { NavLink } from 'react-router';

export function SettingsTabs({ permissions }: { permissions: string[] }) {
  return (
    <nav
      className="settings-tabs flex gap-[4px]"
      aria-label="Workspace settings"
    >
      <NavLink to="/workspace/settings" end>
        General
      </NavLink>
      {permissions.includes('permissions.read') && (
        <NavLink to="/workspace/roles" end>
          Roles &amp; permissions
        </NavLink>
      )}
    </nav>
  );
}
