import type { ReactNode } from 'react';
import { SettingsTabs } from './SettingsTabs';

export function SettingsPageLayout({
  description,
  permissions,
  children,
  bodyClassName = 'settings-scroll',
}: {
  description: ReactNode;
  permissions: string[];
  children: ReactNode;
  bodyClassName?: string;
}) {
  return (
    <div className="settings-page settings-viewport">
      <header className="page-heading">
        <h1>Workspace settings</h1>
        <p>{description}</p>
      </header>
      <SettingsTabs permissions={permissions} />
      <div className={`settings-body ${bodyClassName}`}>{children}</div>
    </div>
  );
}
