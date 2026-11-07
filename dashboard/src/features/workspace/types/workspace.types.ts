import type { Membership } from '../../auth/types/auth.types';
export type Workspace = Membership & {
  name: string;
  description: string;
  pipeline: { id: string; status: 'pending' };
};
