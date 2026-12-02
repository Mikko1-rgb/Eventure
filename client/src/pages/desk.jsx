import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

import CheckinPanel from '@/components/checkin-panel.jsx';
import { Empty, ErrorNote, PageHeader, PageLoading, StatBand } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { compact, timeOnly } from '@/lib/format';
import { useAnalyticsStream, useApi } from '@/lib/hooks';

function isToday(value) {
  const date = new Date(value);
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

export default function DeskPage() {
  const analytics = useApi('/api/analytics');
  const [snapshot, setSnapshot] = useState(null);

  useEffect(() => {
    if (analytics.data) setSnapshot(analytics.data);
  }, [analytics.data]);

  const connected = useAnalyticsStream({ onSnapshot: setSnapshot });

  if (analytics.loading && !snapshot) return <PageLoading rows={3} />;
  if (analytics.error && !snapshot) return <ErrorNote error={analytics.error} />;

  const totals = snapshot?.totals;
  const onToday = (snapshot?.events ?? snapshot?.upcoming ?? []).filter(
    (event) => isToday(event.starts_at) || event.status === 'live',
  );

  return (
    <div className="reveal">
      <PageHeader
        title="Door desk"
        description="One code per person. The first scan checks them in, the next one checks them out."
        meta={
          <>
            <span className="flex items-center gap-1.5">
              <span className={connected ? 'pulse-dot' : 'size-1.5 rounded-full bg-muted-foreground'} />
              {connected ? 'Live' : 'Reconnecting…'}
            </span>
            <span aria-hidden>·</span>
            <span>Updates as each ticket is scanned</span>
          </>
        }
      >
        <Button asChild variant="outline" size="sm">
          <Link to="/app/attendees">
            Find an attendee <ArrowRight />
          </Link>
        </Button>
      </PageHeader>

      <StatBand
        stats={[
          { label: 'Checked in today', value: compact(totals?.checked_in ?? 0), note: 'across all events' },
          { label: 'Registered', value: compact(totals?.registrations ?? 0), note: `${totals?.checkinRate ?? 0}% through the door` },
          { label: 'Waitlisted', value: compact(totals?.waitlisted ?? 0), note: 'move up automatically' },
          { label: 'Venues', value: compact(totals?.venues ?? 0), note: 'rooms in the book' },
        ]}
      />

      <div className="mt-6">
        <CheckinPanel />
      </div>

      <section className="mt-8">
        <h2 className="mb-3 text-lg">On today</h2>
        {onToday.length === 0 ? (
          <Empty
            title="Nothing runs today"
            body="The desk still works — any valid ticket code can be scanned at any time."
          />
        ) : (
          <div className="grid gap-3">
            {onToday.map((event) => (
              <article key={event.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border bg-card px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate text-sm font-semibold">{event.title}</h3>
                    <Badge variant={event.status === 'live' ? 'rose' : 'muted'}>
                      {event.status === 'live' ? 'live' : 'starts today'}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {timeOnly(event.starts_at)}–{timeOnly(event.ends_at)} · {event.venue_name ?? 'venue TBD'}
                  </p>
                </div>
                <div className="w-40">
                  <div className="flex items-baseline justify-between text-xs text-muted-foreground">
                    <span className="num">
                      {event.checked_in}/{event.registered}
                    </span>
                    <span>in</span>
                  </div>
                  <Progress
                    value={event.checked_in}
                    max={Math.max(event.registered, 1)}
                    tone="press"
                    className="mt-1.5"
                  />
                </div>
                <Button asChild size="sm" variant="outline">
                  <Link to={`/app/events/${event.id}`}>Open event</Link>
                </Button>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
