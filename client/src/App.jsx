import { Navigate, Route, Routes, useLocation } from 'react-router-dom';

import AppShell from './components/app-shell.jsx';
import { PageLoading } from './components/shared.jsx';
import { useAuth } from './lib/session.jsx';
import AssistantPage from './pages/assistant.jsx';
import AttendeesPage from './pages/attendees.jsx';
import DeskPage from './pages/desk.jsx';
import EventDetailPage from './pages/event-detail.jsx';
import EventsPage from './pages/events.jsx';
import HomePage from './pages/home.jsx';
import NotificationsPage from './pages/notifications.jsx';
import ReportsPage from './pages/reports.jsx';
import SignInPage from './pages/sign-in.jsx';
import TeamPage from './pages/team.jsx';
import TicketDetailPage from './pages/ticket-detail.jsx';
import TicketsPage from './pages/tickets.jsx';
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
  if (!user) return <Navigate to={`/?next=${encodeURIComponent(location.pathname)}`} replace />;
  return children;
}

function RequireAdmin({ children }) {
  const { user } = useAuth();
  if (user && user.role !== 'admin') return <Navigate to="/app/tickets" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<SignInPage />} />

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
        <Route path="venues" element={<RequireAdmin><VenuesPage /></RequireAdmin>} />
        <Route path="attendees" element={<RequireAdmin><AttendeesPage /></RequireAdmin>} />
        <Route path="desk" element={<RequireAdmin><DeskPage /></RequireAdmin>} />
        <Route path="reports" element={<RequireAdmin><ReportsPage /></RequireAdmin>} />
        <Route path="team" element={<RequireAdmin><TeamPage /></RequireAdmin>} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="assistant" element={<AssistantPage />} />
        <Route path="tickets" element={<TicketsPage />} />
        <Route path="tickets/:id" element={<TicketDetailPage />} />
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
