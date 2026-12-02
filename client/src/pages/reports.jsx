import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Download, PieChart, RefreshCw, X } from 'lucide-react';
import { toast } from 'sonner';

import { Empty } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { compact, dateShort, downloadCsv, money, statusLabel, statusTone } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const STATUS_FILTERS = [
  { value: 'all', label: 'All Events' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'completed', label: 'Completed' },
];

const LEADERBOARD_METRICS = [
  { value: 'fillRate', label: 'Fill Rate %' },
  { value: 'registered', label: 'Total Registered' },
  { value: 'checkinRate', label: 'Check-In %' },
  { value: 'waitlist', label: 'Waitlist' },
];

const TIER_COLORS = {
  general: { bar: 'bg-cobalt', dot: 'bg-cobalt', label: 'General' },
  vip: { bar: 'bg-rose', dot: 'bg-rose', label: 'VIP' },
  student: { bar: 'bg-press', dot: 'bg-press', label: 'Student' },
  speaker: { bar: 'bg-apricot', dot: 'bg-apricot', label: 'Speaker' },
  press: { bar: 'bg-[#6b4bd6]', dot: 'bg-[#6b4bd6]', label: 'Press' },
  staff: { bar: 'bg-ink-soft', dot: 'bg-ink-soft', label: 'Staff' },
};

const STATUS_MIX_COLORS = {
  checked_in: { bar: 'bg-press', dot: 'bg-press', label: 'Checked-In' },
  confirmed_pending: { bar: 'bg-cobalt', dot: 'bg-cobalt', label: 'Confirmed (Pending)' },
  waitlisted: { bar: 'bg-apricot', dot: 'bg-apricot', label: 'Waitlisted' },
  cancelled: { bar: 'bg-ink-faint/65', dot: 'bg-ink-faint/65', label: 'Cancelled' },
};

function leaderboardBarSpec(event, sortMetric, maxRegistered, maxWaitlisted) {
  if (sortMetric === 'registered') {
    return {
      primaryWidth: (event.registered / maxRegistered) * 100,
      overlayWidth: (event.checkedIn / maxRegistered) * 100,
      primaryValue: event.registered.toLocaleString(),
      subValue: `${event.checkedIn} in · ${event.capacity} cap`,
      primaryBarTone: 'bg-cobalt/35 border-r-2 border-cobalt',
    };
  }
  if (sortMetric === 'checkinRate') {
    return {
      primaryWidth: Math.min(100, event.checkinRate),
      overlayWidth: 0,
      primaryValue: formatPct(event.checkinRate),
      subValue: `${event.checkedIn} / ${event.registered}`,
      primaryBarTone: 'bg-press',
    };
  }
  if (sortMetric === 'waitlist') {
    return {
      primaryWidth: event.waitlisted > 0 ? (event.waitlisted / maxWaitlisted) * 100 : 0,
      overlayWidth: 0,
      primaryValue: event.waitlisted.toLocaleString(),
      subValue: event.waitlisted > 0 ? `${event.confirmed}/${event.capacity} seated` : 'No waitlist',
      primaryBarTone: 'bg-apricot',
    };
  }
  return {
    primaryWidth: Math.min(100, event.fillRate),
    overlayWidth: Math.min(100, event.checkinCapacityPct),
    primaryValue: formatPct(event.fillRate),
    subValue: `${event.confirmed} / ${event.capacity}`,
    primaryBarTone: 'bg-cobalt/35 border-r-2 border-cobalt',
  };
}

function formatPct(value, digits = 1) {
  if (!Number.isFinite(value)) return '0.0%';
  return `${value.toFixed(digits)}%`;
}

function computeEventMetrics(event) {
  const capacity = Number(event.capacity ?? 0);
  const registered = Number(event.registered ?? 0);
  const waitlisted = Number(event.waitlisted ?? 0);
  const confirmed = Number(event.confirmed ?? Math.max(0, registered - waitlisted));
  const checkedIn = Number(event.checked_in ?? 0);
  const cancelled = Number(event.cancelled ?? 0);
  const budgetPlanned = Number(event.budget_planned ?? 0);
  const budgetActual = Number(event.budget_actual ?? 0);

  const fillRate = capacity > 0 ? (confirmed / capacity) * 100 : 0;
  const checkinCapacityPct = capacity > 0 ? (checkedIn / capacity) * 100 : 0;
  const checkinRate = registered > 0 ? (checkedIn / registered) * 100 : 0;

  return {
    ...event,
    capacity,
    registered,
    confirmed,
    checkedIn,
    waitlisted,
    cancelled,
    budgetPlanned,
    budgetActual,
    fillRate,
    checkinCapacityPct,
    checkinRate,
  };
}

function ReportsSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-live="polite">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
        <div className="space-y-2">
          <div className="h-7 w-32 animate-pulse rounded bg-muted" />
          <div className="h-4 w-72 animate-pulse rounded bg-muted" />
        </div>
        <div className="flex gap-2">
          <div className="h-8 w-52 animate-pulse rounded-md bg-muted" />
          <div className="h-8 w-28 animate-pulse rounded-md bg-muted" />
        </div>
      </div>

      <div className="grid grid-cols-2 divide-y rounded-lg border bg-card md:grid-cols-4 md:divide-x md:divide-y-0">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="space-y-2 p-4">
            <div className="h-3 w-24 animate-pulse rounded bg-muted" />
            <div className="h-7 w-20 animate-pulse rounded bg-muted" />
            <div className="h-3 w-32 animate-pulse rounded bg-muted" />
          </div>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="overflow-hidden rounded-lg border bg-card">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <div className="h-4 w-44 animate-pulse rounded bg-muted" />
            <div className="h-7 w-64 animate-pulse rounded bg-muted" />
          </div>
          <div className="divide-y">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="grid grid-cols-[2.25rem_1fr_7rem] items-center gap-4 px-4 py-3.5">
                <div className="h-5 w-7 animate-pulse rounded bg-muted" />
                <div className="space-y-2">
                  <div className="h-4 w-48 animate-pulse rounded bg-muted" />
                  <div className="h-2.5 w-full animate-pulse rounded bg-muted" />
                </div>
                <div className="ml-auto h-5 w-16 animate-pulse rounded bg-muted" />
              </div>
            ))}
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border bg-card">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <div className="h-4 w-28 animate-pulse rounded bg-muted" />
            <div className="h-7 w-36 animate-pulse rounded bg-muted" />
          </div>
          <div className="space-y-4 p-4">
            <div className="h-3 w-full animate-pulse rounded bg-muted" />
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="flex items-center gap-3">
                  <div className="size-2.5 animate-pulse rounded-full bg-muted" />
                  <div className="h-3.5 w-20 animate-pulse rounded bg-muted" />
                  <div className="h-2 flex-1 animate-pulse rounded bg-muted" />
                  <div className="h-3.5 w-16 animate-pulse rounded bg-muted" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <span className="sr-only">Loading reports</span>
    </div>
  );
}

export default function ReportsPage() {
  const analytics = useApi('/api/analytics');
  const eventsApi = useApi('/api/events');

  const [statusFilter, setStatusFilter] = useState('all');
  const [sortMetric, setSortMetric] = useState('fillRate');
  const [mixMode, setMixMode] = useState('auto');
  const [focusedEventId, setFocusedEventId] = useState('all');
  const [hoveredSegment, setHoveredSegment] = useState(null);

  const rawEvents = useMemo(() => eventsApi.data?.events ?? [], [eventsApi.data]);
  const allEvents = useMemo(() => rawEvents.map(computeEventMetrics), [rawEvents]);

  const filteredEvents = useMemo(() => {
    if (statusFilter === 'completed') {
      return allEvents.filter((event) => event.status === 'completed');
    }
    if (statusFilter === 'upcoming') {
      return allEvents.filter((event) => ['draft', 'published', 'live'].includes(event.status));
    }
    return allEvents;
  }, [allEvents, statusFilter]);

  const rankedEvents = useMemo(() => {
    const scoreOf = (event) => {
      if (sortMetric === 'registered') return event.registered;
      if (sortMetric === 'checkinRate') return event.checkinRate;
      if (sortMetric === 'waitlist') return event.waitlisted;
      return event.fillRate;
    };

    return [...filteredEvents].sort((a, b) => {
      const diff = scoreOf(b) - scoreOf(a);
      if (Math.abs(diff) > 0.001) return diff;
      if (b.registered !== a.registered) return b.registered - a.registered;
      return a.title.localeCompare(b.title);
    });
  }, [filteredEvents, sortMetric]);

  const kpis = useMemo(() => {
    let capacity = 0;
    let registered = 0;
    let confirmed = 0;
    let checkedIn = 0;
    let waitlisted = 0;
    let cancelled = 0;
    let waitlistEvents = 0;
    let planned = 0;
    let actual = 0;

    for (const event of filteredEvents) {
      if (event.status !== 'cancelled') capacity += event.capacity;
      registered += event.registered;
      confirmed += event.confirmed;
      checkedIn += event.checkedIn;
      waitlisted += event.waitlisted;
      cancelled += event.cancelled;
      if (event.waitlisted > 0) waitlistEvents += 1;
      planned += event.budgetPlanned;
      actual += event.budgetActual;
    }

    const fillRate = capacity > 0 ? (confirmed / capacity) * 100 : 0;
    const checkinRate = registered > 0 ? (checkedIn / registered) * 100 : 0;
    const budgetRatio = planned > 0 ? (actual / planned) * 100 : 0;
    const variance = planned - actual;

    return {
      capacity,
      registered,
      confirmed,
      checkedIn,
      waitlisted,
      cancelled,
      waitlistEvents,
      planned,
      actual,
      fillRate,
      checkinRate,
      budgetRatio,
      variance,
    };
  }, [filteredEvents]);

  const maxRegistered = useMemo(
    () => Math.max(1, ...rankedEvents.map((event) => event.registered)),
    [rankedEvents],
  );

  const maxWaitlisted = useMemo(
    () => Math.max(1, ...rankedEvents.map((event) => event.waitlisted)),
    [rankedEvents],
  );

  // Resolve the active scope for Ticket Mix (either all filtered events or one focused event).
  const activeFocusedEvent = useMemo(
    () => (focusedEventId === 'all' ? null : filteredEvents.find((event) => event.id === focusedEventId) ?? null),
    [filteredEvents, focusedEventId],
  );

  const ticketTierSegments = useMemo(() => {
    const byEvent = analytics.data?.ticketTypesByEvent ?? [];
    const allowedIds = new Set(
      activeFocusedEvent ? [activeFocusedEvent.id] : filteredEvents.map((event) => event.id),
    );
    const counts = new Map();

    if (byEvent.length > 0) {
      for (const row of byEvent) {
        if (!allowedIds.has(row.event_id)) continue;
        counts.set(row.ticket_type, (counts.get(row.ticket_type) ?? 0) + Number(row.count ?? 0));
      }
    } else if (!activeFocusedEvent && statusFilter === 'all') {
      for (const row of analytics.data?.ticketTypes ?? []) {
        counts.set(row.ticket_type, Number(row.count ?? 0));
      }
    }

    const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
    return [...counts.entries()]
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([key, count]) => {
        const meta = TIER_COLORS[key] ?? {
          bar: 'bg-cobalt',
          dot: 'bg-cobalt',
          label: key.charAt(0).toUpperCase() + key.slice(1),
        };
        return {
          key,
          label: meta.label,
          barClass: meta.bar,
          dotClass: meta.dot,
          count,
          share: total > 0 ? (count / total) * 100 : 0,
        };
      });
  }, [analytics.data, activeFocusedEvent, filteredEvents, statusFilter]);

  const statusMixSegments = useMemo(() => {
    const scopeEvents = activeFocusedEvent ? [activeFocusedEvent] : filteredEvents;
    let checkedIn = 0;
    let confirmedPending = 0;
    let waitlisted = 0;
    let cancelled = 0;

    for (const event of scopeEvents) {
      checkedIn += event.checkedIn;
      confirmedPending += Math.max(0, event.confirmed - event.checkedIn);
      waitlisted += event.waitlisted;
      cancelled += event.cancelled;
    }

    const raw = [
      { key: 'checked_in', count: checkedIn },
      { key: 'confirmed_pending', count: confirmedPending },
      { key: 'waitlisted', count: waitlisted },
      { key: 'cancelled', count: cancelled },
    ].filter((item) => item.count > 0);

    const total = raw.reduce((sum, item) => sum + item.count, 0);
    return raw
      .sort((a, b) => b.count - a.count)
      .map((item) => {
        const meta = STATUS_MIX_COLORS[item.key];
        return {
          key: item.key,
          label: meta.label,
          barClass: meta.bar,
          dotClass: meta.dot,
          count: item.count,
          share: total > 0 ? (item.count / total) * 100 : 0,
        };
      });
  }, [activeFocusedEvent, filteredEvents]);

  const effectiveMixMode = mixMode === 'auto'
    ? (ticketTierSegments.length > 0 ? 'tiers' : 'status')
    : mixMode;

  const activeMixSegments = effectiveMixMode === 'tiers' ? ticketTierSegments : statusMixSegments;
  const activeMixTotal = activeMixSegments.reduce((sum, item) => sum + item.count, 0);
  const spotlightSegment = activeMixSegments.find((segment) => segment.key === hoveredSegment) ?? null;

  // Category rollup aligned to the active status filter.
  const categoryBreakdown = useMemo(() => {
    const map = new Map();
    for (const event of filteredEvents) {
      const current = map.get(event.category) ?? { category: event.category, events: 0, registrations: 0, checkedIn: 0 };
      current.events += 1;
      current.registrations += event.registered;
      current.checkedIn += event.checkedIn;
      map.set(event.category, current);
    }
    const items = [...map.values()].sort((a, b) => b.registrations - a.registrations || a.category.localeCompare(b.category));
    const max = Math.max(1, ...items.map((item) => item.registrations));
    return items.map((item) => ({ ...item, share: (item.registrations / max) * 100 }));
  }, [filteredEvents]);

  function retryAll() {
    analytics.reload();
    eventsApi.reload();
  }

  function exportCsv() {
    if (rankedEvents.length === 0) {
      toast.error('No events in the current view to export');
      return;
    }
    const header = [
      'Rank',
      'Event',
      'Status',
      'Category',
      'Start',
      'Venue',
      'Capacity',
      'Registered',
      'Confirmed',
      'Checked In',
      'Waitlisted',
      'Cancelled',
      'Fill Rate %',
      'Check-In %',
      'Budget Planned (PHP)',
      'Budget Actual (PHP)',
      'Variance (PHP)',
    ];
    const lines = rankedEvents.map((event, index) => [
      String(index + 1).padStart(2, '0'),
      event.title,
      event.status,
      event.category,
      new Date(event.starts_at).toISOString(),
      event.venue_name ?? '',
      event.capacity,
      event.registered,
      event.confirmed,
      event.checkedIn,
      event.waitlisted,
      event.cancelled,
      event.fillRate.toFixed(1),
      event.checkinRate.toFixed(1),
      (event.budgetPlanned / 100).toFixed(2),
      (event.budgetActual / 100).toFixed(2),
      ((event.budgetPlanned - event.budgetActual) / 100).toFixed(2),
    ]);

    downloadCsv(`eventure-report-${statusFilter}-${new Date().toISOString().slice(0, 10)}.csv`, header, lines);
    toast.success(`Exported ${rankedEvents.length} event${rankedEvents.length === 1 ? '' : 's'} to CSV`);
  }

  const loading = (analytics.loading && !analytics.data) || (eventsApi.loading && !eventsApi.data);
  const error = analytics.error || eventsApi.error;

  if (loading) return <ReportsSkeleton />;

  if (error) {
    return (
      <div className="reveal space-y-4">
        <header className="border-b pb-5">
          <h1 className="text-[clamp(1.6rem,3.2vw,2.15rem)] leading-[1.05]">Reports</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Ranked registration performance, ticket mix, and budget health across your portfolio.
          </p>
        </header>
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/8 px-4 py-3 text-sm text-destructive"
        >
          <p className="min-w-0 flex-1">{error.message ?? 'Could not load report data.'}</p>
          <Button size="sm" variant="outline" onClick={retryAll}>
            <RefreshCw /> Retry
          </Button>
        </div>
      </div>
    );
  }

  const totals = analytics.data?.totals ?? {};
  const generatedAt = analytics.data?.generatedAt
    ? new Date(analytics.data.generatedAt).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : null;

  const scaleLabel = sortMetric === 'fillRate'
    ? '0% — 100% CAP'
    : sortMetric === 'checkinRate'
      ? '0% — 100% SHOW-UP'
      : sortMetric === 'waitlist'
        ? `MAX ${maxWaitlisted} WAITING`
        : `MAX ${maxRegistered} REG`;

  return (
    <div className="reveal space-y-6">
      {/* 1. Minimal Executive Header */}
      <header className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[clamp(1.6rem,3.2vw,2.15rem)] leading-[1.05]">Reports</h1>
            <p className="mt-1.5 max-w-[60ch] text-sm text-muted-foreground">
              Ranked registration performance, ticket mix, and budget health—structured for instant comparison.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center rounded-md border bg-paper-sunk/70 p-0.5"
              role="group"
              aria-label="Filter report by event status"
            >
              {STATUS_FILTERS.map((filter) => {
                const active = statusFilter === filter.value;
                return (
                  <button
                    key={filter.value}
                    type="button"
                    onClick={() => {
                      setStatusFilter(filter.value);
                      setFocusedEventId('all');
                      setHoveredSegment(null);
                    }}
                    aria-pressed={active}
                    className={cn(
                      'hover-pill cursor-pointer rounded-[5px] px-2.5 py-1 text-xs font-medium transition-colors',
                      active
                        ? 'border border-border/80 bg-card text-foreground shadow-2xs'
                        : 'border border-transparent text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {filter.label}
                  </button>
                );
              })}
            </div>

            <Button size="sm" variant="outline" onClick={exportCsv} disabled={rankedEvents.length === 0}>
              <Download /> Export CSV
            </Button>
          </div>
        </div>

        <div className="hairline" />

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="font-mono num">
            {filteredEvents.length} event{filteredEvents.length === 1 ? '' : 's'} in view
            {statusFilter !== 'all' ? ` (${allEvents.length} total)` : ''}
          </span>
          {generatedAt && <span className="font-mono">Snapshot {generatedAt}</span>}
        </div>
      </header>

      {/* Hairline KPI Rail */}
      <section
        aria-label="Key portfolio metrics"
        className="grid grid-cols-2 divide-y divide-border overflow-hidden rounded-lg border bg-card md:grid-cols-4 md:divide-x md:divide-y-0"
      >
        <div className="px-4 py-3.5">
          <div className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
            Total Registrations
          </div>
          <div className="num mt-1.5 font-mono text-2xl leading-none font-semibold">
            {compact(kpis.registered)}
          </div>
          <div className="num mt-1.5 font-mono text-[11px] text-muted-foreground">
            {formatPct(kpis.fillRate)} fill · {compact(kpis.capacity)} cap
          </div>
        </div>

        <div className="px-4 py-3.5">
          <div className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
            Check-In Conversion
          </div>
          <div className="num mt-1.5 font-mono text-2xl leading-none font-semibold text-press">
            {formatPct(kpis.checkinRate)}
          </div>
          <div className="num mt-1.5 font-mono text-[11px] text-muted-foreground">
            {kpis.checkedIn.toLocaleString()} of {kpis.registered.toLocaleString()} checked in
          </div>
        </div>

        <div className="px-4 py-3.5">
          <div className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
            Active Waitlist
          </div>
          <div
            className={cn(
              'num mt-1.5 font-mono text-2xl leading-none font-semibold',
              kpis.waitlisted > 0 ? 'text-apricot' : 'text-foreground',
            )}
          >
            {kpis.waitlisted.toLocaleString()}
          </div>
          <div className="num mt-1.5 font-mono text-[11px] text-muted-foreground">
            {kpis.waitlistEvents > 0
              ? `across ${kpis.waitlistEvents} event${kpis.waitlistEvents === 1 ? '' : 's'}`
              : 'No waitlist pressure'}
          </div>
        </div>

        <div className="px-4 py-3.5">
          <div className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
            Budget Health
          </div>
          <div className="num mt-1.5 font-mono text-2xl leading-none font-semibold">
            {money(kpis.actual)}
          </div>
          <div
            className={cn(
              'num mt-1.5 font-mono text-[11px]',
              kpis.variance < 0 ? 'text-rose' : 'text-press',
            )}
          >
            {kpis.planned > 0
              ? `${formatPct(kpis.budgetRatio, 0)} of ${money(kpis.planned)} plan`
              : 'No budget lines yet'}
          </div>
        </div>
      </section>

      {filteredEvents.length === 0 ? (
        <Empty
          title={allEvents.length === 0 ? 'No events to report on yet' : `No ${statusFilter} events`}
          body={
            allEvents.length === 0
              ? 'Create an event and open registrations to populate the Frontier Leaderboard and Ticket Mix.'
              : 'Switch back to All Events to compare your full portfolio.'
          }
          action={
            allEvents.length === 0 ? (
              <Button asChild size="sm">
                <Link to="/app/events">Go to Events</Link>
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={() => setStatusFilter('all')}>
                Show All Events
              </Button>
            )
          }
        />
      ) : (
        <>
          {/* 2 & 3. Primary Frontier Leaderboard + Ticket Mix Grid */}
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            {/* Registration Leaderboard */}
            <section className="overflow-hidden rounded-lg border bg-card">
              <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-sm font-semibold">Registration Leaderboard</h2>
                  <div className="hidden items-center gap-3 text-[11px] text-muted-foreground sm:flex">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2 w-3 rounded-[2px] bg-cobalt/40 ring-1 ring-cobalt/60 ring-inset" />
                      Registered
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block h-2 w-3 rounded-[2px] bg-press" />
                      Checked-In
                    </span>
                  </div>
                </div>

                <div
                  className="inline-flex flex-wrap items-center rounded-md border bg-paper-sunk/70 p-0.5"
                  role="group"
                  aria-label="Sort leaderboard by metric"
                >
                  {LEADERBOARD_METRICS.map((metric) => {
                    const active = sortMetric === metric.value;
                    return (
                      <button
                        key={metric.value}
                        type="button"
                        onClick={() => setSortMetric(metric.value)}
                        aria-pressed={active}
                        className={cn(
                          'hover-pill cursor-pointer rounded-[5px] px-2 py-1 text-[11px] font-medium transition-colors',
                          active
                            ? 'border border-border/80 bg-card text-foreground shadow-2xs'
                            : 'border border-transparent text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {metric.label}
                      </button>
                    );
                  })}
                </div>
              </header>

              {/* Micro-column header rail */}
              <div className="hidden grid-cols-[2.25rem_minmax(0,1.55fr)_minmax(0,0.85fr)_7.25rem] items-center gap-3 border-b bg-paper-sunk/35 px-4 py-1.5 font-mono text-[10px] tracking-[0.09em] text-muted-foreground uppercase md:grid xl:pr-11">
                <span>Rank</span>
                <span>Event</span>
                <span className="flex items-center justify-between gap-1">
                  <span>Benchmark</span>
                  <span className="truncate text-[9px] opacity-80">{scaleLabel}</span>
                </span>
                <span className="text-right">Score</span>
              </div>

              <ol className="divide-y divide-border/80">
                {rankedEvents.map((event, index) => {
                  const rank = String(index + 1).padStart(2, '0');
                  const isLeader = index === 0;
                  const isFocused = activeFocusedEvent?.id === event.id;

                  const { primaryWidth, overlayWidth, primaryValue, subValue, primaryBarTone } = leaderboardBarSpec(
                    event,
                    sortMetric,
                    maxRegistered,
                    maxWaitlisted,
                  );

                  return (
                    <li
                      key={event.id}
                      className={cn(
                        'hover-row group relative flex items-center transition-colors',
                        isFocused && 'bg-cobalt/5',
                      )}
                    >
                      <Link
                        to={`/app/events/${event.id}`}
                        className="grid min-w-0 flex-1 grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 focus-visible:outline-none md:grid-cols-[2.25rem_minmax(0,1.55fr)_minmax(0,0.85fr)_7.25rem]"
                      >
                        {/* Rank cell */}
                        <div className="flex items-center">
                          <span
                            className={cn(
                              'num inline-flex h-6 w-7 items-center justify-center rounded font-mono text-xs',
                              isLeader
                                ? 'border border-cobalt/30 bg-cobalt/10 font-semibold text-cobalt'
                                : 'text-muted-foreground',
                            )}
                          >
                            {rank}
                          </span>
                        </div>

                        {/* Event identity + zero-jump hover breakdown */}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-semibold transition-colors group-hover:text-cobalt">
                              {event.title}
                            </span>
                            <Badge variant={statusTone[event.status] ?? 'muted'} className="px-1.5 py-0 text-[10px]">
                              {statusLabel[event.status] ?? event.status}
                            </Badge>
                          </div>

                          <div className="relative mt-0.5 h-4 overflow-hidden">
                            <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground transition-opacity duration-180 group-hover:opacity-0 group-focus-within:opacity-0">
                              <span>{dateShort(event.starts_at)}</span>
                              <span aria-hidden>·</span>
                              <span className="truncate">{event.venue_name ?? 'Venue TBD'}</span>
                            </div>

                            <div
                              aria-label="Status breakdown"
                              className="num absolute inset-0 flex items-center gap-1.5 font-mono text-[10.5px] whitespace-nowrap opacity-0 transition-opacity duration-180 group-hover:opacity-100 group-focus-within:opacity-100"
                            >
                              <span className="text-cobalt">Conf {event.confirmed}</span>
                              <span className="text-border" aria-hidden>·</span>
                              <span className="text-press">In {event.checkedIn}</span>
                              <span className="text-border" aria-hidden>·</span>
                              <span className={event.waitlisted > 0 ? 'text-apricot' : 'text-muted-foreground'}>
                                WL {event.waitlisted}
                              </span>
                              <span className="text-border" aria-hidden>·</span>
                              <span className="text-muted-foreground">Canc {event.cancelled}</span>
                            </div>
                          </div>
                        </div>

                        {/* Comparative Benchmark Bar (spans below on mobile, center column on desktop) */}
                        <div className="col-span-3 md:col-span-1">
                          <div className="relative h-2.5 w-full overflow-hidden rounded-[3px] border border-border/70 bg-paper-sunk/90">
                            {/* Subtle benchmark quarter hairlines */}
                            <span className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-border/55" aria-hidden />
                            <span className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-border/55" aria-hidden />
                            <span className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-border/55" aria-hidden />

                            {/* Registered / primary metric fill */}
                            {primaryWidth > 0 && (
                              <span
                                className={cn(
                                  'absolute inset-y-0 left-0 rounded-[2px] transition-[width] duration-300 ease-out',
                                  primaryBarTone,
                                )}
                                style={{ width: `${Math.max(2, primaryWidth)}%` }}
                              />
                            )}

                            {/* Checked-In high-contrast inner bar overlay */}
                            {overlayWidth > 0 && (
                              <span
                                className="absolute inset-y-0 left-0 rounded-[2px] bg-press transition-[width] duration-300 ease-out"
                                style={{ width: `${Math.max(1.5, overlayWidth)}%` }}
                              />
                            )}
                          </div>
                        </div>

                        {/* Right-aligned monospace readout */}
                        <div className="col-start-3 row-start-1 flex items-center justify-end gap-1.5 text-right md:col-start-4 md:row-start-1">
                          <div className="min-w-0">
                            <div className="flex items-center justify-end gap-1.5">
                              {event.waitlisted > 0 && sortMetric !== 'waitlist' && (
                                <span className="num rounded border border-apricot/35 bg-apricot/12 px-1 py-0.5 font-mono text-[10px] leading-none font-medium text-apricot">
                                  +{event.waitlisted} WL
                                </span>
                              )}
                              <span className="num font-mono text-sm font-semibold text-foreground">
                                {primaryValue}
                              </span>
                            </div>
                            <div className="num mt-0.5 font-mono text-[11px] text-muted-foreground">
                              {subValue}
                            </div>
                          </div>

                          <ArrowUpRight
                            className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-all duration-180 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-cobalt group-hover:opacity-100"
                            aria-hidden
                          />
                        </div>
                      </Link>

                      {/* Quick event mix spotlight trigger (in-flow on desktop, zero overlap) */}
                      <button
                        type="button"
                        onClick={() => {
                          setFocusedEventId((current) => (current === event.id ? 'all' : event.id));
                          setHoveredSegment(null);
                        }}
                        title={isFocused ? 'Reset Ticket Mix to all events' : `Inspect Ticket Mix for ${event.title}`}
                        aria-label={isFocused ? `Clear Ticket Mix focus for ${event.title}` : `Inspect Ticket Mix for ${event.title}`}
                        className={cn(
                          'mr-3 hidden size-6 shrink-0 cursor-pointer place-items-center rounded border text-muted-foreground transition-colors xl:grid',
                          isFocused
                            ? 'border-cobalt/40 bg-cobalt/10 text-cobalt'
                            : 'border-transparent hover:border-cobalt/40 hover:bg-card hover:text-cobalt',
                        )}
                      >
                        <PieChart className="size-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>

            {/* Ticket Mix Panel */}
            <section className="overflow-hidden rounded-lg border bg-card">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold">Ticket Mix</h2>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Hover a slice or row to spotlight share.
                  </p>
                </div>

                <div
                  className="inline-flex items-center rounded-md border bg-paper-sunk/70 p-0.5"
                  role="group"
                  aria-label="Ticket mix dimension"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMixMode('tiers');
                      setHoveredSegment(null);
                    }}
                    aria-pressed={effectiveMixMode === 'tiers'}
                    className={cn(
                      'hover-pill cursor-pointer rounded-[5px] px-2 py-1 text-[11px] font-medium transition-colors',
                      effectiveMixMode === 'tiers'
                        ? 'border border-border/80 bg-card text-foreground shadow-2xs'
                        : 'border border-transparent text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Ticket Tiers
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMixMode('status');
                      setHoveredSegment(null);
                    }}
                    aria-pressed={effectiveMixMode === 'status'}
                    className={cn(
                      'hover-pill cursor-pointer rounded-[5px] px-2 py-1 text-[11px] font-medium transition-colors',
                      effectiveMixMode === 'status'
                        ? 'border border-border/80 bg-card text-foreground shadow-2xs'
                        : 'border border-transparent text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Status Mix
                  </button>
                </div>
              </header>

              {/* Scope selector: All filtered events OR By Event */}
              <div className="flex items-center justify-between gap-2 border-b bg-paper-sunk/30 px-4 py-2">
                <span className="font-mono text-[10px] tracking-[0.09em] text-muted-foreground uppercase">
                  Scope
                </span>
                <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
                  <div className="w-full max-w-[15rem]">
                    <Select
                      value={activeFocusedEvent ? activeFocusedEvent.id : 'all'}
                      onValueChange={(value) => {
                        setFocusedEventId(value);
                        setHoveredSegment(null);
                      }}
                    >
                      <SelectTrigger className="h-7 text-xs" aria-label="Filter ticket mix by event">
                        <SelectValue placeholder="All filtered events" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">
                          All {statusFilter === 'all' ? 'events' : `${statusFilter} events`} ({filteredEvents.length})
                        </SelectItem>
                        {rankedEvents.map((event) => (
                          <SelectItem key={event.id} value={event.id}>
                            {event.title}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {activeFocusedEvent && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7 shrink-0"
                      onClick={() => setFocusedEventId('all')}
                      aria-label="Clear event focus"
                    >
                      <X className="size-3.5" />
                    </Button>
                  )}
                </div>
              </div>

              <div className="p-4">
                {activeMixSegments.length === 0 ? (
                  <div className="rounded-md border border-dashed border-rule-strong/60 px-4 py-8 text-center text-xs text-muted-foreground">
                    No registration data recorded for this selection yet.
                  </div>
                ) : (
                  <>
                    {/* Spotlight readout */}
                    <div className="mb-2 flex items-baseline justify-between gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {spotlightSegment ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                            <span className={cn('inline-block size-2 rounded-full', spotlightSegment.dotClass)} />
                            {spotlightSegment.label}
                          </span>
                        ) : (
                          <span>
                            {effectiveMixMode === 'tiers' ? 'Tier distribution' : 'Status distribution'}
                          </span>
                        )}
                      </span>
                      <span className="num font-mono text-xs font-medium text-foreground">
                        {spotlightSegment
                          ? `${spotlightSegment.count.toLocaleString()} (${formatPct(spotlightSegment.share)})`
                          : `${activeMixTotal.toLocaleString()} total`}
                      </span>
                    </div>

                    {/* Top Proportional Stacked Bar */}
                    <div
                      className="flex h-3 w-full gap-[2px] overflow-hidden rounded-[3px] bg-paper-sunk p-[1px] ring-1 ring-border/70"
                      role="img"
                      aria-label={`Proportional ${effectiveMixMode === 'tiers' ? 'ticket tier' : 'registration status'} breakdown`}
                      onMouseLeave={() => setHoveredSegment(null)}
                    >
                      {activeMixSegments.map((segment) => {
                        const dimmed = hoveredSegment !== null && hoveredSegment !== segment.key;
                        return (
                          <button
                            key={segment.key}
                            type="button"
                            onMouseEnter={() => setHoveredSegment(segment.key)}
                            onFocus={() => setHoveredSegment(segment.key)}
                            onBlur={() => setHoveredSegment(null)}
                            style={{ width: `${Math.max(1.5, segment.share)}%` }}
                            title={`${segment.label}: ${segment.count} (${formatPct(segment.share)})`}
                            aria-label={`${segment.label}: ${segment.count} (${formatPct(segment.share)})`}
                            className={cn(
                              'h-full cursor-pointer rounded-[2px] transition-opacity duration-150 focus-visible:outline-none',
                              segment.barClass,
                              dimmed ? 'opacity-35' : 'opacity-100',
                            )}
                          />
                        );
                      })}
                    </div>

                    {/* Ranked Mix Leaderboard Rows */}
                    <ul
                      className="mt-4 divide-y divide-border/75 border-t"
                      onMouseLeave={() => setHoveredSegment(null)}
                    >
                      {activeMixSegments.map((segment) => {
                        const dimmed = hoveredSegment !== null && hoveredSegment !== segment.key;
                        const active = hoveredSegment === segment.key;
                        return (
                          <li
                            key={segment.key}
                            onMouseEnter={() => setHoveredSegment(segment.key)}
                            onFocus={() => setHoveredSegment(segment.key)}
                            onBlur={() => setHoveredSegment(null)}
                            tabIndex={0}
                            className={cn(
                              'hover-row grid grid-cols-[minmax(0,9.5rem)_1fr_auto_3.25rem] items-center gap-2.5 px-2 py-2.5 text-xs transition-opacity duration-150 focus-visible:outline-none',
                              dimmed && 'opacity-40',
                              active && 'bg-accent/55',
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-2 font-medium text-foreground">
                              <span className={cn('size-2 shrink-0 rounded-full', segment.dotClass)} />
                              <span className="truncate">{segment.label}</span>
                            </span>

                            <span className="h-2 w-full overflow-hidden rounded-[2px] bg-paper-sunk">
                              <span
                                className={cn(
                                  'block h-full rounded-[2px] transition-[width] duration-300 ease-out',
                                  segment.barClass,
                                )}
                                style={{ width: `${Math.max(2, segment.share)}%` }}
                              />
                            </span>

                            <span className="num font-mono font-medium text-foreground">
                              {segment.count.toLocaleString()}
                            </span>

                            <span className="num text-right font-mono text-muted-foreground">
                              {formatPct(segment.share)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </div>
            </section>
          </div>

          {/* 4. Preserved Secondary Report Data — Financial & Category Breakdowns */}
          <section className="overflow-hidden rounded-lg border bg-card">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold">Budget &amp; Attendance Ledger</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Event-by-event commitment, turnout, and budget variance in monospace alignment.
                </p>
              </div>
              <span className="num font-mono text-xs text-muted-foreground">
                Variance:{' '}
                <strong className={cn('font-semibold', kpis.variance < 0 ? 'text-rose' : 'text-press')}>
                  {kpis.variance < 0 ? '−' : '+'}
                  {money(Math.abs(kpis.variance))}
                </strong>
              </span>
            </header>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-paper-sunk/30 font-mono text-[11px] uppercase">
                    <TableHead>Event</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Cap</TableHead>
                    <TableHead className="text-right">Reg</TableHead>
                    <TableHead className="text-right">Attended</TableHead>
                    <TableHead className="text-right">Turnout</TableHead>
                    <TableHead className="text-right">Budget</TableHead>
                    <TableHead className="text-right">Variance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rankedEvents.map((event) => {
                    const eventVariance = event.budgetPlanned - event.budgetActual;
                    return (
                      <TableRow key={event.id} className="transition-colors hover:bg-accent/50">
                        <TableCell>
                          <Link
                            to={`/app/events/${event.id}`}
                            className="font-medium text-foreground hover:text-cobalt hover:underline"
                          >
                            {event.title}
                          </Link>
                          <div className="text-xs text-muted-foreground capitalize">
                            {event.category} · {statusLabel[event.status] ?? event.status}
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {dateShort(event.starts_at)}
                        </TableCell>
                        <TableCell className="num text-right font-mono text-xs">{event.capacity}</TableCell>
                        <TableCell className="num text-right font-mono text-xs">{event.registered}</TableCell>
                        <TableCell className="num text-right font-mono text-xs">{event.checkedIn}</TableCell>
                        <TableCell
                          className={cn(
                            'num text-right font-mono text-xs font-medium',
                            event.checkinRate >= 80
                              ? 'text-press'
                              : event.checkinRate >= 50
                                ? 'text-apricot'
                                : 'text-muted-foreground',
                          )}
                        >
                          {formatPct(event.checkinRate, 0)}
                        </TableCell>
                        <TableCell className="num text-right font-mono text-xs">
                          <div>{money(event.budgetActual)}</div>
                          <div className="text-[11px] text-muted-foreground">of {money(event.budgetPlanned)}</div>
                        </TableCell>
                        <TableCell
                          className={cn(
                            'num text-right font-mono text-xs font-medium',
                            eventVariance < 0 ? 'text-rose' : 'text-press',
                          )}
                        >
                          {eventVariance < 0 ? '−' : '+'}
                          {money(Math.abs(eventVariance))}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                <TableFooter>
                  <TableRow className="font-mono text-xs">
                    <TableCell colSpan={2} className="font-semibold">
                      Total ({rankedEvents.length})
                    </TableCell>
                    <TableCell className="num text-right">{kpis.capacity}</TableCell>
                    <TableCell className="num text-right">{kpis.registered}</TableCell>
                    <TableCell className="num text-right">{kpis.checkedIn}</TableCell>
                    <TableCell className="num text-right">{formatPct(kpis.checkinRate, 0)}</TableCell>
                    <TableCell className="num text-right">{money(kpis.actual)}</TableCell>
                    <TableCell
                      className={cn('num text-right font-semibold', kpis.variance < 0 ? 'text-rose' : 'text-press')}
                    >
                      {kpis.variance < 0 ? '−' : '+'}
                      {money(Math.abs(kpis.variance))}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          </section>

          {/* Category Performance Rail */}
          <section className="overflow-hidden rounded-lg border bg-card">
            <header className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="text-sm font-semibold">Registrations by Category</h2>
              <span className="font-mono text-[11px] text-muted-foreground">
                {categoryBreakdown.length} categor{categoryBreakdown.length === 1 ? 'y' : 'ies'}
              </span>
            </header>
            <ul className="divide-y divide-border/75">
              {categoryBreakdown.map((item) => {
                const catCheckinPct = item.registrations > 0 ? (item.checkedIn / item.registrations) * 100 : 0;
                return (
                  <li
                    key={item.category}
                    className="hover-row grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-4 px-4 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium capitalize text-foreground">{item.category}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">
                        {item.events} event{item.events === 1 ? '' : 's'}
                      </div>
                    </div>
                    <div className="relative h-2 overflow-hidden rounded-[2px] bg-paper-sunk">
                      {item.registrations > 0 && (
                        <span
                          className="absolute inset-y-0 left-0 rounded-[2px] bg-cobalt/40 transition-[width] duration-300"
                          style={{ width: `${Math.max(2, item.share)}%` }}
                        />
                      )}
                      {item.checkedIn > 0 && (
                        <span
                          className="absolute inset-y-0 left-0 rounded-[2px] bg-press transition-[width] duration-300"
                          style={{
                            width: `${Math.max(1.5, (item.share * catCheckinPct) / 100)}%`,
                          }}
                        />
                      )}
                    </div>
                    <div className="num text-right font-mono">
                      <span className="font-medium text-foreground">{item.registrations}</span>
                      <span className="ml-1.5 text-[11px] text-muted-foreground">
                        ({item.checkedIn} in)
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 font-mono text-[11px] text-muted-foreground">
        <span>
          {totals.events ?? allEvents.length} total events · {totals.registrations ?? kpis.registered} registrations ·{' '}
          {totals.budget_paid ? money(totals.budget_paid) : '₱0'} paid out
        </span>
        <span>Live Postgres telemetry</span>
      </footer>
    </div>
  );
}
