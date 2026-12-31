import { useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';

const navLink =
  'inline-flex min-h-11 items-center rounded-md px-2 text-sm whitespace-nowrap sm:px-3 aria-[current=page]:font-semibold';

function AccountLink() {
  const { status, user } = useSession();
  if (status === 'restoring') return <Skeleton className="h-5 w-16" />;
  if (status === 'authenticated') {
    return (
      <>
        {user?.role === 'customer' && (
          <NavLink to="/bookings" className={navLink}>
            My bookings
          </NavLink>
        )}
        {user?.role === 'organizer' && (
          <NavLink to="/organizer" className={navLink}>
            Dashboard
          </NavLink>
        )}
        <NavLink to="/account" className={navLink}>
          Account
        </NavLink>
      </>
    );
  }
  return (
    <NavLink to="/login" className={navLink}>
      Sign in
    </NavLink>
  );
}

/**
 * A full page load puts focus at the top; an in-app navigation leaves it on a link that may be gone.
 * This moves it to the new content. A change of filters only is not a new page.
 */
function useFocusOnNewPage() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const previous = useRef(pathname);

  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    // Scrolling stays with ScrollRestoration.
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  return main;
}

export function AppLayout() {
  const main = useFocusOnNewPage();

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <a href="#main" className="sr-only focus:not-sr-only focus:block focus:p-2">
        Skip to content
      </a>
      <header className="border-b">
        <nav
          aria-label="Primary"
          className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between px-4 py-2"
        >
          <Link to="/" className="inline-flex min-h-11 items-center text-lg font-semibold">
            ReserveX
          </Link>
          <div className="flex items-center gap-1">
            <NavLink to="/" end className={navLink}>
              Events
            </NavLink>
            <AccountLink />
          </div>
        </nav>
      </header>
      <main
        ref={main}
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 outline-none"
      >
        <Outlet />
      </main>
      <footer className="border-t">
        <div className="mx-auto w-full max-w-5xl px-4">
          <NavLink to="/status" className={`${navLink} -ml-3 text-muted-foreground`}>
            System status
          </NavLink>
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  );
}
