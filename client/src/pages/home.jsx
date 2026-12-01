import DashboardPage from './dashboard.jsx';
import { useAuth } from '@/lib/session';

export default function HomePage() {
  const { user } = useAuth();
  if (!user) return null;
  return <DashboardPage />;
}
