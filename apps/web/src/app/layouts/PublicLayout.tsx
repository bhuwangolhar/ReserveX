import { NavLink, Outlet } from 'react-router';

export function PublicLayout() {
  return (
    <div className="min-h-svh bg-background text-foreground">
      <a href="#main" className="sr-only focus:not-sr-only focus:block focus:p-2">
        Skip to content
      </a>
      <header className="border-b">
        <nav aria-label="Primary" className="mx-auto flex max-w-3xl items-center gap-4 p-4">
          <span className="font-semibold">ReserveX</span>
          <NavLink to="/" end>
            Status
          </NavLink>
          <NavLink to="/login">Sign in</NavLink>
        </nav>
      </header>
      <main id="main" className="mx-auto max-w-3xl p-4">
        <Outlet />
      </main>
    </div>
  );
}
