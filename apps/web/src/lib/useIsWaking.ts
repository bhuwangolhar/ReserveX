import { useIsSlow } from './useIsSlow';

/** True while a request is being retried or is unusually slow: the free host is waking up. */
export function useIsWaking({ active, failureCount }: { active: boolean; failureCount: number }) {
  const slow = useIsSlow(active);
  return active && (failureCount > 0 || slow);
}
