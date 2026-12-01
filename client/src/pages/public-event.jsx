import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CalendarDays, MapPin, Ticket } from 'lucide-react';

import { ErrorNote, PageLoading } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { dateLong, dateTime, statusLabel, statusTone } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function PublicEventPage() {
  const { slug } = useParams();
  const eventRequest = useApi(`/api/public/events/${encodeURIComponent(slug)}`);
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setPending(true);
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      setTicket(await api(`/api/public/events/${encodeURIComponent(slug)}/register`, {
        method: 'POST',
        body: { name: form.get('name'), email: form.get('email') },
      }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPending(false);
    }
  }

  if (eventRequest.loading && !eventRequest.data) return <PageLoading rows={3} />;
  if (eventRequest.error) return <main className="mx-auto max-w-2xl px-4 py-12"><ErrorNote error={eventRequest.error} /></main>;
  const event = eventRequest.data?.event;
  if (!event) return null;

  const registration = ticket?.registration;
  const isWaitlisted = registration?.status === 'waitlisted';

  return (
    <main className="min-h-dvh bg-paper px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-2xl">
        <Link to="/" className="font-display text-lg font-semibold">Eventure</Link>
        <article className="mt-6 overflow-hidden rounded-xl border bg-card">
          <header className="bg-rail px-6 py-7 text-sidebar-foreground sm:px-8">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="border-sidebar-border text-sidebar-foreground">{event.category}</Badge>
              {event.status === 'live' && <Badge variant="rose">Live now</Badge>}
            </div>
            <h1 className="mt-4 font-display text-3xl font-semibold leading-tight">{event.title}</h1>
            {event.summary && <p className="mt-3 max-w-prose text-sm text-sidebar-foreground/70">{event.summary}</p>}
            <div className="mt-5 grid gap-2 text-sm text-sidebar-foreground/75">
              <p className="flex items-center gap-2"><CalendarDays className="size-4" />{dateLong(event.starts_at)} · {dateTime(event.starts_at)}</p>
              <p className="flex items-center gap-2"><MapPin className="size-4" />{[event.venue_name, event.venue_address, event.venue_city].filter(Boolean).join(', ') || 'Venue to be confirmed'}</p>
            </div>
          </header>

          <div className="grid gap-6 p-6 sm:p-8">
            {event.description && <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{event.description}</p>}
            <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
              <span>{event.seats_remaining} seat{event.seats_remaining === 1 ? '' : 's'} remaining</span>
              <span>Capacity {event.capacity}</span>
            </div>

            {registration ? (
              <section className="rounded-lg border bg-paper-sunk/40 p-5" aria-live="polite">
                <Badge variant={statusTone[registration.status] ?? 'muted'}>{statusLabel[registration.status] ?? registration.status}</Badge>
                <h2 className="mt-3 text-lg font-semibold">{isWaitlisted ? 'You are on the waitlist' : 'Your RSVP is confirmed'}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {ticket.emailDelivery?.sent
                    ? `We sent your ticket to ${registration.attendee_email}.`
                    : ticket.emailDelivery?.message ?? 'Save your ticket below.'}
                </p>
                <div className="mt-5 flex flex-col items-center gap-3 rounded-md border bg-background p-4 sm:flex-row">
                  {ticket.qrDataUrl && <img src={ticket.qrDataUrl} alt={`Ticket QR code for ${event.title}`} width={160} height={160} />}
                  <div className="text-center sm:text-left">
                    <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground sm:justify-start"><Ticket className="size-4" /> Ticket code</p>
                    <p className="mt-1 font-mono text-lg font-semibold tracking-wider">{registration.ticket_code}</p>
                    <p className="mt-2 text-xs text-muted-foreground">Save this screen or check your email for the ticket.</p>
                  </div>
                </div>
              </section>
            ) : event.registration_open ? (
              <section className="rounded-lg border p-5">
                <h2 className="text-lg font-semibold">RSVP</h2>
                <p className="mt-1 text-sm text-muted-foreground">No account needed. Your ticket will be emailed to you.</p>
                <form className="mt-5 grid gap-4" onSubmit={submit}>
                  <div className="grid gap-1.5">
                    <Label htmlFor="guest-name">Name</Label>
                    <Input id="guest-name" name="name" autoComplete="name" maxLength={160} required />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="guest-email">Email</Label>
                    <Input id="guest-email" name="email" type="email" autoComplete="email" maxLength={254} required />
                  </div>
                  {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                  <Button type="submit" disabled={pending}>
                    {pending ? 'Saving your place…' : 'RSVP'}
                  </Button>
                </form>
              </section>
            ) : (
              <div className="rounded-lg border bg-paper-sunk/40 p-5">
                <h2 className="font-semibold">RSVP is closed</h2>
                <p className="mt-1 text-sm text-muted-foreground">This event is no longer accepting registrations.</p>
              </div>
            )}
          </div>
        </article>
        <p className="mt-4 text-center text-xs text-muted-foreground">Invitation link shared by the event organizer.</p>
      </div>
    </main>
  );
}
