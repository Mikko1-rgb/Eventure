import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';

import AppShell from './components/app-shell.jsx';
import { PageLoading } from './components/shared.jsx';
import { isOrganizer, useAuth } from './lib/session.jsx';
import SignInPage from './pages/sign-in.jsx';

const AssistantPage = lazy(() => import('./pages/assistant.jsx'));
const AttendeesPage = lazy(() => import('./pages/attendees.jsx'));
const DeskPage = lazy(() => import('./pages/desk.jsx'));
const DiscoverPage = lazy(() => import('./pages/discover.jsx'));
const EventDetailPage = lazy(() => import('./pages/event-detail.jsx'));
const EventsPage = lazy(() => import('./pages/events.jsx'));
const HomePage = lazy(() => import('./pages/home.jsx'));
const NotificationsPage = lazy(() => import('./pages/notifications.jsx'));
const PublicEventPage = lazy(() => import('./pages/public-event.jsx'));
const ReportsPage = lazy(() => import('./pages/reports.jsx'));
const TeamPage = lazy(() => import('./pages/team.jsx'));
const TicketDetailPage = lazy(() => import('./pages/ticket-detail.jsx'));
const VenuesPage = lazy(() => import('./pages/venues.jsx'));

function Boot() {
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="w-full max-w-md">
        <span className="font-display text-lg font-semibold">Eventure</span>
        <div className="mt-4">
          <PageLoading rows={2} />
        </div>
      </div>
    </div>
  );
}

function RequireAuth({ children }) {
  const { user } = useAuth();
  const location = useLocation();

  if (user === undefined) return <Boot />;
  if (!user) return <Navigate to={`/?next=${encodeURIComponent(location.pathname)}`} replace />;
  return children;
}

function RequireOrganizer({ children }) {
  const { user } = useAuth();
  if (user && !isOrganizer(user)) return <Navigate to="/app" replace />;
  return children;
}

function RequireAdmin({ children }) {
  const { user } = useAuth();
  if (user && user.role !== 'admin') return <Navigate to="/app" replace />;
  return children;
}

export default function App() {
  return (
    <Suspense fallback={<Boot />}>
      <Routes>
        <Route path="/" element={<SignInPage />} />
        <Route path="/discover" element={<DiscoverPage />} />
        <Route path="/invite/:slug" element={<PublicEventPage />} />

        <Route
          path="/app"
          element={
            <RequireAuth>
              <AppShell />
            </RequireAuth>
          }
        >
          <Route index element={<HomePage />} />
          <Route path="events" element={<EventsPage />} />
          <Route path="events/:id" element={<EventDetailPage />} />
          <Route path="venues" element={<RequireOrganizer><VenuesPage /></RequireOrganizer>} />
          <Route path="attendees" element={<RequireOrganizer><AttendeesPage /></RequireOrganizer>} />
          <Route path="desk" element={<RequireOrganizer><DeskPage /></RequireOrganizer>} />
          <Route path="reports" element={<RequireOrganizer><ReportsPage /></RequireOrganizer>} />
          <Route path="team" element={<RequireAdmin><TeamPage /></RequireAdmin>} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="assistant" element={<AssistantPage />} />
          <Route path="tickets" element={<Navigate to="/app/events" replace />} />
          <Route path="tickets/:id" element={<RequireOrganizer><TicketDetailPage /></RequireOrganizer>} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
