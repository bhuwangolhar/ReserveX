import { Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { useSession } from '@/features/auth/session';

export function ProtectedLayout() {
  const { isAuthenticated } = useSession();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return (
    <div className="grid min-h-svh grid-cols-[14rem_1fr] bg-background text-foreground">
      <aside className="border-r p-4">
        <p className="mb-4 font-semibold">ReserveX</p>
        <nav aria-label="Workspace">
          <NavLink to="/app" end>
            Dashboard
          </NavLink>
        </nav>
      </aside>
      <main className="p-6">
        <Outlet />
      </main>
    </div>
  );
}
