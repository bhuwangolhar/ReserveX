import { Outlet } from 'react-router';
import { useSession } from '@/features/auth/session';

/** UX only: the API checks the role and the ownership on every request. */
export function RequireOrganizer() {
  if (useSession().user?.role !== 'organizer') {
    return <p>This page is for organizer accounts.</p>;
  }
  return <Outlet />;
}
