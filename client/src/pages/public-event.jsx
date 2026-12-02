import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams } from 'react-router-dom';
import {
  Armchair,
  Box,
  CalendarDays,
  Check,
  ChevronDown,
  MapPin,
  Maximize2,
  MessageSquareHeart,
  Minimize2,
  RotateCcw,
  Star,
  Ticket,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { FeedbackComposer, StarRatingDisplay } from '@/components/feedback-form.jsx';
import { ErrorNote, PageLoading } from '@/components/shared.jsx';
import { Venue3DCanvas } from '@/components/venue-3d-canvas.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { dateLong, dateTime, statusLabel, statusTone } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { expandVenueLayout } from '@/lib/venue-layout';
import { cn } from '@/lib/utils';

export default function PublicEventPage() {
  const { slug } = useParams();
  const eventRequest = useApi(`/api/public/events/${encodeURIComponent(slug)}`);
  const canvasRef = useRef(null);

  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [selectedSeat, setSelectedSeat] = useState(null);
  const [activeCam, setActiveCam] = useState('iso');
  const [fullscreen3D, setFullscreen3D] = useState(false);

  const [liveTakenSeats, setLiveTakenSeats] = useState([]);
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  // Public attendee feedback state
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackPending, setFeedbackPending] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const [submittedFeedback, setSubmittedFeedback] = useState(null);
  const [liveFeedbackSummary, setLiveFeedbackSummary] = useState(null);

  const event = eventRequest.data?.event ?? null;
  const feedbackSummary = liveFeedbackSummary ?? eventRequest.data?.feedbackSummary ?? { averageRating: null, count: 0 };

  // Seed local taken seats whenever initial/reloaded API data arrives
  useEffect(() => {
    if (Array.isArray(eventRequest.data?.takenSeats)) {
      setLiveTakenSeats(eventRequest.data.takenSeats);
    }
  }, [eventRequest.data?.takenSeats]);

  // Live PII-free SSE stream so seats booked/released in other tabs update immediately
  useEffect(() => {
    if (!slug) return undefined;
    const source = new EventSource(`/api/public/events/${encodeURIComponent(slug)}/stream`);
    source.addEventListener('seat_update', (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (!msg?.seatId) return;
        setLiveTakenSeats((prev) => {
          if (msg.action === 'released') return prev.filter((id) => id !== msg.seatId);
          return prev.includes(msg.seatId) ? prev : [...prev, msg.seatId];
        });
      } catch {
        // Ignore malformed SSE payload
      }
    });
    return () => source.close();
  }, [slug]);

  const takenSet = useMemo(() => new Set(liveTakenSeats), [liveTakenSeats]);

  const expandedLayout = useMemo(() => {
    if (!event?.venue_layout || !Array.isArray(event.venue_layout.items) || event.venue_layout.items.length === 0) {
      return null;
    }
    const expanded = expandVenueLayout(event.venue_layout);
    return expanded.totalSeats > 0 ? expanded : null;
  }, [event?.venue_layout]);

  const has3DSeating = Boolean(expandedLayout);
  const vipSeatCount = useMemo(
    () => (expandedLayout ? expandedLayout.seats.filter((s) => s.tier === 'vip').length : 0),
    [expandedLayout],
  );
  const open3DSeatCount = expandedLayout ? Math.max(0, expandedLayout.totalSeats - liveTakenSeats.length) : 0;

  const registration = ticket?.registration ?? null;
  const ownBookedSeatId = registration?.seat_id ?? null;

  // Clear pending selection if another guest just claimed that exact seat live
  useEffect(() => {
    if (!registration && selectedSeat && takenSet.has(selectedSeat.seatId)) {
      setSelectedSeat(null);
      toast.info(`${selectedSeat.seatLabel} was just claimed — please pick another open seat.`);
    }
  }, [registration, selectedSeat, takenSet]);

  // Lock background scroll & close fullscreen 3D on Escape
  useEffect(() => {
    if (!fullscreen3D) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(e) {
      if (e.key === 'Escape') setFullscreen3D(false);
    }
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [fullscreen3D]);

  function setCamera(preset) {
    setActiveCam(preset);
    canvasRef.current?.setCameraPreset(preset);
  }

  async function submit(submitEvent) {
    submitEvent.preventDefault();
    setPending(true);
    setError('');
    try {
      const response = await api(`/api/public/events/${encodeURIComponent(slug)}/register`, {
        method: 'POST',
        body: {
          name: guestName.trim(),
          email: guestEmail.trim(),
          ...(selectedSeat ? { seatId: selectedSeat.seatId, seatLabel: selectedSeat.seatLabel } : {}),
        },
      });
      // Immediately lock the booked seat in local takenSeats without waiting for reload
      const bookedId = response?.registration?.seat_id;
      if (bookedId) {
        setLiveTakenSeats((prev) => (prev.includes(bookedId) ? prev : [...prev, bookedId]));
      }
      setTicket(response);
      setFullscreen3D(false);
      eventRequest.reload();
    } catch (requestError) {
      if (requestError.status === 409) {
        setSelectedSeat(null);
        eventRequest.reload();
        toast.error(requestError.message || 'That seat was just taken — please pick another seat.');
      }
      setError(requestError.message);
    } finally {
      setPending(false);
    }
  }

  async function submitPublicFeedback(payload) {
    setFeedbackPending(true);
    setFeedbackError('');
    try {
      const res = await api(`/api/public/events/${encodeURIComponent(slug)}/feedback`, {
        method: 'POST',
        body: payload,
      });
      setSubmittedFeedback(res.feedback);
      if (res.feedbackSummary) {
        setLiveFeedbackSummary({
          averageRating: res.feedbackSummary.averageRating,
          count: res.feedbackSummary.count ?? res.feedbackSummary.feedbackCount ?? 0,
        });
      }
      toast.success('Feedback saved — thank you!');
    } catch (err) {
      setFeedbackError(err.message);
    } finally {
      setFeedbackPending(false);
    }
  }

  if (eventRequest.loading && !eventRequest.data) return <PageLoading rows={3} />;
  if (eventRequest.error) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12">
        <ErrorNote error={eventRequest.error} />
      </main>
    );
  }
  if (!event) return null;

  const isWaitlisted = registration?.status === 'waitlisted';

  const seatPickerSection = has3DSeating && (
    <section
      className={cn(
        fullscreen3D
          ? 'fixed inset-0 z-[100] flex h-dvh w-screen flex-col bg-paper'
          : 'flex flex-col overflow-hidden rounded-2xl border border-border bg-paper',
      )}
      aria-label="Interactive 3D venue seat map"
    >
      {/* 3D Seat Picker Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Armchair className="size-4 text-cobalt" />
            {ownBookedSeatId ? 'Your Reserved Seat in 3D' : 'Pick Your Seat in 3D'}
          </h2>
          <p className="text-[11px] text-muted-foreground">
            {ownBookedSeatId
              ? 'Your seat is highlighted in green · all other taken seats are locked live'
              : 'Drag to orbit · scroll to zoom · click any open seat to claim it'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center rounded-full border border-border bg-paper-sunk/50 p-0.5">
            {[
              { id: 'iso', label: '3D' },
              { id: 'top', label: 'Top-Down' },
              { id: 'stage', label: 'Stage View' },
            ].map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => setCamera(cam.id)}
                className={cn(
                  'rounded-full px-2.5 py-1 text-[11px] transition-colors',
                  activeCam === cam.id
                    ? 'bg-cobalt font-medium text-white'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {cam.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setCamera('iso')}
              className="rounded-full p-1 text-muted-foreground hover:text-foreground"
              aria-label="Reset camera"
              title="Reset camera"
            >
              <RotateCcw className="size-3" />
            </button>
          </div>

          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-[11px]"
            onClick={() => setFullscreen3D((v) => !v)}
          >
            {fullscreen3D ? (
              <>
                <Minimize2 className="size-3" /> Done
              </>
            ) : (
              <>
                <Maximize2 className="size-3" /> Fullscreen 3D
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-paper-sunk/40 px-4 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-cobalt" /> Available
          </span>
          {vipSeatCount > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-apricot" /> VIP
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-press" /> Your Seat
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-[#b8b4aa]" /> Taken
          </span>
        </div>
        <span className="num text-muted-foreground">
          {open3DSeatCount} open / {liveTakenSeats.length} taken
        </span>
      </div>

      {/* Live Three.js 3D Stage */}
      <div className={cn('relative w-full', fullscreen3D ? 'min-h-0 flex-1' : 'h-[390px] sm:h-[440px]')}>
        <Venue3DCanvas
          ref={canvasRef}
          mode="attendee"
          layout={event.venue_layout}
          takenSeats={liveTakenSeats}
          ownBookedSeatId={ownBookedSeatId}
          selectedSeatId={selectedSeat?.seatId ?? null}
          onSeatSelect={(seat) => {
            if (ownBookedSeatId) return;
            setError('');
            setSelectedSeat((prev) => (prev?.seatId === seat.seatId ? null : seat));
          }}
        />

        {/* Post-RSVP Your Seat Pill */}
        {ownBookedSeatId && registration?.seat_label && (
          <div className="glass-dock pointer-events-none absolute top-3 left-3 z-10 inline-flex items-center gap-2 rounded-full border border-press/40 bg-card/95 px-3 py-1 text-xs font-semibold text-press shadow-xs">
            <span className="size-2 rounded-full bg-press" />
            Your Seat · {registration.seat_label}
          </div>
        )}

        {/* Fullscreen bottom confirmation bar */}
        {fullscreen3D && !ownBookedSeatId && selectedSeat && (
          <div className="glass-dock absolute right-4 bottom-4 z-10 flex items-center gap-3 rounded-xl border px-4 py-2.5 shadow-sm">
            <div>
              <div className="num text-[10px] font-semibold tracking-[0.12em] text-press uppercase">Selected Seat</div>
              <div className="text-sm font-semibold text-foreground">{selectedSeat.seatLabel}</div>
            </div>
            <Button type="button" size="sm" onClick={() => setFullscreen3D(false)}>
              <Check className="size-3.5" /> Confirm Seat
            </Button>
          </div>
        )}
      </div>
    </section>
  );

  return (
    <main className="min-h-dvh bg-paper px-4 py-8 sm:py-10">
      <div className={cn('mx-auto', has3DSeating ? 'max-w-6xl' : 'max-w-2xl')}>
        <div className="flex items-center justify-between">
          <Link to="/" className="font-display text-lg font-semibold">
            Eventure
          </Link>
          {has3DSeating && event.registration_open && (
            <Badge variant="primary" className="text-[11px]">
              <Box className="size-3" /> Live 3D Seat Selection
            </Badge>
          )}
        </div>

        <article className="mt-5 overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
          {/* Editorial Event Banner */}
          <header className="bg-rail px-6 py-7 text-sidebar-foreground sm:px-8">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="border-sidebar-border text-sidebar-foreground">
                {event.category}
              </Badge>
              {event.status === 'live' && <Badge variant="rose">Live now</Badge>}
              {feedbackSummary.count > 0 && feedbackSummary.averageRating !== null && (
                <Badge
                  variant="outline"
                  className="num gap-1 border-apricot/45 bg-apricot/15 text-[#fbd8b3]"
                >
                  <Star className="size-3 fill-apricot text-apricot" />
                  {Number(feedbackSummary.averageRating).toFixed(1)} · {feedbackSummary.count} review
                  {feedbackSummary.count === 1 ? '' : 's'}
                </Badge>
              )}
            </div>
            <h1 className="mt-4 font-display text-3xl leading-tight font-semibold">{event.title}</h1>
            {event.summary && <p className="mt-2.5 max-w-prose text-sm text-sidebar-foreground/75">{event.summary}</p>}
            <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-sidebar-foreground/80">
              <p className="flex items-center gap-2">
                <CalendarDays className="size-4" />
                {dateLong(event.starts_at)} · {dateTime(event.starts_at)}
              </p>
              <p className="flex items-center gap-2">
                <MapPin className="size-4" />
                {[event.venue_name, event.venue_address, event.venue_city].filter(Boolean).join(', ') ||
                  'Venue to be confirmed'}
              </p>
            </div>
          </header>

          <div className="grid gap-6 p-6 sm:p-8">
            {event.description && (
              <p className="max-w-prose whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                {event.description}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="num font-medium text-foreground">
                {event.seats_remaining} spot{event.seats_remaining === 1 ? '' : 's'} remaining
              </span>
              <span aria-hidden>·</span>
              <span className="num">Capacity {event.capacity}</span>
              {has3DSeating && (
                <>
                  <span aria-hidden>·</span>
                  <span className="num text-cobalt">
                    {open3DSeatCount} of {expandedLayout.totalSeats} 3D seats available
                  </span>
                </>
              )}
            </div>

            {registration ? (
              <div className={cn('grid gap-6', has3DSeating && 'lg:grid-cols-[1.35fr_1fr] lg:items-start')}>
                {/* Live Confirmation 3D Map showing Your Seat in Press Green + Taken locked */}
                {has3DSeating && !fullscreen3D && seatPickerSection}

                <section className="rounded-2xl border border-border bg-paper-sunk/40 p-5 sm:p-6" aria-live="polite">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={statusTone[registration.status] ?? 'muted'}>
                      {statusLabel[registration.status] ?? registration.status}
                    </Badge>
                    {registration.seat_label && (
                      <Badge variant="press" className="num gap-1 text-xs">
                        <Armchair className="size-3" /> Your Seat · {registration.seat_label}
                      </Badge>
                    )}
                  </div>

                  <h2 className="mt-3 font-display text-xl font-semibold">
                    {isWaitlisted ? 'You are on the waitlist' : 'Your RSVP is confirmed'}
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {ticket.emailDelivery?.sent
                      ? `We sent your ticket to ${registration.attendee_email}.`
                      : ticket.emailDelivery?.message ?? 'Save your pass below for door check-in.'}
                  </p>

                  <div className="mt-5 flex flex-col items-center gap-5 rounded-xl border border-border bg-card p-5 sm:flex-row">
                    {ticket.qrDataUrl && (
                      <img
                        src={ticket.qrDataUrl}
                        alt={`Ticket QR code for ${event.title}`}
                        width={156}
                        height={156}
                        className="rounded-lg border border-border bg-[#f7f4ec] p-1.5"
                      />
                    )}
                    <div className="min-w-0 flex-1 text-center sm:text-left">
                      {registration.seat_label && (
                        <div className="mb-3 inline-flex flex-col rounded-lg border border-press/30 bg-press/8 px-3.5 py-2 text-left">
                          <span className="num text-[10px] font-semibold tracking-[0.14em] text-press/80 uppercase">
                            Assigned Seat
                          </span>
                          <span className="font-display text-base font-semibold text-press">
                            {registration.seat_label}
                          </span>
                        </div>
                      )}
                      <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground sm:justify-start">
                        <Ticket className="size-4" /> Ticket code
                      </p>
                      <p className="mt-1 font-mono text-lg font-semibold tracking-wider">{registration.ticket_code}</p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Save this screen or check your email — one scan checks you in at the door.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="mt-3 h-7 text-xs"
                        onClick={() => setFeedbackOpen(true)}
                      >
                        <MessageSquareHeart className="size-3.5 text-apricot" /> Leave Feedback
                      </Button>
                    </div>
                  </div>
                </section>
              </div>
            ) : event.registration_open ? (
              <div className={cn('grid gap-6', has3DSeating && 'lg:grid-cols-[1.55fr_1fr] lg:items-start')}>
                {has3DSeating && !fullscreen3D && seatPickerSection}

                {/* RSVP Form & Selected Seat Binding */}
                <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
                  <h2 className="font-display text-lg font-semibold">RSVP</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    No account needed. Your pass and QR code are issued instantly.
                  </p>

                  {has3DSeating && (
                    <div className="mt-4">
                      {selectedSeat ? (
                        <div className="flex items-center justify-between gap-3 rounded-xl border border-press/40 bg-press/8 px-3.5 py-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="num text-[10px] font-semibold tracking-[0.12em] text-press uppercase">
                                Selected Seat
                              </span>
                              <Badge
                                variant={selectedSeat.tier === 'vip' ? 'apricot' : 'primary'}
                                className="text-[10px] uppercase"
                              >
                                {selectedSeat.tier}
                              </Badge>
                            </div>
                            <p className="mt-0.5 truncate font-display text-base font-semibold text-foreground">
                              {selectedSeat.seatLabel}
                            </p>
                          </div>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                            onClick={() => setSelectedSeat(null)}
                            aria-label="Clear selected seat"
                            title="Clear selected seat"
                          >
                            <X className="size-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-dashed border-cobalt/35 bg-cobalt/[0.04] px-3.5 py-3 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">No seat selected yet.</span> Click any blue or
                          amber seat in the 3D venue to reserve your spot, or RSVP for general entry.
                        </div>
                      )}
                    </div>
                  )}

                  <form className="mt-5 grid gap-4" onSubmit={submit}>
                    <div className="grid gap-1.5">
                      <Label htmlFor="guest-name">Name</Label>
                      <Input
                        id="guest-name"
                        name="name"
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        autoComplete="name"
                        maxLength={160}
                        placeholder="Jordan Rivera"
                        required
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="guest-email">Email</Label>
                      <Input
                        id="guest-email"
                        name="email"
                        type="email"
                        value={guestEmail}
                        onChange={(e) => setGuestEmail(e.target.value)}
                        autoComplete="email"
                        maxLength={254}
                        placeholder="jordan@studio.com"
                        required
                      />
                    </div>
                    {error && (
                      <p
                        className="rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2 text-xs text-destructive"
                        role="alert"
                      >
                        {error}
                      </p>
                    )}
                    <Button type="submit" disabled={pending}>
                      {pending
                        ? 'Reserving your place…'
                        : selectedSeat
                          ? `Reserve ${selectedSeat.seatLabel}`
                          : 'RSVP'}
                    </Button>
                  </form>
                </section>
              </div>
            ) : (
              <div className="rounded-xl border bg-paper-sunk/40 p-5">
                <h2 className="font-semibold">RSVP is closed</h2>
                <p className="mt-1 text-sm text-muted-foreground">This event is no longer accepting registrations.</p>
              </div>
            )}

            {/* Compact Collapsible Verified Attendee Feedback Card */}
            <section className="overflow-hidden rounded-2xl border border-border bg-paper-sunk/30">
              <button
                type="button"
                aria-expanded={feedbackOpen}
                onClick={() => setFeedbackOpen((v) => !v)}
                className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-paper-sunk/60"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <MessageSquareHeart className="size-4 shrink-0 text-apricot" />
                  <div className="min-w-0">
                    <span className="block text-sm font-semibold text-foreground">
                      Attended this event? Leave Feedback
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Verify with your ticket code or registered email to rate your experience.
                    </span>
                  </div>
                </div>
                <ChevronDown
                  className={cn(
                    'size-4 shrink-0 text-muted-foreground transition-transform duration-200',
                    feedbackOpen && 'rotate-180',
                  )}
                />
              </button>

              {feedbackOpen && (
                <div className="border-t border-border bg-card p-5">
                  {submittedFeedback ? (
                    <div className="grid gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Badge variant="press">Feedback saved</Badge>
                          <StarRatingDisplay rating={submittedFeedback.rating} size="md" />
                          <span className="num text-sm font-semibold">{submittedFeedback.rating}.0 / 5.0</span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          onClick={() => setSubmittedFeedback(null)}
                        >
                          Edit review
                        </Button>
                      </div>
                      {submittedFeedback.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {submittedFeedback.tags.map((tag) => (
                            <Badge key={tag} variant="outline" className="text-[11px]">
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      )}
                      {submittedFeedback.comment && (
                        <p className="rounded-lg border border-border bg-paper-sunk/30 px-3.5 py-2.5 text-sm text-foreground">
                          {submittedFeedback.comment}
                        </p>
                      )}
                    </div>
                  ) : (
                    <FeedbackComposer
                      key={registration?.ticket_code ?? 'guest'}
                      requireIdentity
                      defaultTicketCode={registration?.ticket_code ?? ''}
                      defaultEmail={registration?.attendee_email ?? ''}
                      submitting={feedbackPending}
                      error={feedbackError}
                      onSubmit={submitPublicFeedback}
                    />
                  )}
                </div>
              )}
            </section>
          </div>
        </article>
        <p className="mt-4 text-center text-xs text-muted-foreground">
          Invitation link shared by the event organizer.
        </p>
      </div>

      {/* Fullscreen 3D Seat Picker Portal */}
      {fullscreen3D && seatPickerSection ? createPortal(seatPickerSection, document.body) : null}
    </main>
  );
}
