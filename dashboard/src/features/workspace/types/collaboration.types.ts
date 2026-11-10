export type RoleKind = 'ADMIN' | 'USER' | 'CUSTOM';

export type WorkspaceMember = {
  membership_id: string;
  user_id: string;
  email: string;
  display_name: string;
  role: RoleKind;
  role_id: string;
  role_name: string;
  is_self: boolean;
};

export type RoleSummary = {
  id: string;
  kind: RoleKind;
  name: string;
  description: string;
  member_count: number;
  enabled_count: number;
};

export type ActionInfo = {
  code: string;
  assignable: boolean;
  requires: string | null;
  available: boolean;
};

export type RoleCatalogue = { roles: RoleSummary[]; actions: ActionInfo[] };

export type AssignedUser = {
  membership_id: string;
  user_id: string;
  email: string;
  display_name: string;
};

export type RoleDetail = {
  id: string;
  kind: RoleKind;
  name: string;
  description: string;
  permissions: string[];
  // Set only for the User role: what Reset to Default restores.
  default_permissions: string[] | null;
  assigned_users: AssignedUser[];
  can_edit_details: boolean;
  can_edit_permissions: boolean;
  can_delete: boolean;
};

// Full replacement; an omitted field means "leave unchanged".
export type RoleWrite = {
  name?: string;
  description?: string;
  permissions?: string[];
  member_ids?: string[];
};

export type WorkspaceInvitation = {
  id: string;
  email: string;
  role: RoleKind;
  role_id: string;
  role_name: string;
  invited_by_name: string;
  created_at: string;
  expires_at: string;
};

export type CreatedInvitation = {
  invitation: WorkspaceInvitation;
  code: string;
};

export type ReceivedInvitation = {
  id: string;
  workspace_name: string;
  invited_by_name: string;
  role: RoleKind;
  role_name: string;
  expires_at: string;
};
