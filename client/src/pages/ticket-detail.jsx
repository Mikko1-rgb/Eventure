import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CircleCheck, Mail, Printer } from 'lucide-react';
import { toast } from 'sonner';

import { ErrorNote, PageLoading } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { dateLong, dateTime, statusLabel, statusTone, timeOnly } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function TicketDetailPage() {
  const { id } = useParams();
  const registration = useApi(`/api/registrations/${id}`);
  const qr = useApi(`/api/registrations/${id}/qr`);
  const [resending, setResending] = useState(false);

  if (registration.loading && !registration.data) return <PageLoading rows={2} />;
  if (registration.error) return <ErrorNote error={registration.error} />;
  if (!registration.data) return null;

  const ticket = registration.data.registration;

  async function resendEmail() {
    setResending(true);
    try {
      const { emailDelivery } = await api(`/api/registrations/${ticket.id}/resend`, { method: 'POST' });
      if (emailDelivery?.sent) toast.success(`Ticket emailed to ${ticket.attendee_email}`);
      else toast.warning(emailDelivery?.message ?? 'Email could not be sent');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setResending(false);
    }
  }

  async function cancel() {
    if (!window.confirm('Cancel this registration? The seat goes to the next person waiting.')) return;
    try {
      await api(`/api/registrations/${ticket.id}/cancel`, { method: 'POST' });
      toast.success('Registration cancelled');
      registration.reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="reveal">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 no-print">
        <Button asChild variant="ghost" size="sm">
          <Link to={`/app/events/${ticket.event_id}`}>
            <ArrowLeft /> Event overview
          </Link>
        </Button>
        <div className="flex gap-2">
          {ticket.status !== 'cancelled' && (
            <Button variant="outline" size="sm" onClick={resendEmail} disabled={resending}>
              <Mail /> {resending ? 'Sending…' : 'Resend email'}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer /> Print
          </Button>
          {ticket.status !== 'cancelled' && (
            <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive" onClick={cancel}>
              Cancel place
            </Button>
          )}
        </div>
      </div>

      <article className="print-ticket mx-auto max-w-lg overflow-hidden rounded-xl border bg-card shadow-[0_24px_60px_-32px_rgba(23,22,27,0.4)]">
        <div className="bg-rail px-6 py-5 text-sidebar-foreground">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] tracking-[0.16em] text-sidebar-foreground/50">{ticket.category.toUpperCase()}</p>
              <h1 className="mt-1.5 font-display text-xl leading-tight font-semibold">{ticket.title}</h1>
            </div>
            <Badge variant={statusTone[ticket.status] ?? 'muted'}>{statusLabel[ticket.status] ?? ticket.status}</Badge>
          </div>
          <p className="mt-3 text-sm text-sidebar-foreground/70">
            {dateLong(ticket.starts_at)} · {timeOnly(ticket.starts_at)}–{timeOnly(ticket.ends_at)}
          </p>
          <p className="text-sm text-sidebar-foreground/50">
            {[ticket.venue_name, ticket.venue_address, ticket.venue_city].filter(Boolean).join(', ') ||
              'Venue to be confirmed'}
          </p>
        </div>

        <div className="ticket-perf relative mx-0" aria-hidden>
          <span className="ticket-notch ticket-notch-left" />
          <span className="ticket-notch ticket-notch-right" />
        </div>

        <div className="grid gap-5 px-6 py-6 sm:grid-cols-[1fr_auto] sm:items-center">
          <div>
            <p className="text-xs text-muted-foreground">Admitted</p>
            <p className="font-display text-lg font-semibold">{ticket.attendee_name}</p>
            <p className="text-xs text-muted-foreground">{ticket.attendee_email}</p>

            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Ticket</dt>
                <dd className="capitalize">{ticket.ticket_type}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Status</dt>
                <dd>{statusLabel[ticket.status] ?? ticket.status}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-muted-foreground">Code</dt>
                <dd className="font-mono text-sm tracking-[0.08em]">{ticket.ticket_code}</dd>
              </div>
            </dl>

            {ticket.checked_in_at && (
              <p className="mt-4 flex items-center gap-1.5 text-xs text-press">
                <CircleCheck className="size-4" /> Checked in {dateTime(ticket.checked_in_at)}
              </p>
            )}
          </div>

          <div className="grid place-items-center">
            {qr.data?.dataUrl ? (
              <img
                src={qr.data.dataUrl}
                alt={`QR code for ticket ${ticket.ticket_code}`}
                width={168}
                height={168}
                className="rounded-md border border-border bg-[#f7f4ec] p-1.5"
              />
            ) : (
              <div className="grid size-40 place-items-center rounded-md border border-dashed text-xs text-muted-foreground">
                {qr.error ? 'QR unavailable' : 'Loading QR…'}
              </div>
            )}
            <p className="mt-2 text-center text-[11px] text-muted-foreground">Show this at the door</p>
          </div>
        </div>

        <div className="border-t bg-paper-sunk/40 px-6 py-3 text-center text-[11px] text-muted-foreground">
          One scan checks you in. Keep this code to yourself — it admits one person.
        </div>
      </article>
    </div>
  );
}
