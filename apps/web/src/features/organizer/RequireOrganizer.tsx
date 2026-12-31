import { Link, Outlet } from 'react-router';
import { useSession } from '@/features/auth/session';

/** UX only: the API checks the role and the ownership on every request. */
export function RequireOrganizer() {
  if (useSession().user?.role !== 'organizer') {
    return (
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold">Not available</h1>
        <p>This page is for organizer accounts.</p>
        <Link to="/" className="inline-flex min-h-11 items-center underline">
          Browse events
        </Link>
      </section>
    );
  }
  return <Outlet />;
}
