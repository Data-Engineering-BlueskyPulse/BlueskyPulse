export type Membership = {
  id: string;
  role: 'ADMIN' | 'USER' | 'CUSTOM';
  role_id: string;
  role_name: string;
  effective_permissions: string[];
};
export type User = { id: string; email: string; display_name: string };
export type Session = { user: User; workspace: Membership | null };
export type Credentials = { email: string; password: string };
export type Registration = Credentials & { display_name: string };
