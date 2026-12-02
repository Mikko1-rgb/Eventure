import { Suspense, useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  CalendarDays,
  ChartColumn,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  MapPin,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

import { AssistantMascot } from '@/components/assistant-mascot.jsx';
import { PageLoading } from '@/components/shared.jsx';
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
import { useAnalyticsStream } from '@/lib/hooks';
import { isOrganizer, useAuth } from '@/lib/session';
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

export function Wordmark({ compact = false }) {
  return (
    <Link to="/app" className="group flex items-center gap-3">
      <span
        className="relative grid size-9 shrink-0 place-items-center rounded-[5px] bg-rose transition-transform duration-200 ease-out group-hover:scale-[1.04]"
        aria-hidden
      >
        <span className="absolute inset-x-1.5 top-[15px] border-t border-dashed border-rail/70" />
        <span className="absolute inset-y-1.5 left-1/2 border-l border-dashed border-rail/70" />
      </span>
      {!compact && (
        <span className="leading-none">
          <span className="font-display block text-[1.05rem] font-semibold tracking-tight text-sidebar-foreground transition-colors group-hover:text-white">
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
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [load]);

  useAnalyticsStream({ onNotification: load });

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
                <div className="hover-row rounded-md px-2.5 py-2">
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
  const isOrganizerAccount = isOrganizer(user);
  const nav = user?.role === 'admin' ? ADMIN_NAV : ADMIN_NAV.filter((item) => item.to !== '/app/team');

  async function handleSignOut() {
    await signOut();
    toast('Signed out');
    navigate('/', { replace: true });
  }

  const linkClasses = ({ isActive }) =>
    cn(
      'group relative flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-all duration-180 ease-out',
      'before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-r-full before:transition-all before:duration-200',
      isActive
        ? 'bg-sidebar-accent font-medium text-sidebar-foreground shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] before:bg-rose before:opacity-100 before:shadow-[0_0_10px_rgba(245,64,110,0.55)]'
        : 'text-sidebar-foreground/65 before:bg-sidebar-foreground/40 before:opacity-0 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground hover:before:opacity-60',
    );

  return (
    <div className="min-h-dvh lg:pl-[248px]">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col overflow-x-hidden overflow-y-auto bg-rail px-4 py-5 lg:flex">
        <div className="shrink-0">
          <Wordmark />
        </div>

        <nav className="mt-7 flex flex-col gap-0.5" aria-label="Main">
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={linkClasses}>
              <item.icon className="size-4 shrink-0 transition-transform duration-180 group-hover:scale-105" />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              <ChevronRight
                className="size-3.5 shrink-0 opacity-0 transition-all duration-180 group-hover:translate-x-0.5 group-hover:opacity-60"
                aria-hidden
              />
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto flex shrink-0 flex-col gap-2.5 pt-4">
          <NavLink
            to="/app/assistant"
            className={({ isActive }) =>
              cn(
                'group flex w-full min-w-0 items-center gap-2.5 rounded-lg border px-2.5 py-2 transition-all duration-200 ease-out',
                isActive
                  ? 'border-rose/40 bg-sidebar-accent text-sidebar-foreground shadow-[0_8px_24px_-16px_rgba(245,64,110,0.55)]'
                  : 'border-sidebar-border bg-sidebar-accent/45 text-sidebar-foreground/85 hover:-translate-y-0.5 hover:border-sidebar-foreground/25 hover:bg-sidebar-accent',
              )
            }
          >
            <AssistantMascot size={32} interactive />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-xs font-semibold text-sidebar-foreground">Ask Evie</span>
              <span className="block truncate text-[11px] text-sidebar-foreground/55">AI ops companion</span>
            </span>
            <ChevronRight
              className="size-3.5 shrink-0 text-sidebar-foreground/50 transition-transform duration-180 group-hover:translate-x-0.5 group-hover:text-sidebar-foreground"
              aria-hidden
            />
          </NavLink>

          <div className="flex w-full min-w-0 items-center gap-2 rounded-md border border-sidebar-border px-2.5 py-2 text-[11px] text-sidebar-foreground/60">
            <span className={cn('size-1.5 shrink-0 rounded-full', isOrganizerAccount ? 'pulse-dot' : 'bg-sidebar-foreground/30')} />
            <span className="min-w-0 truncate">{isOrganizerAccount ? 'Live data connected' : 'Signed in'}</span>
          </div>

          <div className="flex w-full min-w-0 items-center gap-2.5 border-t border-sidebar-border pt-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-accent text-xs font-semibold text-sidebar-foreground">
              {initials(user?.full_name)}
            </span>
            <span className="min-w-0 flex-1 leading-tight" title={`${user?.full_name ?? ''} (${user?.email ?? ''})`}>
              <span className="block truncate text-xs font-medium text-sidebar-foreground">{user?.full_name}</span>
              <span className="block truncate text-[11px] text-sidebar-foreground/55">{user?.email}</span>
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="size-8 shrink-0 text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground"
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
        <Badge variant="outline" className="hover-pill hidden sm:inline-flex">
          {user?.role === 'admin' ? 'Organizer' : 'Staff'}
        </Badge>
        <div className="ml-auto flex items-center gap-1.5">
          <Link
            to="/app/assistant"
            className="group hover-pill inline-flex items-center gap-1.5 rounded-full border border-border bg-card py-0.5 pr-2.5 pl-1 text-xs font-medium text-foreground shadow-2xs"
            title="Chat with Evie, your AI operations assistant"
          >
            <AssistantMascot size={24} interactive />
            <span className="hidden sm:inline">Evie</span>
            <ChevronRight className="size-3 text-muted-foreground transition-transform duration-180 group-hover:translate-x-0.5 group-hover:text-cobalt" />
          </Link>
          <NotificationBell />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="ml-0.5 grid size-8 cursor-pointer place-items-center rounded-full bg-rail text-xs font-semibold text-sidebar-foreground transition-transform duration-180 hover:scale-[1.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={handleSignOut}>
                <LogOut /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <nav
        className="flex gap-1.5 overflow-x-auto border-b bg-background/60 px-3 py-2 lg:hidden"
        aria-label="Main, compact"
      >
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'hover-pill flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs',
                isActive ? 'border-cobalt/35 bg-cobalt/10 font-medium text-cobalt' : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground',
              )
            }
          >
            <item.icon className="size-3.5" />
            {item.label}
          </NavLink>
        ))}
      </nav>

      <main className="mx-auto w-full max-w-[1400px] px-4 py-6 lg:px-8 lg:py-8">
        <Suspense fallback={<PageLoading rows={3} />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
