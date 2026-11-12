import type { RoleSummary } from '../types/collaboration.types';

export const NEW_ROLE = 'new';

export function RoleList({
  roles,
  selectedId,
  onSelect,
}: {
  roles: RoleSummary[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const defaults = roles.filter((role) => role.kind !== 'CUSTOM');
  const custom = roles.filter((role) => role.kind === 'CUSTOM');
  return (
    <nav
      className="role-list flex flex-col gap-[20px]"
      aria-label="Roles"
      tabIndex={0}
    >
      <section aria-labelledby="default-roles-title">
        <h2 id="default-roles-title" className="role-list-title">
          Default roles
        </h2>
        <ul className="role-items">
          {defaults.map((role) => (
            <RoleItem
              key={role.id}
              role={role}
              isSelected={selectedId === role.id}
              onSelect={onSelect}
            />
          ))}
        </ul>
      </section>
      <section aria-labelledby="custom-roles-title">
        <h2 id="custom-roles-title" className="role-list-title">
          Custom roles
        </h2>
        {custom.length > 0 && (
          <ul className="role-items">
            {custom.map((role) => (
              <RoleItem
                key={role.id}
                role={role}
                isSelected={selectedId === role.id}
                onSelect={onSelect}
              />
            ))}
          </ul>
        )}
        <button
          type="button"
          className="role-new"
          aria-current={selectedId === NEW_ROLE ? 'true' : undefined}
          onClick={() => onSelect(NEW_ROLE)}
        >
          <span aria-hidden="true">+</span> New role
        </button>
        <p className="note">
          Create your own roles to give people exactly the access they need.
          Administration stays with the Admin role.
        </p>
      </section>
    </nav>
  );
}

function RoleItem({
  role,
  isSelected,
  onSelect,
}: {
  role: RoleSummary;
  isSelected: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="role-item"
        aria-current={isSelected ? 'true' : undefined}
        onClick={() => onSelect(role.id)}
      >
        <span className="role-item-name">{role.name}</span>
        <span className="role-item-count">
          {role.member_count} {role.member_count === 1 ? 'person' : 'people'}
        </span>
      </button>
    </li>
  );
}
