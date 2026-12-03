import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Armchair,
  ArrowRight,
  Box,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Link2,
  MapPin,
  Plus,
  RefreshCw,
  ScanLine,
  Sparkles,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

import EventFormDialog from '@/components/event-form.jsx';
import { OverviewGraph } from '@/components/overview-graph.jsx';
import { Empty } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { money, range, statusLabel, statusTone, stubDate } from '@/lib/format';
import { useAnalyticsStream, useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/session';
import { cn } from '@/lib/utils';

function greetingPrefix() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function countdownLabel(targetIso) {
  const diffMs = new Date(targetIso).getTime() - Date.now();
  if (diffMs <= 0) return 'in progress';
  const totalHours = Math.floor(diffMs / 3600000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `in ${days}d ${hours}h`;
  const mins = Math.max(1, Math.floor((diffMs % 3600000) / 60000));
  return hours > 0 ? `in ${hours}h ${mins}m` : `in ${mins}m`;
}

function openEvie(prompt = '') {
  window.dispatchEvent(new CustomEvent('evie:open', { detail: { prompt } }));
}

function RingGauge({ value = 0, label, detail, color = 'var(--cobalt)' }) {
  const pct = Math.min(100, Math.max(0, Math.round(value)));
  const r = 24;
  const c = 2 * Math.PI * r;
  const offset = c - (pct / 100) * c;

  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-paper-sunk/40 px-3 py-2.5">
      <div className="relative grid size-14 shrink-0 place-items-center">
        <svg viewBox="0 0 60 60" className="size-14 -rotate-90" aria-hidden>
          <circle cx="30" cy="30" r={r} fill="none" stroke="rgba(23, 22, 27, 0.10)" strokeWidth="4.5" />
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            style={{ transition: 'stroke-dashoffset 420ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        </svg>
        <span className="num absolute text-xs font-semibold text-foreground">{pct}%</span>
      </div>
      <div className="min-w-0">
        <div className="text-[11px] text-muted-foreground">{label}</div>
        <div className="num mt-0.5 truncate text-xs font-medium text-foreground">{detail}</div>
      </div>
    </div>
  );
}

function StageInspector({ event, index, total, isPreviewing, onPrev, onNext }) {
  if (!event) {
    return (
      <aside className="stage-card ticket-stub flex h-full flex-col justify-center rounded-2xl p-6 text-center">
        <p className="text-sm font-medium text-foreground">No event selected</p>
        <p className="mt-1 text-xs text-muted-foreground">Create an event to inspect live readiness and cues here.</p>
      </aside>
    );
  }

  const fillPct = event.capacity > 0 ? Math.min(100, Math.round((event.registered / event.capacity) * 100)) : 0;
  const checkinPct = event.registered > 0 ? Math.min(100, Math.round((event.checked_in / event.registered) * 100)) : 0;
  const unpaidCents = Math.max(0, (event.budget_actual ?? 0) - (event.budget_paid ?? 0));
  const overBudgetCents = Math.max(0, (event.budget_actual ?? 0) - (event.budget_planned ?? 0));
  const isLive = event.status === 'live';

  const callouts = [];
  if (event.waitlisted > 0) {
    callouts.push({
      tone: 'apricot',
      icon: Users,
      text: `${event.waitlisted} guest${event.waitlisted === 1 ? '' : 's'} waiting on the waitlist`,
    });
  }
  if (overBudgetCents > 0 && (event.budget_planned ?? 0) > 0) {
    callouts.push({
      tone: 'rose',
      icon: AlertTriangle,
      text: `${money(overBudgetCents)} over planned budget`,
    });
  } else if (unpaidCents > 0) {
    callouts.push({
      tone: 'apricot',
      icon: AlertTriangle,
      text: `${money(unpaidCents)} committed still unpaid`,
    });
  }
  if (callouts.length === 0) {
    callouts.push({
      tone: 'press',
      icon: CheckCircle2,
      text: isLive ? 'Doors active · metrics streaming live' : 'Ready for doors · all cues clear',
    });
  }

  return (
    <aside className="stage-card ticket-stub flex h-full flex-col overflow-hidden rounded-2xl">
      {/* Inspector Header + Prev/Next Stepper */}
      <div className="flex items-center justify-between gap-2 border-b border-border bg-paper-sunk/40 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className={isLive ? 'pulse-dot' : 'pulse-dot-teal'} aria-hidden />
          <span className="num text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
            {isPreviewing ? 'Previewing' : 'Stage Inspector'}
          </span>
        </div>
        {total > 1 && (
          <div className="flex items-center gap-1">
            <span className="num mr-1 text-[11px] text-muted-foreground">
              {String(index + 1).padStart(2, '0')}/{String(total).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={onPrev}
              className="grid size-6 place-items-center rounded-md border border-border bg-card text-muted-foreground transition-colors hover:border-cobalt/40 hover:text-foreground"
              aria-label="Previous event"
            >
              <ChevronLeft className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={onNext}
              className="grid size-6 place-items-center rounded-md border border-border bg-card text-muted-foreground transition-colors hover:border-cobalt/40 hover:text-foreground"
              aria-label="Next event"
            >
              <ChevronRight className="size-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Top Half — Pass Identity & Dual Readiness Gauges */}
      <div className="flex-1 p-5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={statusTone[event.status] ?? 'muted'} className="text-[11px]">
            {statusLabel[event.status] ?? event.status}
          </Badge>
          <Badge variant="outline" className="text-[11px] capitalize">
            {event.category}
          </Badge>
        </div>

        <h2 className="mt-3 font-display text-xl leading-snug font-semibold text-foreground">
          <Link to={`/app/events/${event.id}`} className="transition-colors hover:text-cobalt">
            {event.title}
          </Link>
        </h2>

        <div className="mt-2.5 grid gap-1 text-xs text-muted-foreground">
          <p className="flex items-center gap-1.5">
            <CalendarDays className="size-3.5 shrink-0 text-cobalt" />
            <span className="num truncate">{range(event.starts_at, event.ends_at)}</span>
          </p>
          <p className="flex items-center gap-1.5">
            <MapPin className="size-3.5 shrink-0 text-cobalt" />
            <span className="truncate">
              {[event.venue_name, event.venue_city].filter(Boolean).join(' · ') || 'Venue to be confirmed'}
            </span>
          </p>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <RingGauge
            value={fillPct}
            label="Fill Rate"
            detail={`${event.registered}/${event.capacity}`}
            color={fillPct >= 95 ? 'var(--rose)' : 'var(--cobalt)'}
          />
          <RingGauge
            value={checkinPct}
            label="Check-In"
            detail={`${event.checked_in}/${event.registered}`}
            color="var(--press)"
          />
        </div>

        {(event.totalSeats ?? 0) > 0 && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-cobalt/25 bg-cobalt/[0.05] px-3 py-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <Armchair className="size-3.5 text-cobalt" /> 3D Seats Picked
            </span>
            <span className="num font-semibold text-cobalt">
              {event.seatedCount ?? 0} / {event.totalSeats}
            </span>
          </div>
        )}
      </div>

      {/* Perforated Backstage Pass Divider */}
      <div className="ticket-perf relative mx-4" aria-hidden>
        <span className="ticket-notch ticket-notch-left" />
        <span className="ticket-notch ticket-notch-right" />
      </div>

      {/* Bottom Stub — Operational Callouts & 1-Click Actions */}
      <div className="grid gap-3 bg-paper-sunk/25 p-5">
        <ul className="grid gap-1.5">
          {callouts.map((item) => {
            const Icon = item.icon;
            return (
              <li
                key={item.text}
                className={cn(
                  'flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs',
                  item.tone === 'rose' && 'border-rose/30 bg-rose/10 text-rose',
                  item.tone === 'apricot' && 'border-apricot/30 bg-apricot/10 text-apricot',
                  item.tone === 'press' && 'border-press/25 bg-press/10 text-press',
                )}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{item.text}</span>
              </li>
            );
          })}
        </ul>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <Button asChild size="sm" className="group col-span-2">
            <Link to={`/app/events/${event.id}`}>
              Manage Event
              <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
          </Button>
          {(event.totalSeats ?? 0) > 0 && (
            <Button asChild variant="outline" size="sm" className="col-span-2 text-xs">
              <Link to={`/app/events/${event.id}?tab=seats`}>
                <Box className="size-3.5 text-cobalt" /> View 3D Seats ({event.seatedCount ?? 0}/{event.totalSeats})
              </Link>
            </Button>
          )}
          <Button asChild variant="outline" size="sm" className="text-xs">
            <Link to="/app/desk">
              <ScanLine className="size-3.5" /> Door Desk
            </Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={() => openEvie(`Check readiness, waitlist, and budget status for ${event.title}`)}
          >
            <Sparkles className="size-3.5 text-cobalt" /> Ask Evie
          </Button>
        </div>
      </div>
    </aside>
  );
}

function DashboardSkeleton() {
  return (
    <div className="grid gap-6" aria-busy="true" aria-live="polite">
      <div className="h-16 animate-pulse rounded-xl border border-border bg-card/60" />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="h-[420px] animate-pulse rounded-2xl border border-border bg-card/60 lg:col-span-8" />
        <div className="h-[420px] animate-pulse rounded-2xl border border-border bg-card/60 lg:col-span-4" />
      </div>
      <div className="h-44 animate-pulse rounded-2xl border border-border bg-card/60" />
      <span className="sr-only">Loading studio dashboard</span>
    </div>
  );
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const analytics = useApi('/api/analytics');
  const eventsQuery = useApi('/api/events');
  const venuesQuery = useApi('/api/venues');

  const [scope, setScope] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [hoveredId, setHoveredId] = useState(null);
  const [creating, setCreating] = useState(false);

  const reloadEvents = eventsQuery.reload;
  const reloadAnalytics = analytics.reload;
  const connected = useAnalyticsStream({
    onSnapshot: () => {
      reloadEvents();
    },
    onSeatBooked: () => {
      reloadEvents();
      reloadAnalytics();
    },
  });

  const allEvents = useMemo(() => eventsQuery.data?.events ?? [], [eventsQuery.data]);

  const scopedEvents = useMemo(() => {
    const now = Date.now();
    return allEvents.filter((event) => {
      const ended = new Date(event.ends_at).getTime() < now || event.status === 'completed';
      if (scope === 'upcoming') return !ended && event.status !== 'cancelled';
      if (scope === 'past') return ended;
      return true;
    });
  }, [allEvents, scope]);

  // Chronological list synced between the graph and the inspector stepper.
  const orderedScoped = useMemo(() => {
    return [...scopedEvents].sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
  }, [scopedEvents]);

  // Default selection: live event first, else next upcoming event, else first event.
  const defaultEventId = useMemo(() => {
    if (orderedScoped.length === 0) return null;
    const live = orderedScoped.find((e) => e.status === 'live');
    if (live) return live.id;
    const now = Date.now();
    const nextUp = orderedScoped.find((e) => new Date(e.ends_at).getTime() >= now && e.status !== 'cancelled');
    return (nextUp ?? orderedScoped[0]).id;
  }, [orderedScoped]);

  useEffect(() => {
    if (!selectedId || !orderedScoped.some((e) => e.id === selectedId)) {
      setSelectedId(defaultEventId);
    }
  }, [defaultEventId, orderedScoped, selectedId]);

  const activeId = hoveredId && orderedScoped.some((e) => e.id === hoveredId) ? hoveredId : selectedId ?? defaultEventId;
  const activeIndex = Math.max(
    0,
    orderedScoped.findIndex((e) => e.id === activeId),
  );
  const inspectedEvent = orderedScoped[activeIndex] ?? null;

  // Editorial Command Header live status summary.
  const activeEvents = useMemo(
    () => allEvents.filter((e) => e.status === 'live' || e.status === 'published'),
    [allEvents],
  );
  const liveNow = useMemo(() => allEvents.find((e) => e.status === 'live'), [allEvents]);
  const nextShow = useMemo(() => {
    const now = Date.now();
    return [...allEvents]
      .filter((e) => (e.status === 'published' || e.status === 'live') && new Date(e.starts_at).getTime() > now)
      .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())[0];
  }, [allEvents]);

  // Run-of-Show Cue Rail: upcoming & live first chronologically, fallback to recent events.
  const cueEvents = useMemo(() => {
    const now = Date.now();
    const upcoming = [...allEvents]
      .filter((e) => (new Date(e.ends_at).getTime() >= now || e.status === 'live') && e.status !== 'cancelled')
      .sort((a, b) => {
        if (a.status === 'live' && b.status !== 'live') return -1;
        if (b.status === 'live' && a.status !== 'live') return 1;
        return new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime();
      });
    return upcoming.length > 0 ? upcoming : [...allEvents].slice(0, 6);
  }, [allEvents]);

  async function copyPublicLink(event) {
    const url = `${window.location.origin}/invite/${encodeURIComponent(event.slug)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success(`Public invite copied for ${event.title}`);
    } catch {
      toast.error('Could not copy invite link');
    }
  }

  function stepInspector(delta) {
    if (orderedScoped.length <= 1) return;
    const nextIdx = (activeIndex + delta + orderedScoped.length) % orderedScoped.length;
    setHoveredId(null);
    setSelectedId(orderedScoped[nextIdx].id);
  }

  const firstName = String(user?.full_name ?? 'Organizer').split(' ')[0];
  const loading = (eventsQuery.loading && !eventsQuery.data) || (analytics.loading && !analytics.data);
  const loadError = eventsQuery.error || analytics.error;

  if (loading) {
    return <DashboardSkeleton />;
  }

  if (loadError) {
    return (
      <div className="stage-card flex flex-wrap items-center justify-between gap-4 rounded-2xl border-destructive/35 bg-destructive/10 p-5 text-sm text-destructive">
        <span>{loadError.message ?? 'Could not load studio data.'}</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            eventsQuery.reload();
            analytics.reload();
          }}
        >
          <RefreshCw className="size-3.5" /> Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="reveal grid gap-7">
      {/* ZONE 1 — EDITORIAL COMMAND HEADER */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card/85 px-3 py-1 text-xs text-foreground/90">
              <span className={liveNow ? 'pulse-dot' : 'pulse-dot-teal'} aria-hidden />
              <span className="num">
                {activeEvents.length} Active Event{activeEvents.length === 1 ? '' : 's'}
              </span>
              <span className="text-muted-foreground" aria-hidden>·</span>
              <span className={cn('truncate', liveNow ? 'font-medium text-rose' : 'text-cobalt')}>
                {liveNow
                  ? `Live Now: ${liveNow.title}`
                  : nextShow
                    ? `Next Show ${countdownLabel(nextShow.starts_at)}`
                    : 'Schedule open'}
              </span>
            </span>
          </div>
          <h1 className="mt-3 font-display text-[clamp(1.75rem,3.4vw,2.35rem)] leading-[1.04] font-semibold tracking-tight text-foreground">
            {greetingPrefix()}, {firstName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => openEvie('Summarize event health right now')}>
            <Sparkles className="size-3.5 text-cobalt" /> Ask Evie
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/app/desk">
              <ScanLine className="size-3.5" /> Door Desk
            </Link>
          </Button>
          <Button type="button" size="sm" className="group" onClick={() => setCreating(true)}>
            <Plus className="size-4 transition-transform duration-200 group-hover:rotate-90" /> New Event
          </Button>
        </div>
      </header>

      {allEvents.length === 0 ? (
        <Empty
          title="Your backstage canvas is clear"
          body="Create your first event to unlock live attendance graphs, stage readiness gauges, and instant guest QR passes."
          action={
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus /> Create your first event
            </Button>
          }
        />
      ) : (
        <>
          {/* ZONE 2 — MASTER-DETAIL INTERACTIVE GRAPH STAGE (8 + 4 COLS) */}
          <div className="grid min-w-0 gap-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-8">
              <OverviewGraph
                events={orderedScoped}
                scope={scope}
                onScopeChange={setScope}
                selectedId={selectedId}
                hoveredId={hoveredId}
                onHoverChange={setHoveredId}
                onSelect={(id) => {
                  setHoveredId(null);
                  setSelectedId(id);
                }}
                connected={connected}
              />
            </div>

            <div className="min-w-0 lg:col-span-4">
              <StageInspector
                event={inspectedEvent}
                index={activeIndex}
                total={orderedScoped.length}
                isPreviewing={Boolean(hoveredId && hoveredId !== selectedId)}
                onPrev={() => stepInspector(-1)}
                onNext={() => stepInspector(1)}
              />
            </div>
          </div>

          {/* ZONE 3 — PRODUCTION RUN-OF-SHOW CUE RAIL */}
          <section className="stage-card overflow-hidden rounded-2xl">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-paper-sunk/35 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <h2 className="font-display text-sm font-semibold text-foreground">Run-of-Show Cue Rail</h2>
                <span className="num rounded-full border border-border bg-background/70 px-2 py-0.5 text-[11px] text-muted-foreground">
                  {cueEvents.length} queued
                </span>
              </div>
              <Link
                to="/app/events"
                className="group inline-flex items-center gap-1 text-xs font-medium text-cobalt hover:underline"
              >
                All events
                <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </header>

            <ul className="divide-y divide-border" onMouseLeave={() => setHoveredId(null)}>
              {cueEvents.map((event) => {
                const { day, month } = stubDate(event.starts_at);
                const regPct = event.capacity > 0 ? Math.min(100, Math.round((event.registered / event.capacity) * 100)) : 0;
                const inPct = event.capacity > 0 ? Math.min(100, Math.round((event.checked_in / event.capacity) * 100)) : 0;
                const isSelected = inspectedEvent?.id === event.id;

                return (
                  <li
                    key={event.id}
                    onMouseEnter={() => {
                      if (orderedScoped.some((e) => e.id === event.id)) setHoveredId(event.id);
                    }}
                    onClick={() => {
                      if (orderedScoped.some((e) => e.id === event.id)) {
                        setHoveredId(null);
                        setSelectedId(event.id);
                      }
                    }}
                    className={cn(
                      'cue-row group grid grid-cols-1 gap-3 px-5 py-3.5 md:grid-cols-[5.5rem_minmax(0,1fr)_13.5rem_auto] md:items-center md:gap-4',
                      isSelected && 'bg-cobalt/[0.05]',
                    )}
                  >
                    {/* Col 1: Fixed-width monospace date stamp + status indicator */}
                    <div className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          'size-2 shrink-0 rounded-full',
                          event.status === 'live' && 'bg-rose',
                          event.status === 'published' && 'bg-cobalt',
                          event.status === 'draft' && 'bg-apricot',
                          event.status === 'completed' && 'bg-press',
                          event.status === 'cancelled' && 'bg-muted-foreground',
                        )}
                        title={statusLabel[event.status] ?? event.status}
                      />
                      <span className="num text-xs font-medium tracking-wider text-foreground/90 uppercase">
                        {month} {day}
                      </span>
                    </div>

                    {/* Col 2: Title, Venue & 3D Seat Chip */}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/app/events/${event.id}`}
                          className="truncate text-sm font-medium text-foreground transition-colors group-hover:text-cobalt"
                        >
                          {event.title}
                        </Link>
                        {event.status === 'live' && (
                          <Badge variant="rose" className="shrink-0 text-[10px]">
                            Live
                          </Badge>
                        )}
                        {(event.totalSeats ?? 0) > 0 && (
                          <span className="num shrink-0 rounded-full border border-cobalt/25 bg-cobalt/[0.06] px-2 py-0.5 text-[10px] font-medium text-cobalt">
                            {event.seatedCount ?? 0}/{event.totalSeats} seats
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {event.venue_name ?? 'Venue TBD'} ·{' '}
                        <span className="num">{range(event.starts_at, event.ends_at)}</span>
                      </p>
                    </div>

                    {/* Col 3: Dedicated Capacity & Check-In Ribbon (fixed column width, aligned tabular-nums) */}
                    <div
                      className="w-full"
                      title={`${event.registered} registered (${regPct}%), ${event.checked_in} checked in, capacity ${event.capacity}`}
                    >
                      <div className="flex items-baseline justify-between gap-2 text-[11px]">
                        <span className="num whitespace-nowrap text-foreground/90">
                          {event.registered}/{event.capacity}
                        </span>
                        <span className="num whitespace-nowrap text-muted-foreground">
                          <span className="text-press">{event.checked_in} in</span> · {regPct}%
                        </span>
                      </div>
                      <div className="relative mt-1.5 h-2 w-full overflow-hidden rounded-full bg-secondary">
                        <div
                          className="progress-sheen absolute inset-y-0 left-0 rounded-full bg-cobalt/45 transition-[width] duration-300"
                          style={{ width: `${regPct}%` }}
                        />
                        <div
                          className="absolute inset-y-0 left-0 rounded-full bg-press transition-[width] duration-300"
                          style={{ width: `${inPct}%` }}
                        />
                      </div>
                    </div>

                    {/* Col 4: Dedicated Non-Overlapping Action Slot (0px shift, never covers %) */}
                    <div className="flex shrink-0 items-center justify-end gap-1 opacity-80 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
                      {(event.totalSeats ?? 0) > 0 && (
                        <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-cobalt">
                          <Link
                            to={`/app/events/${event.id}?tab=seats`}
                            onClick={(e) => e.stopPropagation()}
                            title="Open Live 3D Seat Map"
                          >
                            <Box className="size-3.5" /> 3D
                          </Link>
                        </Button>
                      )}
                      <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
                        <Link to="/app/desk" onClick={(e) => e.stopPropagation()}>
                          <ScanLine className="size-3.5" /> Desk
                        </Link>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          copyPublicLink(event);
                        }}
                      >
                        <Link2 className="size-3.5" /> Link
                      </Button>
                      <Button asChild variant="outline" size="sm" className="h-7 px-2.5 text-xs">
                        <Link to={`/app/events/${event.id}`} onClick={(e) => e.stopPropagation()}>
                          Open <ArrowRight className="size-3" />
                        </Link>
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      <EventFormDialog
        open={creating}
        onOpenChange={setCreating}
        venues={venuesQuery.data?.venues ?? []}
        onSaved={(event) => {
          eventsQuery.reload();
          analytics.reload();
          if (event) navigate(`/app/events/${event.id}`);
        }}
      />
    </div>
  );
}
