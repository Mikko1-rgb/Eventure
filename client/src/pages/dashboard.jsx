import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CalendarDays, CircleDollarSign, MapPin, Plus, ScanLine, TrendingUp, Users } from 'lucide-react';

import {
  BarList,
  BudgetMeter,
  Empty,
  ErrorNote,
  EventTicket,
  PageHeader,
  PageLoading,
  StatBand,
  TrendChart,
} from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { useApi, useAnalyticsStream } from '@/lib/hooks';
import { compact, money, relative } from '@/lib/format';

const ACTION_TYPES = {
  waitlist: { label: 'Waitlist', icon: Users, tab: 'attendees' },
  unpaid: { label: 'Unpaid invoices', icon: CircleDollarSign, tab: 'budget' },
  draft: { label: 'Draft event', icon: CalendarDays, tab: null },
  venue: { label: 'Venue needed', icon: MapPin, tab: null },
  capacity: { label: 'Venue capacity', icon: AlertTriangle, tab: null },
};

function actionSummary(item) {
  if (item.kind === 'waitlist') {
    return `${item.item_count} guest${item.item_count === 1 ? '' : 's'} waiting for a seat`;
  }
  if (item.kind === 'unpaid') {
    return `${item.item_count} open invoice${item.item_count === 1 ? '' : 's'} · ${money(item.amount_cents)} due`;
  }
  if (item.kind === 'draft') return 'Not visible to guests yet';
  if (item.kind === 'venue') return 'Choose a venue before event day';
  return 'Event capacity exceeds the venue limit';
}

export default function DashboardPage() {
  const initial = useApi('/api/analytics');
  const [snapshot, setSnapshot] = useState(null);

  useEffect(() => {
    if (initial.data) setSnapshot(initial.data);
  }, [initial.data]);

  // Every scan triggers a fresh snapshot on the server, so the connection alone
  // keeps the door feed current. No second source of truth to reconcile.
  const connected = useAnalyticsStream({ onSnapshot: setSnapshot });

  if (initial.loading && !snapshot) {
    return (
      <>
        <PageHeader title="Overview" description="Everything on the floor, updating as it happens." />
        <PageLoading rows={4} />
      </>
    );
  }

  if (initial.error) {
    return (
      <>
        <PageHeader title="Overview" />
        <ErrorNote error={initial.error} />
      </>
    );
  }

  if (!snapshot) return null;

  const { totals, trend, categories, budgetByEvent, upcoming, activity } = snapshot;
  const actionItems = snapshot.actionItems ?? [];
  const actionTotal = actionItems[0]?.total_count ?? 0;
  const live = upcoming.find((event) => event.status === 'live');
  const recent = activity.slice(0, 6);

  return (
    <div className="reveal">
      <PageHeader
        title="Overview"
        description="Everything on the floor, updating as it happens."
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
          <Link to="/app/desk">
            <ScanLine className="transition-transform duration-200 group-hover:scale-105" /> Open door desk
          </Link>
        </Button>
        <Button asChild size="sm" className="group">
          <Link to="/app/events">
            <Plus className="transition-transform duration-200 group-hover:scale-105" /> New event
          </Link>
        </Button>
      </PageHeader>

      {live && (
        <div className="group hover-card mb-6 flex flex-wrap items-center gap-x-7 gap-y-3 overflow-hidden rounded-lg border border-rail-rule bg-rail px-5 py-4 text-sidebar-foreground">
          <span className="flex items-center gap-2 text-[11px] tracking-[0.1em] text-sidebar-foreground/55">
            <span className="pulse-dot" /> LIVE NOW
          </span>
          <Link to={`/app/events/${live.id}`} className="font-display text-lg font-semibold transition-colors hover:text-rose">
            {live.title}
          </Link>
          <div className="flex items-baseline gap-1.5">
            <span className="num font-display text-2xl leading-none font-semibold">{live.checked_in}</span>
            <span className="text-xs text-sidebar-foreground/50">checked in of {live.registered}</span>
          </div>
          <div
            className="hidden max-w-40 flex-1 sm:block"
            title={`${live.checked_in} checked in of ${live.registered} registered (${live.registered ? Math.round((live.checked_in / live.registered) * 100) : 0}%)`}
          >
            <Progress
              value={live.checked_in}
              max={Math.max(live.registered, 1)}
              tone="rose"
              className="bg-sidebar-accent"
            />
          </div>
          <Button asChild size="sm" variant="secondary" className="group/cta ml-auto">
            <Link to="/app/desk">
              Scan a ticket
              <ArrowRight className="transition-transform duration-180 group-hover/cta:translate-x-0.5" />
            </Link>
          </Button>
        </div>
      )}

      <StatBand
        stats={[
          {
            label: 'Registrations',
            value: compact(totals.registrations),
            note: `${totals.waitlisted} waiting for a seat`,
            icon: Users,
            tone: 'primary',
            href: '/app/attendees',
            tooltip: `${totals.registrations.toLocaleString()} active registrations (${totals.waitlisted} waitlisted)`,
          },
          {
            label: 'Checked in',
            value: compact(totals.checked_in),
            note: `${totals.checkinRate}% of everyone registered`,
            icon: ScanLine,
            tone: 'press',
            href: '/app/desk',
            tooltip: `${totals.checked_in.toLocaleString()} of ${totals.registrations.toLocaleString()} checked in (${totals.checkinRate}% turnout)`,
          },
          {
            label: 'Live and published',
            value: compact(totals.published),
            note: `${totals.events} events in total`,
            icon: CalendarDays,
            tone: 'rose',
            href: '/app/events',
            tooltip: `${totals.published} live or published out of ${totals.events} total events`,
          },
          {
            label: 'Budget committed',
            value: money(totals.budget_actual),
            note:
              totals.budgetVariance >= 0
                ? `${money(totals.budgetVariance)} left of plan`
                : `${money(Math.abs(totals.budgetVariance))} over plan`,
            icon: CircleDollarSign,
            tone: totals.budgetVariance < 0 ? 'rose' : 'apricot',
            href: '/app/reports',
            tooltip: `${money(totals.budget_actual)} committed vs ${money(totals.budget_planned)} planned`,
          },
        ]}
      />

      <section className="mt-6 overflow-hidden rounded-lg border bg-card">
        <header className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Needs your attention</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">The next few things to keep your events on track.</p>
          </div>
          <Badge variant={actionTotal ? 'apricot' : 'press'} className="hover-pill">
            {actionTotal ? `${actionTotal} open` : 'All clear'}
          </Badge>
        </header>
        {actionTotal === 0 ? (
          <p className="px-4 py-5 text-sm text-muted-foreground">No urgent event, venue, or payment issues right now.</p>
        ) : (
          <>
            <ul className="divide-y">
              {actionItems.map((item) => {
                const action = ACTION_TYPES[item.kind];
                const Icon = action.icon;
                const tab = action.tab ? `?tab=${action.tab}` : '';
                return (
                  <li key={`${item.kind}-${item.event_id}`}>
                    <Link
                      to={`/app/events/${item.event_id}${tab}`}
                      className="group hover-row flex items-center gap-3 px-4 py-3"
                    >
                      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-apricot/10 text-apricot transition-transform duration-200 group-hover:scale-[1.06]">
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium transition-colors group-hover:text-cobalt">
                          {item.title}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">{actionSummary(item)}</span>
                      </span>
                      <Badge variant="outline" className="hover-pill hidden sm:inline-flex">
                        {action.label}
                      </Badge>
                      <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform duration-180 group-hover:translate-x-0.5 group-hover:text-cobalt" />
                    </Link>
                  </li>
                );
              })}
            </ul>
            {actionTotal > actionItems.length && (
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                Showing the highest-priority {actionItems.length} of {actionTotal} open items.
              </p>
            )}
          </>
        )}
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.55fr_1fr]">
        <section className="rounded-lg border bg-card transition-colors duration-200 hover:border-primary/25">
          <header className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Registrations and check-ins</h2>
            <span className="text-xs text-muted-foreground">Last 14 days</span>
          </header>
          <div className="px-4 py-4">
            <TrendChart data={trend} />
          </div>
        </section>

        <section className="overflow-hidden rounded-lg border bg-card transition-colors duration-200 hover:border-primary/25">
          <header className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-sm font-semibold">At the door</h2>
            <Badge variant={connected ? 'rose' : 'muted'} className="hover-pill">
              {connected ? 'live' : 'paused'}
            </Badge>
          </header>
          <ul className="divide-y">
            {recent.length === 0 && <li className="px-4 py-6 text-sm text-muted-foreground">No scans yet.</li>}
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
                    <span className="block truncate text-xs text-muted-foreground">
                      {entry.event_title}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{relative(entry.created_at)}</span>
                  <ArrowRight className="hover-reveal size-3.5 shrink-0 text-muted-foreground" aria-hidden />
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

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border bg-card transition-colors duration-200 hover:border-primary/25">
          <header className="border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Registrations by category</h2>
          </header>
          <div className="px-4 py-4">
            <BarList items={categories} />
          </div>
        </section>

        <section className="overflow-hidden rounded-lg border bg-card transition-colors duration-200 hover:border-primary/25">
          <header className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Where the money went</h2>
            <span className="num text-xs text-muted-foreground">{money(totals.budget_actual)} committed</span>
          </header>
          <div className="divide-y">
            {budgetByEvent.length === 0 ? (
              <p className="px-4 py-4 text-sm text-muted-foreground">No budget lines yet.</p>
            ) : (
              budgetByEvent.map((item) => (
                <Link
                  key={item.id}
                  to={`/app/events/${item.id}?tab=budget`}
                  className="group hover-row block px-4 py-3"
                >
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate font-medium transition-colors group-hover:text-cobalt">
                      {item.title}
                    </span>
                    <span className="num shrink-0 text-xs text-muted-foreground">{money(item.actual)}</span>
                  </div>
                  <div className="mt-1.5">
                    <BudgetMeter planned={item.planned} actual={item.actual} />
                  </div>
                </Link>
              ))
            )}
          </div>
        </section>
      </div>

      <section className="mt-8">
        <div className="mb-3 flex items-end justify-between">
          <h2 className="text-lg">Next up</h2>
          <Link to="/app/events" className="group inline-flex items-center gap-1 text-xs text-cobalt hover:underline">
            All events
            <ArrowRight className="size-3 transition-transform duration-180 group-hover:translate-x-0.5" />
          </Link>
        </div>
        {upcoming.length === 0 ? (
          <Empty
            title="Nothing scheduled"
            body="An empty calendar is an invitation. Create the next event and the agenda follows."
            action={
              <Button asChild size="sm">
                <Link to="/app/events">Create an event</Link>
              </Button>
            }
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {upcoming.map((event) => (
              <EventTicket key={event.id} event={event} href={`/app/events/${event.id}`} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
