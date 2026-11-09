export type Role = 'ADMIN' | 'USER';
export type OverrideState = 'INHERIT' | 'ALLOW' | 'DENY';

export type WorkspaceMember = {
  membership_id: string;
  user_id: string;
  email: string;
  display_name: string;
  role: Role;
  is_self: boolean;
  has_overrides: boolean;
};

export type ActionState = {
  code: string;
  role_default: boolean;
  override: OverrideState;
  effective: boolean;
  overridable: boolean;
  requires: string | null;
  available: boolean;
};

export type MemberPermissions = {
  membership_id: string;
  email: string;
  role: Role;
  actions: ActionState[];
};

export type RoleAction = {
  code: string;
  admin: boolean;
  user: boolean;
  overridable: boolean;
  requires: string | null;
  available: boolean;
};

export type WorkspaceInvitation = {
  id: string;
  email: string;
  role: Role;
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
  role: Role;
  expires_at: string;
};
