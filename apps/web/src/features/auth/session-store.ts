import type { AuthResponse, LoginInput, RegisterInput, User } from '@reservex/shared';
import { ApiError, type ApiClient } from '@/lib/api-client';
import { retryDelay, shouldRetry } from '@/lib/retry';
import { loginRequest, logoutRequest, refreshRequest, registerRequest } from './api';
import { withAuthLock } from './auth-lock';

export interface SessionState {
  status: 'restoring' | 'authenticated' | 'anonymous' | 'unreachable';
  user: User | null;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Owns the access token. It lives only in this closure, never in browser storage. */
export function createSessionStore(client: ApiClient) {
  let token: string | null = null;
  let state: SessionState = { status: 'restoring', user: null };
  let restoring: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  function setState(next: SessionState) {
    state = next;
    listeners.forEach((listener) => {
      listener();
    });
  }

  function accept(auth: AuthResponse) {
    token = auth.accessToken;
    setState({ status: 'authenticated', user: auth.user });
  }

  function clear() {
    token = null;
    setState({ status: 'anonymous', user: null });
  }

  /** false: the session is over. Throws if the server could not answer. */
  function refresh(): Promise<boolean> {
    return withAuthLock(async () => {
      try {
        accept(await refreshRequest(client));
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          clear();
          return false;
        }
        throw error;
      }
    });
  }

  async function restoreWithRetry() {
    for (let attempt = 0; state.status === 'restoring'; attempt += 1) {
      try {
        await refresh();
      } catch (error) {
        if (!shouldRetry(attempt, error)) break;
        await wait(retryDelay(attempt));
      }
    }
    // A sign-in may have happened while we were waiting; do not overwrite it.
    if (state.status === 'restoring') setState({ status: 'unreachable', user: null });
  }

  /*
   * Not done at creation: in development React creates the store twice and keeps only one. The
   * kept one is the one that restores, so it is the one the client must ask for tokens.
   */
  function restore(): Promise<void> {
    client.setAuth({ getAccessToken: () => token, refresh });
    restoring ??= restoreWithRetry().finally(() => {
      restoring = null;
    });
    return restoring;
  }

  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    restore,
    retryRestore: () => {
      if (state.status !== 'unreachable') return;
      setState({ status: 'restoring', user: null });
      void restore();
    },
    signIn: (input: LoginInput) =>
      withAuthLock(async () => {
        accept(await loginRequest(client, input));
      }),
    register: (input: RegisterInput) =>
      withAuthLock(async () => {
        accept(await registerRequest(client, input));
      }),
    signOut: () =>
      withAuthLock(async () => {
        await logoutRequest(client);
        clear();
      }),
  };
}

export type SessionStore = ReturnType<typeof createSessionStore>;
