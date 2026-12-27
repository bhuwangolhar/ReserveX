import { PROJECT_SLUG } from '@reservex/shared';

/**
 * Runs auth calls one at a time across all tabs. Refresh tokens rotate and reuse
 * signs the user out, so two tabs must never send the same cookie at once.
 */
export function withAuthLock<T>(task: () => Promise<T>): Promise<T> {
  // Web Locks need a secure context (https or localhost); jsdom has none.
  if (!('locks' in navigator)) return task();
  return navigator.locks.request(`${PROJECT_SLUG}-auth`, task);
}
