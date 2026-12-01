import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  CalendarDays,
  ChartColumn,
  LayoutDashboard,
  LogOut,
  MapPin,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Ticket,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { api } from '@/lib/api';
import { relative } from '@/lib/format';
import { useAuth } from '@/lib/session';
import { cn } from '@/lib/utils';

const ADMIN_NAV = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/events', label: 'Events', icon: CalendarDays },
  { to: '/app/venues', label: 'Venues', icon: MapPin },
  { to: '/app/attendees', label: 'Attendees', icon: Users },
  { to: '/app/desk', label: 'Door desk', icon: ScanLine },
  { to: '/app/reports', label: 'Reports', icon: ChartColumn },
  { to: '/app/assistant', label: 'Assistant', icon: Sparkles },
  { to: '/app/team', label: 'Team', icon: ShieldCheck },
];

const USER_NAV = [
  { to: '/app/events', label: 'Discover', icon: CalendarDays },
  { to: '/app/tickets', label: 'My tickets', icon: Ticket },
  { to: '/app/assistant', label: 'Assistant', icon: Sparkles },
];

export function Wordmark({ compact = false }) {
  return (
    <Link to="/app" className="flex items-center gap-3">
      <span className="relative grid size-9 shrink-0 place-items-center rounded-[5px] bg-rose" aria-hidden>
        <span className="absolute inset-x-1.5 top-[15px] border-t border-dashed border-rail/70" />
        <span className="absolute inset-y-1.5 left-1/2 border-l border-dashed border-rail/70" />
      </span>
      {!compact && (
        <span className="leading-none">
          <span className="font-display block text-[1.05rem] font-semibold tracking-tight text-sidebar-foreground">
            Eventure
          </span>
          <span className="mt-1 block text-[0.65rem] tracking-[0.12em] text-sidebar-foreground/55">
            EVENT OPERATIONS
          </span>
        </span>
      )}
    </Link>
  );
}

const kindTone = { info: 'primary', success: 'press', warning: 'apricot', alert: 'rose' };

function NotificationBell() {
  const [state, setState] = useState({ items: [], unread: 0 });

  const load = useCallback(() => {
    api('/api/notifications')
      .then((data) => setState({ items: data.notifications.slice(0, 5), unread: data.unread }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 45000);
    return () => clearInterval(timer);
  }, [load]);

  async function markAllRead() {
    try {
      await api('/api/notifications/read-all', { method: 'POST' });
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <DropdownMenu onOpenChange={(open) => open && load()}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications, ${state.unread} unread`}>
          <Bell className="size-[18px]" />
          {state.unread > 0 && (
            <span className="absolute top-1 right-1 grid min-w-4 place-items-center rounded-full bg-rose px-1 text-[10px] leading-4 font-semibold text-white">
              {state.unread > 9 ? '9+' : state.unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[22rem] p-0" align="end">
        <div className="flex items-center justify-between px-3 py-2.5">
          <span className="text-sm font-medium">Notifications</span>
          {state.unread > 0 && (
            <button type="button" onClick={markAllRead} className="text-xs text-cobalt hover:underline">
              Mark all read
            </button>
          )}
        </div>
        <div className="hairline" />
        {state.items.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing new. It stays quiet until it matters.</p>
        ) : (
          <ul className="max-h-80 overflow-y-auto p-1">
            {state.items.map((item) => (
              <li key={item.id}>
                <div className="rounded-md px-2 py-2 hover:bg-accent">
                  <div className="flex items-start gap-2">
                    <Badge variant={kindTone[item.kind] ?? 'muted'} className="mt-0.5 size-2 shrink-0 rounded-full p-0" />
                    <div className="min-w-0">
                      <p className={cn('text-sm leading-snug', !item.read_at && 'font-medium')}>{item.title}</p>
                      {item.body && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{item.body}</p>}
                      <p className="mt-1 text-[11px] text-muted-foreground">{relative(item.created_at)}</p>
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="hairline" />
        <Link
          to="/app/notifications"
          className="block px-3 py-2.5 text-center text-xs text-cobalt hover:bg-accent"
        >
          See all notifications
        </Link>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function initials(name) {
  return String(name ?? '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

export default function AppShell() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'admin';
  const nav = isAdmin ? ADMIN_NAV : USER_NAV;

  async function handleSignOut() {
    await signOut();
    toast('Signed out');
    navigate('/', { replace: true });
  }

  const linkClasses = ({ isActive }) =>
    cn(
      'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors',
      isActive
        ? 'bg-sidebar-accent font-medium text-sidebar-foreground'
        : 'text-sidebar-foreground/65 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
    );

  return (
    <div className="min-h-dvh lg:pl-[248px]">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col bg-rail px-4 py-5 lg:flex">
        <Wordmark />

        <nav className="mt-8 grid gap-0.5" aria-label="Main">
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={linkClasses}>
              <item.icon className="size-4 shrink-0" />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto grid gap-3">
          <div className="flex items-center gap-2 rounded-md border border-sidebar-border px-2.5 py-2 text-[11px] text-sidebar-foreground/60">
            <span className={cn('size-1.5 rounded-full', isAdmin ? 'pulse-dot' : 'bg-sidebar-foreground/30')} />
            {isAdmin ? 'Live data connected' : 'Signed in'}
          </div>

          <div className="flex items-center gap-2.5 border-t border-sidebar-border pt-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-accent text-xs font-semibold text-sidebar-foreground">
              {initials(user?.full_name)}
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-xs font-medium text-sidebar-foreground">{user?.full_name}</span>
              <span className="block truncate text-[11px] text-sidebar-foreground/55">{user?.email}</span>
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="ml-auto size-8 text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground"
              onClick={handleSignOut}
              aria-label="Sign out"
            >
              <LogOut className="size-4" />
            </Button>
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur lg:px-8">
        <Link to="/app" className="font-display text-base font-semibold lg:hidden">
          Eventure
        </Link>
        <Badge variant="outline" className="hidden sm:inline-flex">
          {isAdmin ? 'Organizer' : 'Attendee'}
        </Badge>
        <div className="ml-auto flex items-center gap-1">
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
            <Link to="/app/tickets">
              <Ticket className="size-4" /> Tickets
            </Link>
          </Button>
          <NotificationBell />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="ml-1 grid size-8 place-items-center rounded-full bg-rail text-xs font-semibold text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                aria-label="Account menu"
              >
                {initials(user?.full_name)}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>
                <span className="block text-[13px] font-medium text-foreground">{user?.full_name}</span>
                <span className="block truncate text-xs font-normal">{user?.email}</span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link to="/app/notifications">
                  <Bell /> Notifications
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/app/tickets">
                  <Ticket /> My tickets
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={handleSignOut}>
                <LogOut /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <nav
        className="flex gap-1 overflow-x-auto border-b bg-background/60 px-3 py-2 lg:hidden"
        aria-label="Main, compact"
      >
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs',
                isActive ? 'border-cobalt/30 bg-cobalt/10 font-medium text-cobalt' : 'border-border text-muted-foreground',
              )
            }
          >
            <item.icon className="size-3.5" />
            {item.label}
          </NavLink>
        ))}
      </nav>

      <main className="mx-auto w-full max-w-[1400px] px-4 py-6 lg:px-8 lg:py-8">
        <Outlet />
      </main>
    </div>
  );
}
