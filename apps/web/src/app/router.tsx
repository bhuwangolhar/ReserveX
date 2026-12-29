import type { RouteObject } from 'react-router';
import { AccountPage } from '@/features/auth/pages/AccountPage';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { RegisterPage } from '@/features/auth/pages/RegisterPage';
import { MyBookingsPage } from '@/features/bookings/pages/MyBookingsPage';
import { TicketsPage } from '@/features/bookings/pages/TicketsPage';
import { BookingStatusPage } from '@/features/checkout/pages/BookingStatusPage';
import { CheckoutPage } from '@/features/checkout/pages/CheckoutPage';
import { EventDetailPage } from '@/features/catalog/pages/EventDetailPage';
import { EventListPage } from '@/features/catalog/pages/EventListPage';
import { SeatMapPage } from '@/features/seats/pages/SeatMapPage';
import { CheckInPage } from '@/features/organizer/pages/CheckInPage';
import { DashboardPage } from '@/features/organizer/pages/DashboardPage';
import { ManageEventPage } from '@/features/organizer/pages/ManageEventPage';
import { NewEventPage } from '@/features/organizer/pages/NewEventPage';
import { NewShowPage } from '@/features/organizer/pages/NewShowPage';
import { SalesPage } from '@/features/organizer/pages/SalesPage';
import { RequireOrganizer } from '@/features/organizer/RequireOrganizer';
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
      {
        element: <RequireAuth />,
        children: [
          { path: 'account', element: <AccountPage /> },
          { path: 'bookings', element: <MyBookingsPage /> },
          { path: 'bookings/:id/tickets', element: <TicketsPage /> },
          { path: 'bookings/:id', element: <BookingStatusPage /> },
          { path: 'checkout/:holdId', element: <CheckoutPage /> },
          {
            element: <RequireOrganizer />,
            children: [
              { path: 'organizer', element: <DashboardPage /> },
              { path: 'organizer/events/new', element: <NewEventPage /> },
              { path: 'organizer/events/:id', element: <ManageEventPage /> },
              { path: 'organizer/events/:id/shows/new', element: <NewShowPage /> },
              { path: 'organizer/shows/:id/sales', element: <SalesPage /> },
              { path: 'organizer/shows/:id/check-in', element: <CheckInPage /> },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
