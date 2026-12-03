import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CircleCheck, MessageSquareHeart, Pencil, Printer } from 'lucide-react';
import { toast } from 'sonner';

import { FeedbackComposer, StarRatingDisplay } from '@/components/feedback-form.jsx';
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

  const [editingFeedback, setEditingFeedback] = useState(false);
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');

  if (registration.loading && !registration.data) return <PageLoading rows={2} />;
  if (registration.error) return <ErrorNote error={registration.error} />;
  if (!registration.data) return null;

  const ticket = registration.data.registration;
  const savedFeedback = registration.data.feedback ?? null;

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

  async function submitFeedback(payload) {
    setSubmittingFeedback(true);
    setFeedbackError('');
    try {
      await api(`/api/registrations/${ticket.id}/feedback`, {
        method: 'POST',
        body: payload,
      });
      toast.success(savedFeedback ? 'Feedback updated' : 'Feedback submitted — thank you!');
      setEditingFeedback(false);
      registration.reload();
    } catch (err) {
      setFeedbackError(err.message);
    } finally {
      setSubmittingFeedback(false);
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
              {ticket.seat_label && (
                <div className="col-span-2 rounded-lg border border-press/30 bg-press/8 px-3 py-2">
                  <dt className="num text-[10px] font-semibold tracking-[0.14em] text-press/80 uppercase">Seat</dt>
                  <dd className="mt-0.5 font-display text-base font-semibold text-press">{ticket.seat_label}</dd>
                </div>
              )}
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

      {/* Attendee Feedback Card right below the boarding pass */}
      {ticket.status !== 'cancelled' && (
        <section className="no-print mx-auto mt-6 max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-xs">
          <header className="flex items-center justify-between gap-2 border-b border-border bg-paper-sunk/40 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <MessageSquareHeart className="size-4 text-apricot" />
              <h2 className="font-display text-sm font-semibold text-foreground">
                {savedFeedback ? 'Your Event Feedback' : 'Leave Event Feedback'}
              </h2>
            </div>
            {savedFeedback && !editingFeedback && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs text-muted-foreground hover:text-cobalt"
                onClick={() => setEditingFeedback(true)}
              >
                <Pencil className="size-3" /> Edit
              </Button>
            )}
          </header>

          <div className="p-5">
            {savedFeedback && !editingFeedback ? (
              <div className="grid gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StarRatingDisplay rating={savedFeedback.rating} size="md" />
                    <span className="num text-sm font-semibold text-foreground">{savedFeedback.rating}.0 / 5.0</span>
                  </div>
                  <span className="text-[11px] text-muted-foreground">Saved {dateTime(savedFeedback.updatedAt)}</span>
                </div>

                {savedFeedback.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {savedFeedback.tags.map((tag) => (
                      <Badge key={tag} variant="outline" className="bg-paper-sunk/40 text-[11px]">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                )}

                {savedFeedback.comment ? (
                  <p className="rounded-lg border border-border bg-paper-sunk/30 px-3.5 py-2.5 text-sm leading-relaxed text-foreground">
                    {savedFeedback.comment}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">No written comment added.</p>
                )}
              </div>
            ) : (
              <FeedbackComposer
                key={savedFeedback?.updatedAt ?? 'new'}
                initialFeedback={savedFeedback}
                submitting={submittingFeedback}
                error={feedbackError}
                onSubmit={submitFeedback}
                onCancel={savedFeedback ? () => setEditingFeedback(false) : undefined}
              />
            )}
          </div>
        </section>
      )}
    </div>
  );
}
