import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  ExternalLink,
  Flame,
  MapPin,
  Plus,
  RefreshCw,
  ScanLine,
  TrendingUp,
  Users,
} from 'lucide-react';

import { AssistantMascot } from '@/components/assistant-mascot.jsx';
import { OverviewChart } from '@/components/overview-chart.jsx';
import { Empty, PageHeader } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { compact, daysUntil, money, range, relative, statusLabel, statusTone, stubDate } from '@/lib/format';
import { useAnalyticsStream, useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

function DashboardSkeleton() {
  return (
    <div className="grid gap-6" aria-busy="true" aria-live="polite">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="h-32 animate-pulse rounded-lg border border-border/70 bg-card/70"
            style={{ animationDelay: `${index * 60}ms` }}
          />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="h-[390px] animate-pulse rounded-lg border border-border/70 bg-card/70 lg:col-span-8" />
        <div className="grid gap-4 lg:col-span-4">
          <div className="h-44 animate-pulse rounded-lg border border-border/70 bg-card/70" />
          <div className="h-48 animate-pulse rounded-lg border border-border/70 bg-card/70" />
        </div>
      </div>
      <div className="h-48 animate-pulse rounded-lg border border-border/70 bg-card/70" />
      <span className="sr-only">Loading dashboard analytics</span>
    </div>
  );
}

function buildSmartAlerts(events, actionItems) {
  const alerts = [];
  const seen = new Set();

  const pushAlert = (alert) => {
    const key = `${alert.kind}-${alert.eventId}`;
    if (seen.has(key)) return;
    seen.add(key);
    alerts.push(alert);
  };

  // 1. Live or upcoming events with active waitlists or >= 85% capacity
  for (const event of events) {
    if (!['published', 'live'].includes(event.status)) continue;
    const isCurrent = new Date(event.ends_at).getTime() > Date.now() - 86400000;
    if (!isCurrent) continue;
    const fill = event.capacity > 0 ? Math.round((event.registered / event.capacity) * 100) : 0;

    if (event.waitlisted > 0) {
      pushAlert({
        priority: 1,
        kind: 'waitlist',
        eventId: event.id,
        title: event.title,
        summary: `${event.waitlisted} guest${event.waitlisted === 1 ? '' : 's'} waiting · ${fill}% full`,
        badge: 'Waitlist',
        tone: 'apricot',
        icon: Users,
        to: `/app/events/${event.id}?tab=attendees`,
      });
    } else if (fill >= 85) {
      pushAlert({
        priority: 2,
        kind: 'near-full',
        eventId: event.id,
        title: event.title,
        summary: `${fill}% capacity filled (${event.registered}/${event.capacity} seats)`,
        badge: 'Near capacity',
        tone: 'rose',
        icon: Flame,
        to: `/app/events/${event.id}?tab=attendees`,
      });
    }
  }

  // 2. Over-budget events
  for (const event of events) {
    if (event.budget_actual > event.budget_planned && event.budget_planned > 0) {
      const over = event.budget_actual - event.budget_planned;
      pushAlert({
        priority: 2,
        kind: 'over-budget',
        eventId: event.id,
        title: event.title,
        summary: `${money(over)} over planned budget (${money(event.budget_actual)} committed)`,
        badge: 'Over budget',
        tone: 'rose',
        icon: CircleDollarSign,
        to: `/app/events/${event.id}?tab=budget`,
      });
    }
  }

  // 3. Server-computed operational queue items (unpaid invoices, drafts, missing venues, venue capacity)
  for (const item of actionItems) {
    if (item.kind === 'unpaid') {
      pushAlert({
        priority: 3,
        kind: 'unpaid',
        eventId: item.event_id,
        title: item.title,
        summary: `${item.item_count} open invoice${item.item_count === 1 ? '' : 's'} · ${money(item.amount_cents)} due`,
        badge: 'Unpaid',
        tone: 'apricot',
        icon: CircleDollarSign,
        to: `/app/events/${item.event_id}?tab=budget`,
      });
    } else if (item.kind === 'draft') {
      pushAlert({
        priority: 4,
        kind: 'draft',
        eventId: item.event_id,
        title: item.title,
        summary: 'Draft event — publish to open public RSVP',
        badge: 'Draft',
        tone: 'muted',
        icon: CalendarDays,
        to: `/app/events/${item.event_id}`,
      });
    } else if (item.kind === 'venue') {
      pushAlert({
        priority: 4,
        kind: 'venue',
        eventId: item.event_id,
        title: item.title,
        summary: 'Assign a venue before event day',
        badge: 'Venue TBD',
        tone: 'apricot',
        icon: MapPin,
        to: `/app/events/${item.event_id}`,
      });
    } else if (item.kind === 'capacity') {
      pushAlert({
        priority: 3,
        kind: 'capacity',
        eventId: item.event_id,
        title: item.title,
        summary: 'Event capacity exceeds venue room limit',
        badge: 'Room limit',
        tone: 'rose',
        icon: AlertTriangle,
        to: `/app/events/${item.event_id}`,
      });
    }
  }

  return alerts.sort((a, b) => a.priority - b.priority).slice(0, 4);
}

const ALERT_ICON_TONE = {
  rose: 'bg-rose/12 text-rose',
  apricot: 'bg-apricot/12 text-apricot',
  muted: 'bg-muted text-muted-foreground',
};

export default function DashboardPage() {
  const initial = useApi('/api/analytics');
  const [snapshot, setSnapshot] = useState(null);

  useEffect(() => {
    if (initial.data) setSnapshot(initial.data);
  }, [initial.data]);

  const connected = useAnalyticsStream({ onSnapshot: setSnapshot });

  const events = useMemo(() => snapshot?.events ?? [], [snapshot]);
  const upcoming = useMemo(() => snapshot?.upcoming ?? [], [snapshot]);
  const actionItems = useMemo(() => snapshot?.actionItems ?? [], [snapshot]);
  const smartAlerts = useMemo(() => buildSmartAlerts(events, actionItems), [events, actionItems]);

  if (initial.loading && !snapshot) {
    return (
      <div className="reveal">
        <PageHeader title="Overview" description="Executive pulse across registrations, check-ins, and budgets." />
        <DashboardSkeleton />
      </div>
    );
  }

  if (initial.error && !snapshot) {
    return (
      <div className="reveal">
        <PageHeader title="Overview" description="Executive pulse across registrations, check-ins, and budgets." />
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/8 px-4 py-3 text-sm text-destructive">
          <span>{initial.error.message ?? 'Could not load dashboard analytics.'}</span>
          <Button size="sm" variant="outline" onClick={initial.reload}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        </div>
      </div>
    );
  }

  if (!snapshot) return null;

  const { totals, activity } = snapshot;
  const live = upcoming.find((event) => event.status === 'live');
  const nextUpcoming = upcoming.find((event) => event.status !== 'live') ?? upcoming[0] ?? null;
  const recent = (activity ?? []).slice(0, 5);

  const totalCapacity = totals.capacity ?? events.reduce((sum, event) => sum + (event.capacity ?? 0), 0);
  const confirmedCount = totals.confirmed ?? Math.max(0, totals.registrations - totals.waitlisted);
  const fillPercent = totalCapacity > 0 ? Math.round((confirmedCount / totalCapacity) * 100) : 0;
  const checkinRate = totals.checkinRate ?? 0;
  const budgetPct =
    totals.budget_planned > 0
      ? Math.round((totals.budget_actual / totals.budget_planned) * 100)
      : totals.budget_actual > 0
        ? 100
        : 0;
  const budgetTone = budgetPct > 100 ? 'rose' : budgetPct >= 85 ? 'apricot' : 'press';

  const draftCount = totals.draft ?? events.filter((e) => e.status === 'draft').length;
  const completedCount = totals.completed ?? events.filter((e) => e.status === 'completed').length;
  const nextDays = nextUpcoming ? daysUntil(nextUpcoming.starts_at) : null;

  const pulseSummary = nextUpcoming
    ? `${totals.published} active event${totals.published === 1 ? '' : 's'} · Next up: ${nextUpcoming.title} (${
        nextDays <= 0 ? 'today' : nextDays === 1 ? 'tomorrow' : `in ${nextDays}d`
      })`
    : `${totals.events} event${totals.events === 1 ? '' : 's'} in the workspace`;

  return (
    <div className="reveal">
      <PageHeader
        title="Overview"
        description={pulseSummary}
        meta={
          <>
            <span className="flex items-center gap-1.5">
              <span className={connected ? 'pulse-dot' : 'size-1.5 rounded-full bg-muted-foreground'} />
              {connected ? 'Live stream connected' : 'Reconnecting…'}
            </span>
            <span aria-hidden>·</span>
            <span>Updated {relative(snapshot.generatedAt)}</span>
          </>
        }
      >
        <Button asChild variant="outline" size="sm" className="group hover-pill">
          <Link to="/app/assistant">
            <AssistantMascot size={20} interactive={false} />
            Ask Evie
          </Link>
        </Button>
        <Button asChild variant="outline" size="sm" className="group hover-pill">
          <Link to="/app/desk">
            <ScanLine className="transition-transform duration-200 group-hover:scale-105" /> Check-in Desk
          </Link>
        </Button>
        <Button asChild size="sm" className="group">
          <Link to="/app/events">
            <Plus className="transition-transform duration-200 group-hover:scale-105" /> Create Event
          </Link>
        </Button>
      </PageHeader>

      {totals.events === 0 ? (
        <Empty
          title="Your command center is ready"
          body="Create your first event to unlock live capacity charts, QR door check-ins, waitlist automation, and budget tracking."
          action={
            <Button asChild size="sm">
              <Link to="/app/events">
                <Plus /> Create your first event
              </Link>
            </Button>
          }
        />
      ) : (
        <>
          {live && (
            <div className="group hover-card mb-5 flex flex-wrap items-center gap-x-6 gap-y-3 overflow-hidden rounded-lg border border-rail-rule bg-rail px-5 py-3.5 text-sidebar-foreground">
              <span className="flex items-center gap-2 text-[11px] tracking-[0.1em] text-sidebar-foreground/60">
                <span className="pulse-dot" /> LIVE NOW
              </span>
              <Link
                to={`/app/events/${live.id}`}
                className="font-display text-base font-semibold transition-colors hover:text-rose"
              >
                {live.title}
              </Link>
              <div className="flex items-baseline gap-1.5">
                <span className="num font-display text-xl leading-none font-semibold">{live.checked_in}</span>
                <span className="text-xs text-sidebar-foreground/55">checked in of {live.registered}</span>
              </div>
              <div
                className="hidden max-w-44 flex-1 sm:block"
                title={`${live.checked_in} checked in of ${live.registered} registered (${
                  live.registered ? Math.round((live.checked_in / live.registered) * 100) : 0
                }%)`}
              >
                <Progress
                  value={live.checked_in}
                  max={Math.max(live.registered, 1)}
                  tone="rose"
                  className="bg-sidebar-accent"
                />
              </div>
              <Button asChild size="sm" variant="secondary" className="group/cta ml-auto">
                <Link to={`/app/events/${live.id}?tab=door`}>
                  Open door desk
                  <ArrowRight className="transition-transform duration-180 group-hover/cta:translate-x-0.5" />
                </Link>
              </Button>
            </div>
          )}

          {/* 4 Enriched KPI Stat Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Link
              to="/app/attendees"
              title={`${totals.registrations.toLocaleString()} active registrations (${confirmedCount.toLocaleString()} confirmed of ${totalCapacity.toLocaleString()} total capacity)`}
              className="group hover-card flex flex-col justify-between rounded-lg border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Total Registrations</span>
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-cobalt/10 text-cobalt transition-transform duration-200 group-hover:scale-[1.06]">
                  <Users className="size-3.5" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="num font-display text-2xl leading-none font-semibold">
                  {compact(totals.registrations)}
                </span>
                <Badge variant={fillPercent >= 85 ? 'rose' : 'primary'} className="hover-pill text-[10px]">
                  {fillPercent}% capacity
                </Badge>
              </div>
              <div className="mt-3">
                <Progress value={fillPercent} max={100} tone={fillPercent >= 90 ? 'rose' : 'primary'} />
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span className="num">
                    {confirmedCount.toLocaleString()} / {totalCapacity.toLocaleString()} seats
                  </span>
                  {totals.waitlisted > 0 ? (
                    <span className="num font-medium text-apricot">{totals.waitlisted} waitlisted</span>
                  ) : (
                    <ArrowRight className="size-3 opacity-0 transition-all duration-180 group-hover:translate-x-0.5 group-hover:opacity-75" />
                  )}
                </div>
              </div>
            </Link>

            <Link
              to="/app/desk"
              title={`${totals.checked_in.toLocaleString()} checked in out of ${totals.registrations.toLocaleString()} registered (${checkinRate}%)`}
              className="group hover-card flex flex-col justify-between rounded-lg border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Check-In Rate</span>
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-press/10 text-press transition-transform duration-200 group-hover:scale-[1.06]">
                  <ScanLine className="size-3.5" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="num font-display text-2xl leading-none font-semibold">{checkinRate}%</span>
                <span className="num text-xs text-muted-foreground">
                  {totals.checked_in.toLocaleString()} / {totals.registrations.toLocaleString()}
                </span>
              </div>
              <div className="mt-3">
                <Progress value={checkinRate} max={100} tone="press" />
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Through the door</span>
                  <ArrowRight className="size-3 opacity-0 transition-all duration-180 group-hover:translate-x-0.5 group-hover:opacity-75" />
                </div>
              </div>
            </Link>

            <Link
              to="/app/events"
              title={`${totals.events} total events: ${totals.published} active, ${draftCount} draft, ${completedCount} completed`}
              className="group hover-card flex flex-col justify-between rounded-lg border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Active Events</span>
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-rose/12 text-rose transition-transform duration-200 group-hover:scale-[1.06]">
                  <CalendarDays className="size-3.5" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="num font-display text-2xl leading-none font-semibold">{totals.events}</span>
                <span className="text-xs text-muted-foreground">total scheduled</span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1">
                <Badge variant="primary" className="text-[10px]">
                  {totals.published} Published
                </Badge>
                <Badge variant="muted" className="text-[10px]">
                  {draftCount} Draft
                </Badge>
                <Badge variant="press" className="text-[10px]">
                  {completedCount} Done
                </Badge>
              </div>
            </Link>

            <Link
              to="/app/reports"
              title={`${money(totals.budget_actual)} spent of ${money(totals.budget_planned)} planned (${budgetPct}%)`}
              className="group hover-card flex flex-col justify-between rounded-lg border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Budget Overview</span>
                <span
                  className={cn(
                    'grid size-7 shrink-0 place-items-center rounded-md transition-transform duration-200 group-hover:scale-[1.06]',
                    budgetPct > 100
                      ? 'bg-rose/12 text-rose'
                      : budgetPct >= 85
                        ? 'bg-apricot/12 text-apricot'
                        : 'bg-press/10 text-press',
                  )}
                >
                  <CircleDollarSign className="size-3.5" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="num font-display text-2xl leading-none font-semibold">
                  {money(totals.budget_actual)}
                </span>
                <span className="num text-xs text-muted-foreground">of {money(totals.budget_planned)}</span>
              </div>
              <div className="mt-3">
                <Progress value={budgetPct} max={100} tone={budgetTone} />
                <div className="mt-1.5 flex items-center justify-between text-[11px]">
                  <span className={cn('num', totals.budgetVariance < 0 ? 'font-medium text-rose' : 'text-muted-foreground')}>
                    {totals.budgetVariance >= 0
                      ? `${money(totals.budgetVariance)} remaining`
                      : `${money(Math.abs(totals.budgetVariance))} over plan`}
                  </span>
                  <span className="num text-muted-foreground">{budgetPct}%</span>
                </div>
              </div>
            </Link>
          </div>

          {/* Main Analytics Row: 8-col Interactive Chart + 4-col Operational Companion */}
          <div className="mt-6 grid items-start gap-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-8">
              <OverviewChart events={events} />
            </div>

            <div className="grid min-w-0 gap-5 lg:col-span-4">
              {/* Attendance Funnel Summary */}
              <section className="rounded-lg border bg-card p-4 transition-colors duration-200 hover:border-primary/25">
                <header className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold">Attendance funnel</h2>
                    <p className="text-xs text-muted-foreground">Capacity to door conversion</p>
                  </div>
                  {totals.waitlisted > 0 && (
                    <Badge variant="apricot" className="hover-pill">
                      +{totals.waitlisted} waitlisted
                    </Badge>
                  )}
                </header>

                <div className="mt-4 grid gap-3.5">
                  <div className="group" title={`${totalCapacity.toLocaleString()} total available seats`}>
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="font-medium text-foreground">Total capacity</span>
                      <span className="num text-muted-foreground">{totalCapacity.toLocaleString()} seats</span>
                    </div>
                    <Progress value={totalCapacity > 0 ? 100 : 0} max={100} tone="primary" className="mt-1.5 opacity-35" />
                  </div>

                  <div
                    className="group"
                    title={`${confirmedCount.toLocaleString()} confirmed seats (${fillPercent}% of total capacity)`}
                  >
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="font-medium text-foreground">Confirmed RSVPs</span>
                      <span className="num text-cobalt">
                        {confirmedCount.toLocaleString()} <span className="text-muted-foreground">({fillPercent}%)</span>
                      </span>
                    </div>
                    <Progress value={fillPercent} max={100} tone="primary" className="mt-1.5" />
                  </div>

                  <div
                    className="group"
                    title={`${totals.checked_in.toLocaleString()} checked in (${checkinRate}% of registered guests)`}
                  >
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="font-medium text-foreground">Checked-In at door</span>
                      <span className="num text-press">
                        {totals.checked_in.toLocaleString()}{' '}
                        <span className="text-muted-foreground">({checkinRate}% show-up)</span>
                      </span>
                    </div>
                    <Progress value={checkinRate} max={100} tone="press" className="mt-1.5" />
                  </div>
                </div>
              </section>

              {/* Needs Attention Smart Ops Feed */}
              <section className="overflow-hidden rounded-lg border bg-card transition-colors duration-200 hover:border-primary/25">
                <header className="flex items-center justify-between border-b px-4 py-3">
                  <div>
                    <h2 className="text-sm font-semibold">Needs attention</h2>
                    <p className="text-xs text-muted-foreground">Live operational priorities</p>
                  </div>
                  <Badge variant={smartAlerts.length ? 'apricot' : 'press'} className="hover-pill">
                    {smartAlerts.length ? `${smartAlerts.length} active` : 'On track'}
                  </Badge>
                </header>

                {smartAlerts.length === 0 ? (
                  <div className="flex items-center gap-3 px-4 py-5 text-sm">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-press/10 text-press">
                      <CheckCircle2 className="size-4" />
                    </span>
                    <div>
                      <p className="font-medium text-foreground">All systems on track</p>
                      <p className="text-xs text-muted-foreground">
                        No capacity bottlenecks, unpaid invoices, or unpublished drafts right now.
                      </p>
                    </div>
                  </div>
                ) : (
                  <ul className="divide-y">
                    {smartAlerts.map((alert) => {
                      const Icon = alert.icon;
                      return (
                        <li key={`${alert.kind}-${alert.eventId}`}>
                          <Link to={alert.to} className="group hover-row flex items-center gap-3 px-4 py-2.5">
                            <span
                              className={cn(
                                'grid size-7 shrink-0 place-items-center rounded-md transition-transform duration-200 group-hover:scale-[1.06]',
                                ALERT_ICON_TONE[alert.tone] ?? ALERT_ICON_TONE.apricot,
                              )}
                            >
                              <Icon className="size-3.5" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium transition-colors group-hover:text-cobalt">
                                {alert.title}
                              </span>
                              <span className="block truncate text-xs text-muted-foreground">{alert.summary}</span>
                            </span>
                            <ArrowRight className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-180 group-hover:translate-x-0.5 group-hover:text-cobalt" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          </div>

          {/* Bottom Row: Upcoming Events Snapshot (8 cols) + Live Door Feed (4 cols) */}
          <div className="mt-6 grid items-start gap-6 lg:grid-cols-12">
            <section className="min-w-0 overflow-hidden rounded-lg border bg-card transition-colors duration-200 hover:border-primary/25 lg:col-span-8">
              <header className="flex items-center justify-between border-b px-4 py-3 sm:px-5">
                <div>
                  <h2 className="text-sm font-semibold">Upcoming events snapshot</h2>
                  <p className="text-xs text-muted-foreground">
                    Dual bar shows room fill (cobalt) overlaid with checked-in attendance (green).
                  </p>
                </div>
                <Link
                  to="/app/events"
                  className="group inline-flex items-center gap-1 text-xs font-medium text-cobalt hover:underline"
                >
                  All events
                  <ArrowRight className="size-3 transition-transform duration-180 group-hover:translate-x-0.5" />
                </Link>
              </header>

              {upcoming.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                  No upcoming published events.{' '}
                  <Link to="/app/events" className="font-medium text-cobalt hover:underline">
                    Publish a draft or create a new event
                  </Link>
                  .
                </div>
              ) : (
                <ul className="divide-y">
                  {upcoming.map((event) => {
                    const { day, month } = stubDate(event.starts_at);
                    const cap = Math.max(event.capacity, 1);
                    const regPct = Math.min(100, Math.round((event.registered / cap) * 100));
                    const inPct = Math.min(regPct, Math.round((event.checked_in / cap) * 100));
                    const hasPublicLink = Boolean(
                      event.slug && ['published', 'live', 'completed'].includes(event.status),
                    );

                    return (
                      <li
                        key={event.id}
                        className="group hover-row flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3 sm:flex-nowrap sm:px-5"
                      >
                        <div className="w-10 shrink-0 rounded-md bg-paper-sunk/60 py-1 text-center transition-colors group-hover:bg-card">
                          <div className="font-display text-base leading-none font-semibold">{day}</div>
                          <div className="mt-0.5 text-[10px] tracking-[0.12em] text-muted-foreground">{month}</div>
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/app/events/${event.id}`}
                              className="truncate text-sm font-semibold transition-colors group-hover:text-cobalt"
                            >
                              {event.title}
                            </Link>
                            <Badge variant={statusTone[event.status] ?? 'muted'} className="text-[10px]">
                              {statusLabel[event.status] ?? event.status}
                            </Badge>
                            {event.waitlisted > 0 && (
                              <Badge variant="apricot" className="text-[10px]">
                                +{event.waitlisted} wait
                              </Badge>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {event.venue_name ?? 'Venue TBD'} · {range(event.starts_at, event.ends_at)}
                          </p>
                        </div>

                        {/* Dual mini progress bar: Registered + Checked-In overlay */}
                        <div
                          className="w-full sm:w-40"
                          title={`Registered: ${event.registered}/${event.capacity} (${regPct}%) · Checked in: ${event.checked_in}`}
                        >
                          <div className="flex items-baseline justify-between text-[11px]">
                            <span className="num text-muted-foreground">
                              {event.registered}/{event.capacity}
                            </span>
                            <span className="num font-medium text-press">{event.checked_in} in</span>
                          </div>
                          <div className="progress-track relative mt-1.5 h-2 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className="progress-fill absolute inset-y-0 left-0 rounded-full bg-cobalt/45"
                              style={{ width: `${regPct}%` }}
                            />
                            <div
                              className="progress-fill absolute inset-y-0 left-0 rounded-full bg-press"
                              style={{ width: `${inPct}%` }}
                            />
                          </div>
                        </div>

                        <div className="hover-reveal flex shrink-0 items-center gap-1">
                          <Link
                            to={`/app/events/${event.id}?tab=door`}
                            className="hover-pill inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-[11px] font-medium text-muted-foreground hover:border-border hover:bg-card hover:text-foreground"
                          >
                            <ScanLine className="size-3" /> Desk
                          </Link>
                          {hasPublicLink && (
                            <a
                              href={`/invite/${encodeURIComponent(event.slug)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="hover-pill inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-[11px] font-medium text-muted-foreground hover:border-border hover:bg-card hover:text-foreground"
                            >
                              <ExternalLink className="size-3" /> Public
                            </a>
                          )}
                          <Link
                            to={`/app/events/${event.id}`}
                            className="group/manage hover-pill inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-[11px] font-medium text-cobalt hover:border-cobalt/25 hover:bg-cobalt/8"
                          >
                            Manage
                            <ArrowRight className="size-3 transition-transform duration-180 group-hover/manage:translate-x-0.5" />
                          </Link>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Live Door Activity Feed */}
            <section className="min-w-0 overflow-hidden rounded-lg border bg-card transition-colors duration-200 hover:border-primary/25 lg:col-span-4">
              <header className="flex items-center justify-between border-b px-4 py-3">
                <h2 className="text-sm font-semibold">At the door</h2>
                <Badge variant={connected ? 'rose' : 'muted'} className="hover-pill">
                  {connected ? 'live' : 'paused'}
                </Badge>
              </header>
              <ul className="divide-y">
                {recent.length === 0 && (
                  <li className="px-4 py-8 text-center text-sm text-muted-foreground">No scans yet.</li>
                )}
                {recent.map((entry) => (
                  <li key={entry.id}>
                    <Link
                      to={`/app/events/${entry.event_id}?tab=door`}
                      className="group hover-row flex items-center gap-3 px-4 py-2.5"
                    >
                      <span
                        className={
                          entry.action === 'check_in'
                            ? 'grid size-7 shrink-0 place-items-center rounded-full bg-press/10 text-press transition-transform duration-200 group-hover:scale-[1.06]'
                            : 'grid size-7 shrink-0 place-items-center rounded-full bg-apricot/12 text-apricot transition-transform duration-200 group-hover:scale-[1.06]'
                        }
                      >
                        <ScanLine className="size-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium transition-colors group-hover:text-cobalt">
                          {entry.attendee_name}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">{entry.event_title}</span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">{relative(entry.created_at)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="hairline px-4 py-2.5">
                <Link to="/app/reports" className="group inline-flex items-center gap-1.5 text-xs text-cobalt hover:underline">
                  <TrendingUp className="size-3.5 transition-transform duration-180 group-hover:translate-x-0.5" />
                  See full attendance reports
                </Link>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
