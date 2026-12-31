import { Link } from 'react-router';
import { usePageTitle } from '@/lib/usePageTitle';

export function NotFoundPage() {
  usePageTitle('Page not found');
  return (
    <section className="space-y-2">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <Link to="/" className="inline-flex min-h-11 items-center underline">
        Browse events
      </Link>
    </section>
  );
}
