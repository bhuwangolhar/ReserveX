import { Navigate, Outlet, useLocation } from 'react-router';
import { ErrorState } from '@/components/ErrorState';
import { useSession } from '@/features/auth/session';

export function RequireAuth() {
  const { status, retryRestore } = useSession();
  const location = useLocation();

  if (status === 'restoring') return <p role="status">Restoring your session...</p>;
  if (status === 'unreachable') {
    return <ErrorState message="Cannot reach the server." onRetry={retryRestore} />;
  }
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <Outlet />;
}
