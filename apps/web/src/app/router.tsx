import type { RouteObject } from 'react-router';
import { AccountPage } from '@/features/auth/pages/AccountPage';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { RegisterPage } from '@/features/auth/pages/RegisterPage';
import { EventDetailPage } from '@/features/catalog/pages/EventDetailPage';
import { EventListPage } from '@/features/catalog/pages/EventListPage';
import { SeatMapPage } from '@/features/seats/pages/SeatMapPage';
import { StatusPage } from '@/features/health/pages/StatusPage';
import { AppLayout } from './layouts/AppLayout';
import { RequireAuth } from './layouts/RequireAuth';
import { NotFoundPage } from './NotFoundPage';
import { RouteErrorPage } from './RouteErrorPage';

export const routes: RouteObject[] = [
  {
    element: <AppLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <EventListPage /> },
      { path: 'events/:id', element: <EventDetailPage /> },
      { path: 'shows/:id', element: <SeatMapPage /> },
      { path: 'login', element: <LoginPage /> },
      { path: 'register', element: <RegisterPage /> },
      { path: 'status', element: <StatusPage /> },
      { element: <RequireAuth />, children: [{ path: 'account', element: <AccountPage /> }] },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
