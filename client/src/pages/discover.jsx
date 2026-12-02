import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, MapPin, Search } from 'lucide-react';

import { Empty, ErrorNote, PageLoading } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { range, statusLabel, statusTone, stubDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const ACCENT_BAR = {
  indigo: 'bg-cobalt',
  rose: 'bg-rose',
  amber: 'bg-apricot',
  teal: 'bg-press',
  slate: 'bg-ink-faint',
};

export default function DiscoverPage() {
  const list = useApi('/api/public/events');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');

  const events = useMemo(() => list.data?.events ?? [], [list.data]);

  const categories = useMemo(() => {
    const unique = [...new Set(events.map((event) => event.category).filter(Boolean))];
    return ['all', ...unique];
  }, [events]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return events.filter((event) => {
      if (category !== 'all' && event.category !== category) return false;
      if (!term) return true;
      return (
        event.title.toLowerCase().includes(term) ||
        (event.summary ?? '').toLowerCase().includes(term) ||
        (event.venue_name ?? '').toLowerCase().includes(term) ||
        (event.venue_city ?? '').toLowerCase().includes(term)
      );
    });
  }, [events, query, category]);

  return (
    <main className="min-h-dvh bg-paper px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="relative grid size-8 shrink-0 place-items-center rounded-[5px] bg-rose" aria-hidden>
              <span className="absolute inset-x-1.5 top-[13px] border-t border-dashed border-rail/70" />
              <span className="absolute inset-y-1.5 left-1/2 border-l border-dashed border-rail/70" />
            </span>
            <span className="font-display text-lg font-semibold">Eventure</span>
          </Link>

          <Button asChild size="sm" variant="outline" className="hover-pill">
            <Link to="/">Organizer sign in</Link>
          </Button>
        </header>

        <section className="mt-8">
          <h1 className="font-display text-[clamp(1.8rem,3.6vw,2.5rem)] leading-[1.04] font-semibold">
            Upcoming public events
          </h1>
          <p className="mt-2 max-w-[60ch] text-sm text-muted-foreground">
            Open an event to view the schedule and RSVP directly — no attendee account needed. Your QR ticket appears right away.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search title, venue, or city"
                className="pl-8"
                aria-label="Search public events"
              />
            </div>

            {categories.length > 2 && (
              <div className="flex flex-wrap gap-1.5">
                {categories.map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setCategory(value)}
                    aria-pressed={category === value}
                    className={cn(
                      'hover-pill cursor-pointer rounded-full border px-3 py-1.5 text-xs capitalize',
                      category === value
                        ? 'border-cobalt/35 bg-cobalt/10 font-medium text-cobalt'
                        : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
                    )}
                  >
                    {value === 'all' ? 'All categories' : value}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        <div className="mt-6">
          <ErrorNote error={list.error} />

          {list.loading && !list.data ? (
            <PageLoading rows={3} />
          ) : filtered.length === 0 ? (
            <Empty
              title={query || category !== 'all' ? 'No events match your filter' : 'No public events scheduled yet'}
              body={
                query || category !== 'all'
                  ? 'Clear your search or category filter to see everything currently open.'
                  : 'Check back soon — organizers publish new events here as soon as dates are confirmed.'
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((event) => {
                const { day, month } = stubDate(event.starts_at);
                const fill = event.capacity > 0 ? Math.min(100, Math.round((event.registered / event.capacity) * 100)) : 0;
                const isFull = event.seats_remaining === 0;
                const accent = ACCENT_BAR[event.accent] ?? 'bg-cobalt';

                return (
                  <Link
                    key={event.slug}
                    to={`/invite/${encodeURIComponent(event.slug)}`}
                    className="ticket-stub group hover-card flex flex-col overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <div className={cn('h-1 w-full', accent)} />
                    <div className="flex items-start gap-3.5 px-4 pt-4 pb-4">
                      <div className="w-11 shrink-0 rounded-md bg-paper-sunk/60 py-1 text-center">
                        <div className="font-display text-xl leading-none font-semibold">{day}</div>
                        <div className="mt-1 text-[0.65rem] tracking-[0.14em] text-muted-foreground">{month}</div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <h2 className="truncate font-display text-base leading-snug font-semibold transition-colors group-hover:text-cobalt">
                            {event.title}
                          </h2>
                          <Badge variant={statusTone[event.status] ?? 'muted'} className="text-[10px]">
                            {statusLabel[event.status] ?? event.status}
                          </Badge>
                        </div>
                        {event.summary && (
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                            {event.summary}
                          </p>
                        )}
                        <div className="mt-2.5 grid gap-1 text-xs text-muted-foreground">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <CalendarDays className="size-3.5 shrink-0" />
                            <span className="truncate">{range(event.starts_at, event.ends_at)}</span>
                          </span>
                          <span className="flex min-w-0 items-center gap-1.5">
                            <MapPin className="size-3.5 shrink-0" />
                            <span className="truncate">
                              {[event.venue_name, event.venue_city].filter(Boolean).join(', ') || 'Venue TBD'}
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="ticket-perf relative mx-4" aria-hidden>
                      <span className="ticket-notch ticket-notch-left" />
                      <span className="ticket-notch ticket-notch-right" />
                    </div>

                    <div className="mt-auto px-4 py-3">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className={cn('num font-medium', isFull ? 'text-apricot' : 'text-foreground')}>
                          {isFull
                            ? 'Waitlist open'
                            : `${event.seats_remaining} seat${event.seats_remaining === 1 ? '' : 's'} left`}
                        </span>
                        <span className="inline-flex items-center gap-1 font-medium text-cobalt">
                          {isFull ? 'Join waitlist' : 'RSVP'}
                          <ArrowRight className="size-3 transition-transform duration-180 group-hover:translate-x-0.5" />
                        </span>
                      </div>
                      <Progress
                        value={fill}
                        max={100}
                        tone={fill >= 95 ? 'rose' : fill >= 70 ? 'apricot' : 'primary'}
                        className="mt-2"
                      />
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
