import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { SessionContext } from './session';
import { createSessionStore } from './session-store';

export function SessionProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => createSessionStore(api));
  const state = useSyncExternalStore(store.subscribe, store.getState);

  useEffect(() => {
    void store.restore();
  }, [store]);

  const session = useMemo(
    () => ({
      ...state,
      signIn: store.signIn,
      register: store.register,
      signOut: store.signOut,
      retryRestore: store.retryRestore,
    }),
    [state, store],
  );

  return <SessionContext value={session}>{children}</SessionContext>;
}
