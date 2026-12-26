import { createContext, useContext } from 'react';
import type { SessionState, SessionStore } from './session-store';

export type Session = SessionState &
  Pick<SessionStore, 'signIn' | 'register' | 'signOut' | 'retryRestore'>;

/** UX only: the API enforces access on every request. */
export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}
