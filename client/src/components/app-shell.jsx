import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  CalendarDays,
  ChartColumn,
  Compass,
  LayoutDashboard,
  LogOut,
  MapPin,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

import { EvieDrawer } from '@/components/evie-drawer.jsx';
import { EvieMascot } from '@/components/evie-mascot.jsx';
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

const PRIMARY_NAV = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/events', label: 'Events', icon: CalendarDays },
  { to: '/app/venues', label: 'Venues', icon: MapPin },
  { to: '/app/attendees', label: 'Attendees', icon: Users },
  { to: '/app/desk', label: 'Door', icon: ScanLine },
  { to: '/app/reports', label: 'Reports', icon: ChartColumn },
  { to: '/app/team', label: 'Team', icon: ShieldCheck, adminOnly: true },
];

export function Wordmark({ to = '/app', compact = false }) {
  return (
    <Link to={to} className="group flex items-center gap-2.5">
      <span
        className="relative grid size-8 shrink-0 place-items-center rounded-[6px] bg-rose transition-transform duration-200 group-hover:scale-[1.04]"
        aria-hidden
      >
        <span className="absolute inset-x-1.5 top-[14px] border-t border-dashed border-rail/65" />
        <span className="absolute inset-y-1.5 left-1/2 border-l border-dashed border-rail/65" />
      </span>
      {!compact && (
        <span className="leading-none">
          <span className="font-display block text-[0.98rem] font-semibold tracking-tight text-foreground">
            Eventure
          </span>
          <span className="num mt-0.5 block text-[0.58rem] tracking-[0.16em] text-muted-foreground uppercase">
            Event Ops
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
        <Button
          variant="ghost"
          size="icon"
          className="relative size-8 rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={`Notifications, ${state.unread} unread`}
        >
          <Bell className="size-[17px]" />
          {state.unread > 0 && (
            <span className="num absolute top-0.5 right-0.5 grid min-w-4 place-items-center rounded-full bg-rose px-1 text-[10px] leading-4 font-semibold text-white">
              {state.unread > 9 ? '9+' : state.unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[22rem] p-0" align="end">
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <span className="text-sm font-medium">Notifications</span>
          {state.unread > 0 && (
            <button type="button" onClick={markAllRead} className="text-xs text-cobalt hover:underline">
              Mark all read
            </button>
          )}
        </div>
        <div className="hairline" />
        {state.items.length === 0 ? (
          <p className="px-3.5 py-6 text-center text-sm text-muted-foreground">
            All quiet backstage. New cues arrive here.
          </p>
        ) : (
          <ul className="max-h-80 overflow-y-auto p-1">
            {state.items.map((item) => (
              <li key={item.id}>
                <div className="cue-row rounded-md px-3 py-2">
                  <div className="flex items-start gap-2.5">
                    <Badge variant={kindTone[item.kind] ?? 'muted'} className="mt-1 size-2 shrink-0 rounded-full p-0" />
                    <div className="min-w-0">
                      <p className={cn('text-sm leading-snug', !item.read_at && 'font-medium')}>{item.title}</p>
                      {item.body && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{item.body}</p>}
                      <p className="num mt-1 text-[11px] text-muted-foreground">{relative(item.created_at)}</p>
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
          className="block px-3.5 py-2.5 text-center text-xs text-cobalt transition-colors hover:bg-accent"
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
  const [evieOpen, setEvieOpen] = useState(false);

  const nav = PRIMARY_NAV.filter((item) => !item.adminOnly || user?.role === 'admin');
  const mobileDockNav = nav.slice(0, 5);

  async function handleSignOut() {
    await signOut();
    toast('Signed out');
    navigate('/', { replace: true });
  }

  return (
    <div className="min-h-dvh pb-20 lg:pb-12">
      {/* Top Studio Command Bar */}
      <header className="glass-dock sticky top-0 z-30 border-b">
        <div className="mx-auto flex h-15 w-full max-w-[1360px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
          <div className="flex shrink-0 items-center gap-3">
            <Wordmark />
            <span className="hidden h-4 w-px bg-border xl:inline-block" aria-hidden />
            <span className="hidden items-center gap-1.5 text-[11px] text-muted-foreground xl:inline-flex">
              <span className="pulse-dot-teal" aria-hidden />
              Live desk
            </span>
          </div>

          {/* Primary Navigation Pills */}
          <nav
            className="hidden items-center gap-1 rounded-full border border-border bg-card/75 p-1 lg:flex"
            aria-label="Main"
          >
            {nav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'group flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] transition-all duration-200 ease-out',
                    isActive
                      ? 'bg-cobalt/10 font-medium text-cobalt shadow-[inset_0_0_0_1px_rgba(43,63,224,0.28)]'
                      : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
                  )
                }
              >
                <item.icon className="size-3.5 shrink-0 transition-transform duration-200 group-hover:scale-105" />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>

          {/* Right Command Controls */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setEvieOpen((current) => !current)}
              className="hover-pill group flex items-center gap-2 rounded-full border border-border bg-card/85 py-1 pr-2.5 pl-1.5 text-xs text-foreground/90 transition-all hover:bg-accent"
              aria-label="Toggle Evie AI Co-Director (Ctrl+K)"
            >
              <EvieMascot size={22} mood={evieOpen ? 'happy' : 'idle'} interactive={false} />
              <span className="hidden font-medium sm:inline">Ask Evie</span>
              <kbd className="num rounded border border-border bg-secondary/90 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                ⌘K
              </kbd>
            </button>

            <NotificationBell />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="ml-0.5 grid size-8 place-items-center rounded-full bg-rail text-xs font-semibold text-sidebar-foreground transition-all duration-200 hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  aria-label="Account menu"
                >
                  {initials(user?.full_name)}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-medium text-foreground">{user?.full_name}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {user?.role === 'admin' ? 'Organizer' : 'Staff'}
                    </Badge>
                  </div>
                  <span className="mt-0.5 block truncate text-xs font-normal text-muted-foreground">{user?.email}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link to="/">
                    <Compass /> Public Showcase
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/app/assistant">
                    <Sparkles /> Evie Full Studio
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/app/notifications">
                    <Bell /> Notifications
                  </Link>
                </DropdownMenuItem>
                {user?.role === 'admin' && (
                  <DropdownMenuItem asChild className="lg:hidden">
                    <Link to="/app/team">
                      <ShieldCheck /> Team
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={handleSignOut}>
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* Editorial Workspace Canvas */}
      <main className="mx-auto w-full max-w-[1360px] px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
        <Outlet />
      </main>

      {/* Compact Mobile Bottom Dock */}
      <nav
        className="glass-dock fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t px-2 py-2 lg:hidden"
        aria-label="Mobile navigation"
      >
        {mobileDockNav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center gap-1 rounded-lg px-3 py-1 text-[11px] transition-colors',
                isActive ? 'font-medium text-cobalt' : 'text-muted-foreground hover:text-foreground',
              )
            }
          >
            <item.icon className="size-4" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Ambient Page-Aware AI Co-Director */}
      <EvieDrawer open={evieOpen} onOpenChange={setEvieOpen} />
    </div>
  );
}
