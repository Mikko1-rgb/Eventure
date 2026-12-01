import { Navigate } from 'react-router-dom';

import DashboardPage from './dashboard.jsx';
import { useAuth } from '@/lib/session';

export default function HomePage() {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === 'admin' ? <DashboardPage /> : <Navigate to="/app/tickets" replace />;
}
