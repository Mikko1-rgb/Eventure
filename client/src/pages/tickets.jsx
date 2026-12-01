import { Link } from 'react-router-dom';
import { ArrowRight, Ticket } from 'lucide-react';
import { toast } from 'sonner';

import { Empty, ErrorNote, PageHeader, PageLoading } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { dateLong, relative, statusLabel, statusTone, stubDate, timeOnly } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function TicketsPage() {
  const list = useApi('/api/registrations');
  const registrations = list.data?.registrations ?? [];

  async function cancel(registration) {
    if (!window.confirm(`Cancel your place at ${registration.title}?`)) return;
    try {
      await api(`/api/registrations/${registration.id}/cancel`, { method: 'POST' });
      toast.success('Registration cancelled');
      list.reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="reveal">
      <PageHeader
        title="My tickets"
        description="Your place at every event you are registered for, with the code that gets you in."
        meta={<span>{registrations.length} ticket{registrations.length === 1 ? '' : 's'}</span>}
      >
        <Button asChild size="sm" variant="outline">
          <Link to="/app/events">
            Find another event <ArrowRight />
          </Link>
        </Button>
      </PageHeader>

      <ErrorNote error={list.error} />

      {list.loading && !list.data ? (
        <PageLoading rows={2} />
      ) : registrations.length === 0 ? (
        <Empty
          title="No tickets yet"
          body="When you register, the ticket — with its QR code — lands here."
          action={
            <Button asChild size="sm">
              <Link to="/app/events">Browse events</Link>
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {registrations.map((registration) => {
            const { day, month } = stubDate(registration.starts_at);
            return (
              <article key={registration.id} className="ticket-stub overflow-hidden">
                <div className="flex items-start gap-4 p-4">
                  <div className="w-12 shrink-0 border-r border-dashed border-rule-strong pr-3 text-center">
                    <div className="font-display text-2xl leading-none font-semibold">{day}</div>
                    <div className="mt-1 text-[0.65rem] tracking-[0.14em] text-muted-foreground">{month}</div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h2 className="text-base leading-snug font-semibold">
                        <Link to={`/app/tickets/${registration.id}`} className="hover:text-cobalt">
                          {registration.title}
                        </Link>
                      </h2>
                      <Badge variant={statusTone[registration.status] ?? 'muted'}>
                        {statusLabel[registration.status] ?? registration.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {dateLong(registration.starts_at)} · {timeOnly(registration.starts_at)}–{timeOnly(registration.ends_at)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {[registration.venue_name, registration.venue_city].filter(Boolean).join(', ') || 'Venue to be confirmed'}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono text-muted-foreground">{registration.ticket_code}</span>
                      <Badge variant="outline" className="capitalize">
                        {registration.ticket_type}
                      </Badge>
                      <span className="text-muted-foreground">{relative(registration.starts_at)}</span>
                    </div>
                  </div>
                </div>

                {registration.status === 'waitlisted' && (
                  <div className="mx-4 mb-3 rounded-md border border-apricot/30 bg-apricot/10 px-3 py-2 text-xs text-apricot">
                    You are in the queue. If someone cancels you move up automatically and get a notification.
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 border-t px-4 py-3">
                  <Button asChild size="sm" variant="outline">
                    <Link to={`/app/tickets/${registration.id}`}>
                      <Ticket /> Show the code
                    </Link>
                  </Button>
                  <div className="flex items-center gap-3">
                    {registration.checked_in_at && <span className="text-xs text-press">Checked in</span>}
                    <button
                      type="button"
                      onClick={() => cancel(registration)}
                      className="text-xs text-muted-foreground hover:text-destructive"
                    >
                      Cancel place
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
