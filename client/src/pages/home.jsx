import { Link } from 'react-router-dom';
import { ArrowDown, ArrowRight, ArrowUpRight, CalendarDays, MapPin, Sparkles, Ticket } from 'lucide-react';

import { Wordmark } from '@/components/app-shell.jsx';
import { EvieMascot } from '@/components/evie-mascot.jsx';
import { Empty, ErrorNote, PageLoading } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { range, statusLabel, statusTone, stubDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/session';
import { cn } from '@/lib/utils';

const ACCENT_LINE = {
  indigo: 'bg-cobalt',
  rose: 'bg-rose',
  amber: 'bg-apricot',
  teal: 'bg-press',
  slate: 'bg-ink-faint',
};

function PosterEventCard({ event }) {
  const { day, month } = stubDate(event.starts_at);
  const fill = event.capacity > 0 ? Math.min(100, Math.round((event.registered / event.capacity) * 100)) : 0;
  const isFull = event.seats_remaining === 0;

  return (
    <Link
      to={`/invite/${encodeURIComponent(event.slug)}`}
      className="stage-card group flex flex-col overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <div className={cn('h-1 w-full transition-[filter] duration-200 group-hover:brightness-110', ACCENT_LINE[event.accent] ?? 'bg-cobalt')} />

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <span className="num font-display text-3xl leading-none font-semibold tracking-tight text-foreground">
              {day}
            </span>
            <span className="num text-[11px] tracking-[0.18em] text-muted-foreground uppercase">{month}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className="text-[11px] capitalize">
              {event.category}
            </Badge>
            <Badge variant={statusTone[event.status] ?? 'primary'} className="hover-pill text-[11px]">
              {event.status === 'live' && <span className="size-1.5 rounded-full bg-rose" aria-hidden />}
              {statusLabel[event.status] ?? event.status}
            </Badge>
          </div>
        </div>

        <h3 className="mt-5 font-display text-xl leading-snug font-semibold text-foreground transition-colors duration-150 group-hover:text-cobalt">
          {event.title}
        </h3>

        {event.summary && (
          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{event.summary}</p>
        )}

        <div className="mt-5 grid gap-1.5 text-xs text-muted-foreground">
          <p className="flex items-center gap-2">
            <CalendarDays className="size-3.5 shrink-0 text-cobalt/80" />
            <span className="num truncate">{range(event.starts_at, event.ends_at)}</span>
          </p>
          <p className="flex items-center gap-2">
            <MapPin className="size-3.5 shrink-0 text-cobalt/80" />
            <span className="truncate">
              {[event.venue_name, event.venue_city].filter(Boolean).join(' · ') || 'Venue to be confirmed'}
            </span>
          </p>
        </div>

        <div className="mt-auto pt-5">
          <div className="flex items-baseline justify-between text-xs">
            <span className={cn('num', isFull ? 'text-apricot' : 'text-foreground/85')}>
              {isFull
                ? 'Full · waitlist open'
                : `${event.seats_remaining} seat${event.seats_remaining === 1 ? '' : 's'} left`}
            </span>
            <span className="num text-muted-foreground">
              {event.registered}/{event.capacity}
            </span>
          </div>
          <Progress
            value={fill}
            tone={isFull ? 'apricot' : event.status === 'live' ? 'rose' : 'primary'}
            className="mt-2"
          />
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-border bg-paper-sunk/35 px-5 py-3 text-xs">
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <Ticket className="size-3.5 text-cobalt" /> Instant guest pass
        </span>
        <span className="inline-flex items-center gap-1 font-medium text-cobalt">
          RSVP
          <ArrowUpRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </span>
      </div>
    </Link>
  );
}

export default function HomePage() {
  const { user } = useAuth();
  const showcase = useApi('/api/public/events');
  const events = showcase.data?.events ?? [];
  const liveEvent = events.find((event) => event.status === 'live');
  const studioHref = user ? '/app' : '/sign-in?next=%2Fapp';

  return (
    <div className="min-h-dvh">
      {/* Compact Editorial Top Bar */}
      <header className="glass-dock sticky top-0 z-30 border-b">
        <div className="mx-auto flex h-15 w-full max-w-[1320px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
          <Wordmark to="/" />

          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm" className="hidden text-muted-foreground hover:text-foreground sm:inline-flex">
              <a href="#live-events">Live Events</a>
            </Button>
            <Button asChild size="sm" className="group">
              <Link to={studioHref}>
                {user ? 'Open Studio Dashboard' : 'Studio Sign In'}
                <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      {/* Poster-Style Editorial Hero */}
      <section className="mx-auto w-full max-w-[1320px] px-4 pt-14 pb-12 sm:px-6 sm:pt-20 lg:px-10 lg:pt-24">
        <div className="reveal max-w-4xl">
          <div className="flex flex-wrap items-center gap-3">
            {liveEvent ? (
              <Link
                to={`/invite/${encodeURIComponent(liveEvent.slug)}`}
                className="hover-pill inline-flex items-center gap-2 rounded-full border border-rose/35 bg-rose/10 px-3 py-1 text-xs font-medium text-rose"
              >
                <span className="pulse-dot" aria-hidden />
                <span>LIVE NOW · {liveEvent.title}</span>
                <ArrowUpRight className="size-3.5" />
              </Link>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-full border border-cobalt/30 bg-cobalt/10 px-3 py-1 text-xs font-medium text-cobalt">
                <span className="pulse-dot-teal" aria-hidden />
                BACKSTAGE STUDIO · LIVE OPERATIONS
              </span>
            )}
            <span className="num text-xs text-muted-foreground">
              {String(events.length).padStart(2, '0')} OPEN LISTINGS
            </span>
          </div>

          <h1 className="mt-7 font-display text-[clamp(2.5rem,6.2vw,4.75rem)] leading-[0.98] font-semibold tracking-tight text-foreground">
            Run the room before{' '}
            <span className="text-cobalt">the doors open.</span>
          </h1>

          <p className="mt-6 max-w-[54ch] text-base leading-relaxed text-muted-foreground sm:text-lg">
            Eventure brings agendas, shareable guest passes, live QR door check-in, and real-time budgets onto one calm
            backstage control desk—backed by Evie, your live operations co-director.
          </p>

          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Button asChild size="lg" className="group">
              <a href="#live-events">
                Explore Live Events
                <ArrowDown className="size-4 transition-transform duration-200 group-hover:translate-y-0.5" />
              </a>
            </Button>
            <Button asChild size="lg" variant="outline" className="group">
              <Link to={studioHref}>
                Open Studio Dashboard
                <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </Button>
          </div>
        </div>

        {/* Studio Telemetry Strip */}
        <div className="mt-14 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4">
          {[
            ['UPCOMING', `${events.length} curated`, 'Published & live'],
            ['GUEST PASS', 'Instant QR', 'No attendee account'],
            ['DOOR DESK', 'Live SSE', 'Sub-second check-in'],
            ['CO-DIRECTOR', 'Evie AI', 'Reads real studio rows'],
          ].map(([kicker, value, note]) => (
            <div key={kicker} className="bg-card/80 px-4 py-4">
              <div className="num text-[10px] tracking-[0.16em] text-muted-foreground">{kicker}</div>
              <div className="mt-1.5 font-display text-lg font-semibold text-foreground">{value}</div>
              <div className="mt-0.5 text-xs text-muted-foreground">{note}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Live Curated Showcase */}
      <section id="live-events" className="mx-auto w-full max-w-[1320px] px-4 py-12 sm:px-6 lg:px-10 lg:py-16">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="num text-[11px] tracking-[0.16em] text-cobalt uppercase">Now Booking</p>
            <h2 className="mt-1.5 font-display text-2xl font-semibold sm:text-3xl">Upcoming live events</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Pick an event to reserve a seat in seconds—your QR pass appears immediately.
            </p>
          </div>
          <Link
            to={studioHref}
            className="group inline-flex items-center gap-1.5 text-xs font-medium text-cobalt hover:underline"
          >
            Host an event in Studio
            <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
          </Link>
        </div>

        <ErrorNote error={showcase.error} />

        {showcase.loading && !showcase.data ? (
          <PageLoading rows={3} />
        ) : events.length === 0 ? (
          <Empty
            title="No published events on the bill yet"
            body="Open the Studio Dashboard to publish your first event and share its guest pass."
            action={
              <Button asChild size="sm">
                <Link to={studioHref}>Open Studio Dashboard</Link>
              </Button>
            }
          />
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {events.map((event) => (
              <PosterEventCard key={event.slug} event={event} />
            ))}
          </div>
        )}
      </section>

      {/* Subtle Backstage Footer with Evie */}
      <footer className="mx-auto mt-8 w-full max-w-[1320px] border-t border-border px-4 py-8 sm:px-6 lg:px-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <EvieMascot size={36} mood="idle" />
            <div>
              <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                <Sparkles className="size-3.5 text-cobalt" /> Backed by Evie inside the Studio
              </p>
              <p className="text-xs text-muted-foreground">
                Press <span className="num text-foreground/80">⌘K</span> anywhere in the dashboard for live event ops answers.
              </p>
            </div>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to={studioHref}>Enter Studio Desk</Link>
          </Button>
        </div>
      </footer>
    </div>
  );
}
