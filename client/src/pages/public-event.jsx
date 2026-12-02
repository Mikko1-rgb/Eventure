import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CalendarDays, CalendarPlus, CircleCheck, Download, Mail, MapPin, Printer, Ticket } from 'lucide-react';
import { toast } from 'sonner';

import { ErrorNote, PageLoading } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { dateLong, dateTime, range, statusLabel, statusTone, timeOnly } from '@/lib/format';
import { useApi } from '@/lib/hooks';

const storageKey = (slug) => `eventure.ticket.${slug}`;

function saveStoredTicket(slug, registration) {
  try {
    if (!registration) {
      localStorage.removeItem(storageKey(slug));
      return;
    }
    localStorage.setItem(
      storageKey(slug),
      JSON.stringify({ email: registration.attendee_email, ticketCode: registration.ticket_code }),
    );
  } catch {
    // Ignore storage errors in private browsing.
  }
}

function readStoredTicket(slug) {
  try {
    const raw = localStorage.getItem(storageKey(slug));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function PublicEventPage() {
  const { slug } = useParams();
  const eventRequest = useApi(`/api/public/events/${encodeURIComponent(slug)}`);
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const [manageOpen, setManageOpen] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupPending, setLookupPending] = useState(false);
  const [resendMessage, setResendMessage] = useState('');
  const [resendPending, setResendPending] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    setTicket(null);
    setError('');
    setManageOpen(false);
    setLookupError('');
    setResendMessage('');

    const saved = readStoredTicket(slug);
    if (!saved?.email || !saved?.ticketCode) return;

    let cancelled = false;
    api(`/api/public/events/${encodeURIComponent(slug)}/ticket/lookup`, {
      method: 'POST',
      body: { email: saved.email, ticketCode: saved.ticketCode },
    })
      .then((data) => {
        if (!cancelled) setTicket(data);
      })
      .catch(() => {
        if (!cancelled) saveStoredTicket(slug, null);
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  async function submit(submitEvent) {
    submitEvent.preventDefault();
    setPending(true);
    setError('');
    const form = new FormData(submitEvent.currentTarget);
    try {
      const data = await api(`/api/public/events/${encodeURIComponent(slug)}/register`, {
        method: 'POST',
        body: {
          name: form.get('name'),
          email: form.get('email'),
          company: form.get('company') || null,
        },
      });
      setTicket(data);
      saveStoredTicket(slug, data.registration);
      eventRequest.reload();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPending(false);
    }
  }

  async function lookupTicket(lookupEvent) {
    lookupEvent.preventDefault();
    setLookupPending(true);
    setLookupError('');
    const form = new FormData(lookupEvent.currentTarget);
    try {
      const data = await api(`/api/public/events/${encodeURIComponent(slug)}/ticket/lookup`, {
        method: 'POST',
        body: { email: form.get('email'), ticketCode: form.get('ticketCode') },
      });
      setTicket(data);
      saveStoredTicket(slug, data.registration);
      setManageOpen(false);
    } catch (requestError) {
      setLookupError(requestError.message);
    } finally {
      setLookupPending(false);
    }
  }

  async function resendTicket(resendEvent) {
    resendEvent.preventDefault();
    setResendPending(true);
    setResendMessage('');
    const form = new FormData(resendEvent.currentTarget);
    try {
      const data = await api(`/api/public/events/${encodeURIComponent(slug)}/ticket/resend`, {
        method: 'POST',
        body: { email: form.get('email') },
      });
      setResendMessage(data.message);
    } catch (requestError) {
      setResendMessage(requestError.message);
    } finally {
      setResendPending(false);
    }
  }

  async function cancelTicket() {
    if (!ticket?.registration) return;
    if (!window.confirm('Cancel your RSVP? If someone is on the waitlist, your spot goes to them.')) return;
    setCancelling(true);
    try {
      await api(`/api/public/events/${encodeURIComponent(slug)}/ticket/cancel`, {
        method: 'POST',
        body: {
          email: ticket.registration.attendee_email,
          ticketCode: ticket.registration.ticket_code,
        },
      });
      saveStoredTicket(slug, null);
      setTicket(null);
      toast.success('Your RSVP has been cancelled');
      eventRequest.reload();
    } catch (requestError) {
      toast.error(requestError.message);
    } finally {
      setCancelling(false);
    }
  }

  if (eventRequest.loading && !eventRequest.data) return <PageLoading rows={3} />;
  if (eventRequest.error) return <main className="mx-auto max-w-2xl px-4 py-12"><ErrorNote error={eventRequest.error} /></main>;
  const event = eventRequest.data?.event;
  if (!event) return null;

  const sessions = eventRequest.data?.sessions ?? [];
  const registration = ticket?.registration;
  const waitlistPosition = ticket?.waitlistPosition ?? null;
  const isWaitlisted = registration?.status === 'waitlisted';
  const isCheckedIn = Boolean(registration?.checked_in_at);
  const isCancelledEvent = event.status === 'cancelled';
  const isFull = event.seats_remaining === 0;

  return (
    <main className="min-h-dvh bg-paper px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-2xl">
        <div className="no-print flex items-center justify-between gap-4">
          <Link to="/" className="font-display text-lg font-semibold">Eventure</Link>
          <Link to="/discover" className="text-xs font-medium text-cobalt hover:underline">
            Browse public events
          </Link>
        </div>
        <article className="mt-6 overflow-hidden rounded-xl border bg-card">
          <header className="no-print bg-rail px-6 py-7 text-sidebar-foreground sm:px-8">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="border-sidebar-border text-sidebar-foreground capitalize">{event.category}</Badge>
              {event.status === 'live' && <Badge variant="rose">Live now</Badge>}
              {isCancelledEvent && <Badge variant="destructive">Cancelled</Badge>}
            </div>
            <h1 className="mt-4 font-display text-3xl font-semibold leading-tight">{event.title}</h1>
            {event.summary && <p className="mt-3 max-w-prose text-sm text-sidebar-foreground/70">{event.summary}</p>}
            <div className="mt-5 grid gap-2 text-sm text-sidebar-foreground/75">
              <p className="flex items-center gap-2"><CalendarDays className="size-4 shrink-0" />{range(event.starts_at, event.ends_at)}</p>
              <p className="flex items-center gap-2"><MapPin className="size-4 shrink-0" />{[event.venue_name, event.venue_address, event.venue_city].filter(Boolean).join(', ') || 'Venue to be confirmed'}</p>
            </div>
          </header>

          <div className="grid gap-6 p-6 sm:p-8">
            {event.description && <p className="no-print whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{event.description}</p>}
            {!isCancelledEvent && (
              <div className="no-print flex flex-wrap items-center justify-between gap-4 text-xs text-muted-foreground">
                <div className="flex flex-wrap gap-4">
                  <span>{event.seats_remaining} seat{event.seats_remaining === 1 ? '' : 's'} remaining</span>
                  <span>Capacity {event.capacity}</span>
                </div>
                <a
                  href={`/api/public/events/${encodeURIComponent(slug)}/calendar.ics`}
                  download={`${event.slug}.ics`}
                  className="inline-flex items-center gap-1.5 font-medium text-cobalt hover:underline"
                >
                  <CalendarPlus className="size-3.5" /> Add to calendar
                </a>
              </div>
            )}

            {sessions.length > 0 && (
              <section className="no-print rounded-lg border bg-paper-sunk/25 p-4">
                <h2 className="text-sm font-semibold">Schedule</h2>
                <ul className="mt-3 divide-y">
                  {sessions.map((session) => (
                    <li key={session.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-xs first:pt-0 last:pb-0">
                      <span className="font-mono text-muted-foreground">
                        {dateLong(session.starts_at)} · {timeOnly(session.starts_at)}–{timeOnly(session.ends_at)}
                      </span>
                      <span className="font-medium text-foreground">{session.title}</span>
                      {(session.room || session.speaker) && (
                        <span className="w-full text-muted-foreground">
                          {[session.room, session.speaker].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {registration ? (
              <section className="print-ticket rounded-lg border bg-paper-sunk/40 p-5" aria-live="polite">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={isCheckedIn ? 'press' : statusTone[registration.status] ?? 'muted'}>
                      {isCheckedIn ? 'Checked in' : statusLabel[registration.status] ?? registration.status}
                    </Badge>
                    {isWaitlisted && waitlistPosition && (
                      <Badge variant="apricot">#{waitlistPosition} in queue</Badge>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {registration.attendee_name}{registration.company ? ` (${registration.company})` : ''} · {registration.attendee_email}
                  </span>
                </div>
                <h2 className="mt-3 text-lg font-semibold">
                  {isCheckedIn
                    ? 'You are checked in'
                    : isWaitlisted
                      ? `You are on the waitlist${waitlistPosition ? ` (#${waitlistPosition} in line)` : ''}`
                      : 'Your RSVP is confirmed'}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {isCheckedIn ? (
                    <span className="inline-flex items-center gap-1.5 text-press">
                      <CircleCheck className="size-4" /> Checked in {dateTime(registration.checked_in_at)}
                    </span>
                  ) : ticket.emailDelivery ? (
                    ticket.emailDelivery.sent
                      ? `We sent your ticket to ${registration.attendee_email}.`
                      : ticket.emailDelivery.message
                  ) : (
                    'Your ticket is shown below. Save your code for entry.'
                  )}
                </p>
                <div className="mt-5 flex flex-col items-center gap-4 rounded-md border bg-background p-4 sm:flex-row">
                  {ticket.qrDataUrl && <img src={ticket.qrDataUrl} alt={`Ticket QR code for ${event.title}`} width={160} height={160} />}
                  <div className="flex-1 text-center sm:text-left">
                    <p className="text-xs font-medium text-foreground">{event.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{range(event.starts_at, event.ends_at)}</p>
                    <p className="mt-2 flex items-center justify-center gap-2 text-xs text-muted-foreground sm:justify-start">
                      <Ticket className="size-4" /> Ticket code
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold tracking-wider">{registration.ticket_code}</p>
                    <p className="mt-2 text-xs text-muted-foreground">Save this screen or download your QR code for check-in.</p>
                    <div className="no-print mt-4 flex flex-wrap justify-center gap-2 sm:justify-start">
                      {ticket.qrDataUrl && (
                        <Button asChild size="sm" variant="outline">
                          <a href={ticket.qrDataUrl} download={`ticket-${registration.ticket_code}.png`}>
                            <Download /> Save QR
                          </a>
                        </Button>
                      )}
                      <Button type="button" size="sm" variant="outline" onClick={() => window.print()}>
                        <Printer /> Print
                      </Button>
                      {!isCancelledEvent && (
                        <Button asChild size="sm" variant="outline">
                          <a href={`/api/public/events/${encodeURIComponent(slug)}/calendar.ics`} download={`${event.slug}.ics`}>
                            <CalendarPlus /> Add to calendar
                          </a>
                        </Button>
                      )}
                      {event.registration_open && !isCheckedIn && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-muted-foreground hover:text-destructive"
                          disabled={cancelling}
                          onClick={cancelTicket}
                        >
                          {cancelling ? 'Cancelling…' : 'Cancel RSVP'}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            ) : isCancelledEvent ? (
              <div className="rounded-lg border border-destructive/30 bg-destructive/8 p-5">
                <h2 className="font-semibold text-destructive">This event was cancelled</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  The organizer cancelled this event, so RSVPs are closed. Reach out to the organizer if you have questions.
                </p>
              </div>
            ) : event.registration_open ? (
              <section className="rounded-lg border p-5">
                <h2 className="text-lg font-semibold">{isFull ? 'Join the waitlist' : 'RSVP'}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {isFull
                    ? 'This event is currently full. Submit your name and email to join the waitlist — you move up automatically if a spot opens.'
                    : 'No account needed. Your ticket will be shown immediately and emailed if mail is enabled.'}
                </p>
                <form className="mt-5 grid gap-4" onSubmit={submit}>
                  <div className="grid gap-1.5">
                    <Label htmlFor="guest-name">Name</Label>
                    <Input id="guest-name" name="name" autoComplete="name" maxLength={160} required />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="guest-email">Email</Label>
                    <Input id="guest-email" name="email" type="email" autoComplete="email" maxLength={254} required />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="guest-company">Company or organization (optional)</Label>
                    <Input id="guest-company" name="company" autoComplete="organization" maxLength={120} />
                  </div>
                  {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                  <Button type="submit" disabled={pending}>
                    {pending ? 'Saving your place…' : isFull ? 'Join waitlist' : 'RSVP'}
                  </Button>
                </form>
              </section>
            ) : (
              <div className="rounded-lg border bg-paper-sunk/40 p-5">
                <h2 className="font-semibold">RSVP is closed</h2>
                <p className="mt-1 text-sm text-muted-foreground">This event is no longer accepting registrations.</p>
              </div>
            )}

            {!registration && (
              <div className="border-t pt-4">
                <button
                  type="button"
                  onClick={() => setManageOpen((value) => !value)}
                  className="text-xs font-medium text-cobalt hover:underline"
                >
                  {manageOpen ? 'Hide ticket lookup' : 'Already registered? Retrieve or cancel your ticket'}
                </button>

                {manageOpen && (
                  <div className="mt-4 grid gap-5 rounded-lg border bg-paper-sunk/25 p-4 sm:grid-cols-2">
                    <form className="grid gap-3" onSubmit={lookupTicket}>
                      <h3 className="text-sm font-semibold">Open existing ticket</h3>
                      <div className="grid gap-1.5">
                        <Label htmlFor="lookup-email">Email</Label>
                        <Input id="lookup-email" name="email" type="email" required />
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor="lookup-code">Ticket code</Label>
                        <Input id="lookup-code" name="ticketCode" placeholder="EVT-XXXXXXXX" className="font-mono uppercase" required />
                      </div>
                      {lookupError && <p className="text-xs text-destructive" role="alert">{lookupError}</p>}
                      <Button type="submit" size="sm" variant="outline" disabled={lookupPending}>
                        {lookupPending ? 'Looking up…' : 'View ticket'}
                      </Button>
                    </form>

                    <form className="grid content-start gap-3" onSubmit={resendTicket}>
                      <h3 className="text-sm font-semibold">Resend ticket email</h3>
                      <p className="text-xs text-muted-foreground">Forgot your code? Enter the email you used to RSVP.</p>
                      <div className="grid gap-1.5">
                        <Label htmlFor="resend-email">Email</Label>
                        <Input id="resend-email" name="email" type="email" required />
                      </div>
                      {resendMessage && <p className="text-xs text-muted-foreground" role="status">{resendMessage}</p>}
                      <Button type="submit" size="sm" variant="outline" disabled={resendPending}>
                        <Mail /> {resendPending ? 'Sending…' : 'Email my ticket'}
                      </Button>
                    </form>
                  </div>
                )}
              </div>
            )}
          </div>
        </article>
        <p className="mt-4 text-center text-xs text-muted-foreground">Invitation link shared by the event organizer.</p>
      </div>
    </main>
  );
}
