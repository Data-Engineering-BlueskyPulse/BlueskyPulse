import { createContext, useContext } from 'react';

// Bumped by the header invite dialog so open settings pages reload invitations.
export const InvitationsVersionContext = createContext(0);
export const useInvitationsVersion = () =>
  useContext(InvitationsVersionContext);
