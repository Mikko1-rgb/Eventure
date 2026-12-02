import { Navigate, Route, Routes, useLocation } from 'react-router-dom';

import AppShell from './components/app-shell.jsx';
import { PageLoading } from './components/shared.jsx';
import { isOrganizer, useAuth } from './lib/session.jsx';
import AssistantPage from './pages/assistant.jsx';
import AttendeesPage from './pages/attendees.jsx';
import DashboardPage from './pages/dashboard.jsx';
import DeskPage from './pages/desk.jsx';
import EventDetailPage from './pages/event-detail.jsx';
import EventsPage from './pages/events.jsx';
import HomePage from './pages/home.jsx';
import NotificationsPage from './pages/notifications.jsx';
import PublicEventPage from './pages/public-event.jsx';
import ReportsPage from './pages/reports.jsx';
import SignInPage from './pages/sign-in.jsx';
import TeamPage from './pages/team.jsx';
import TicketDetailPage from './pages/ticket-detail.jsx';
import VenuesPage from './pages/venues.jsx';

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
  if (!user) return <Navigate to={`/sign-in?next=${encodeURIComponent(location.pathname)}`} replace />;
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
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/sign-in" element={<SignInPage />} />
      <Route path="/invite/:slug" element={<PublicEventPage />} />

      <Route
        path="/app"
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="dashboard" element={<DashboardPage />} />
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
  );
}
