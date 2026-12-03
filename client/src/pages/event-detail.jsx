import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Armchair,
  Box,
  CircleCheck,
  Copy,
  ExternalLink,
  Maximize2,
  Megaphone,
  MessageSquareHeart,
  Minimize2,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import AttendeeTable from '@/components/attendee-table.jsx';
import BudgetTable from '@/components/budget-table.jsx';
import CheckinPanel from '@/components/checkin-panel.jsx';
import EventFormDialog from '@/components/event-form.jsx';
import { StarRatingDisplay } from '@/components/feedback-form.jsx';
import { Empty, ErrorNote, PageLoading } from '@/components/shared.jsx';
import { Venue3DCanvas } from '@/components/venue-3d-canvas.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { dateLong, dateTime, money, range, statusLabel, statusTone, timeOnly } from '@/lib/format';
import { useAnalyticsStream, useApi } from '@/lib/hooks';
import { isOrganizer, useAuth } from '@/lib/session';
import { cn } from '@/lib/utils';

const TICKET_TYPES = ['general', 'vip', 'student', 'speaker', 'press', 'staff'];

function Meta({ label, children }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm">{children}</dd>
    </div>
  );
}

function SessionDialog({ open, onOpenChange, eventId, onSaved }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(submitEvent) {
    submitEvent.preventDefault();
    setPending(true);
    setError('');
    const form = new FormData(submitEvent.currentTarget);
    try {
      await api(`/api/events/${eventId}/sessions`, {
        method: 'POST',
        body: {
          title: form.get('title'),
          startsAt: new Date(form.get('startsAt')).toISOString(),
          endsAt: new Date(form.get('endsAt')).toISOString(),
          room: form.get('room') || null,
          speaker: form.get('speaker') || null,
          capacity: form.get('capacity') ? Number(form.get('capacity')) : null,
        },
      });
      toast.success('Added to the schedule');
      onOpenChange(false);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a slot</DialogTitle>
          <DialogDescription>A talk, a set, a break — anything that has a room and a time.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="session-title">Title</Label>
            <Input id="session-title" name="title" placeholder="Doors and drinks" required autoFocus />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="session-start">Starts</Label>
              <Input id="session-start" name="startsAt" type="datetime-local" required />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="session-end">Ends</Label>
              <Input id="session-end" name="endsAt" type="datetime-local" required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="session-room">Room</Label>
              <Input id="session-room" name="room" placeholder="Main hall" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="session-speaker">Who is on</Label>
              <Input id="session-speaker" name="speaker" placeholder="Speaker or act" />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="session-capacity">Room capacity (optional)</Label>
            <Input id="session-capacity" name="capacity" type="number" min={0} />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Adding…' : 'Add to schedule'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddAttendeeDialog({ open, onOpenChange, eventId, onSaved }) {
  const [ticketType, setTicketType] = useState('general');
  const [status, setStatus] = useState('confirmed');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(submitEvent) {
    submitEvent.preventDefault();
    setPending(true);
    setError('');
    const form = new FormData(submitEvent.currentTarget);
    try {
      await api(`/api/events/${eventId}/attendees`, {
        method: 'POST',
        body: {
          attendee_name: form.get('name'),
          attendee_email: form.get('email'),
          company: form.get('company') || null,
          ticket_type: ticketType,
          status,
        },
      });
      toast.success('Attendee added');
      onOpenChange(false);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add an attendee</DialogTitle>
          <DialogDescription>For the guest who called, the speaker, or the person at the door without a ticket.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="attendee-name">Name</Label>
            <Input id="attendee-name" name="name" required autoFocus />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="attendee-email">Email</Label>
            <Input id="attendee-email" name="email" type="email" required />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="attendee-company">Company (optional)</Label>
            <Input id="attendee-company" name="company" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>Ticket type</Label>
              <Select value={ticketType} onValueChange={setTicketType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TICKET_TYPES.map((value) => (
                    <SelectItem key={value} value={value} className="capitalize">
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label>Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="confirmed">Confirmed</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="waitlisted">Waitlisted</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Adding…' : 'Add attendee'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AnnounceDialog({ open, onOpenChange, eventId, onSent }) {
  const [kind, setKind] = useState('info');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(submitEvent) {
    submitEvent.preventDefault();
    setPending(true);
    setError('');
    const form = new FormData(submitEvent.currentTarget);
    try {
      const { sent } = await api(`/api/events/${eventId}/announce`, {
        method: 'POST',
        body: { title: form.get('title'), body: form.get('body'), kind },
      });
      toast.success(sent ? `Sent to ${sent} attendee${sent === 1 ? '' : 's'}` : 'Nobody is registered yet');
      onOpenChange(false);
      onSent?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Message every attendee</DialogTitle>
          <DialogDescription>Delivered to the bell of everyone with a confirmed or pending place.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="announce-title">Subject</Label>
            <Input id="announce-title" name="title" placeholder="Doors open at 18:30" required autoFocus />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="announce-body">Message</Label>
            <Textarea id="announce-body" name="body" rows={3} placeholder="Use the side entrance on Ash Street." />
          </div>
          <div className="grid gap-1.5">
            <Label>Tone</Label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="info">Information</SelectItem>
                <SelectItem value="success">Good news</SelectItem>
                <SelectItem value="warning">Heads up</SelectItem>
                <SelectItem value="alert">Urgent</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Sending…' : 'Send message'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function EventDetailPage() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const isOrganizerAccount = isOrganizer(user);

  const detail = useApi(`/api/events/${id}`);
  const venues = useApi('/api/venues');
  const attendeeList = useApi(isOrganizerAccount ? `/api/events/${id}/attendees` : null);

  const initialTab = searchParams.get('tab') || 'overview';
  const [tab, setTab] = useState(initialTab);
  const [editing, setEditing] = useState(false);
  const [addingSession, setAddingSession] = useState(false);
  const [addingAttendee, setAddingAttendee] = useState(false);
  const [announcing, setAnnouncing] = useState(false);
  const [search, setSearch] = useState('');

  // Organizer Live 3D Seat Map state
  const seatCanvasRef = useRef(null);
  const [activeCam, setActiveCam] = useState('iso');
  const [fullscreenSeats, setFullscreenSeats] = useState(false);
  const [inspectedSeatId, setInspectedSeatId] = useState(null);
  const [checkingInSeat, setCheckingInSeat] = useState(false);

  // Sync tab when URL query ?tab=... changes
  useEffect(() => {
    const requested = searchParams.get('tab');
    if (requested && requested !== tab) setTab(requested);
  }, [searchParams, tab]);

  // Live SSE sync: refresh event detail & seat assignments when a seat is booked or checked in
  const reloadDetail = detail.reload;
  const reloadAttendees = attendeeList.reload;
  useAnalyticsStream({
    onCheckin: (entry) => {
      if (!entry?.eventId || entry.eventId === id) {
        reloadDetail();
        if (isOrganizerAccount) reloadAttendees();
      }
    },
    onSeatBooked: (evt) => {
      if (!evt?.eventId || evt.eventId === id) {
        reloadDetail();
        if (isOrganizerAccount) reloadAttendees();
      }
    },
  });

  // Lock background scroll in Fullscreen 3D Seat Map
  useEffect(() => {
    if (!fullscreenSeats) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape') setFullscreenSeats(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [fullscreenSeats]);

  const event = detail.data?.event;
  const venueLayout = detail.data?.venueLayout ?? null;
  const totalSeats = detail.data?.totalSeats ?? 0;
  const seatedCount = detail.data?.seatedCount ?? 0;
  const seatAssignments = useMemo(() => detail.data?.seatAssignments ?? [], [detail.data?.seatAssignments]);
  const has3DSeats = Boolean(venueLayout && totalSeats > 0);

  const sessions = detail.data?.sessions ?? [];
  const budget = detail.data?.budget ?? [];
  const attendance = detail.data?.attendance ?? [];
  const attendees = attendeeList.data?.attendees ?? [];
  const feedbackSummary = detail.data?.feedbackSummary ?? {
    averageRating: null,
    count: 0,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    topTags: [],
  };
  const feedbackList = detail.data?.feedback ?? [];

  const inspectedAssignment = useMemo(
    () => (inspectedSeatId ? seatAssignments.find((a) => a.seatId === inspectedSeatId) ?? null : null),
    [inspectedSeatId, seatAssignments],
  );
  const checkedInSeatedCount = useMemo(
    () => seatAssignments.filter((a) => a.status === 'checked_in' || a.checkedInAt).length,
    [seatAssignments],
  );

  const filteredAttendees = useMemo(() => {
    const all = attendeeList.data?.attendees ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return all;
    return all.filter(
      (person) =>
        person.attendee_name.toLowerCase().includes(term) ||
        person.attendee_email.toLowerCase().includes(term) ||
        person.ticket_code.toLowerCase().includes(term) ||
        (person.seat_label && person.seat_label.toLowerCase().includes(term)),
    );
  }, [attendeeList.data, search]);

  const groupedSessions = useMemo(() => {
    const groups = [];
    for (const session of detail.data?.sessions ?? []) {
      const day = dateLong(session.starts_at);
      const last = groups[groups.length - 1];
      if (last && last.day === day) last.items.push(session);
      else groups.push({ day, items: [session] });
    }
    return groups;
  }, [detail.data]);

  function switchTab(nextTab) {
    setTab(nextTab);
    if (nextTab === 'overview') setSearchParams({}, { replace: true });
    else setSearchParams({ tab: nextTab }, { replace: true });
  }

  function setSeatCamera(preset) {
    setActiveCam(preset);
    seatCanvasRef.current?.setCameraPreset(preset);
  }

  async function checkInAssignedSeat(assignment) {
    if (!assignment?.ticketCode) return;
    setCheckingInSeat(true);
    try {
      await api('/api/registrations/scan', {
        method: 'POST',
        body: { code: assignment.ticketCode, method: 'manual', mode: 'entry', eventId: id },
      });
      toast.success(`Checked in ${assignment.attendeeName} (${assignment.seatLabel})`);
      detail.reload();
      attendeeList.reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCheckingInSeat(false);
    }
  }

  async function setStatus(status) {
    try {
      await api(`/api/events/${id}`, { method: 'PATCH', body: { status } });
      toast.success(`Marked ${statusLabel[status].toLowerCase()}`);
      detail.reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function removeSession(sessionId) {
    try {
      await api(`/api/events/sessions/${sessionId}`, { method: 'DELETE' });
      toast.success('Slot removed');
      detail.reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  if (detail.loading && !detail.data) return <PageLoading rows={4} />;
  if (detail.error) return <ErrorNote error={detail.error} />;
  if (!event) return null;

  const fill = event.capacity > 0 ? Math.round((event.registered / event.capacity) * 100) : 0;
  const seatedPct = totalSeats > 0 ? Math.round((seatedCount / totalSeats) * 100) : 0;
  const openSeats = Math.max(0, totalSeats - seatedCount);
  const inviteUrl = `${window.location.origin}/invite/${encodeURIComponent(event.slug)}`;

  async function copyInviteLink() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      toast.success('Invitation link copied');
    } catch {
      toast.error('Could not copy the link. Select and copy it from the field.');
    }
  }

  const seatMapPanel = has3DSeats && (
    <section
      className={cn(
        fullscreenSeats
          ? 'fixed inset-0 z-[100] flex h-dvh w-screen flex-col bg-paper'
          : 'overflow-hidden rounded-2xl border border-border bg-card shadow-xs',
      )}
    >
      {/* Top Live Telemetry Strip */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
            <span className="pulse-dot-teal" aria-hidden />
            <span className="num">
              {seatedCount} / {totalSeats} Seats Picked ({seatedPct}%)
            </span>
          </span>
          <span className="hidden text-border sm:inline" aria-hidden>
            |
          </span>
          <span className="num font-medium text-press">{checkedInSeatedCount} Checked-In</span>
          <span className="hidden text-border sm:inline" aria-hidden>
            |
          </span>
          <span className="num text-muted-foreground">{openSeats} Open Seats</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-full border border-border bg-paper-sunk/50 p-0.5">
            {[
              { id: 'iso', label: '3D' },
              { id: 'top', label: 'Top-Down' },
              { id: 'stage', label: 'Stage View' },
            ].map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => setSeatCamera(cam.id)}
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
              onClick={() => setSeatCamera('iso')}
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
            onClick={() => setFullscreenSeats((v) => !v)}
          >
            {fullscreenSeats ? (
              <>
                <Minimize2 className="size-3" /> Exit Fullscreen
              </>
            ) : (
              <>
                <Maximize2 className="size-3" /> Fullscreen
              </>
            )}
          </Button>
        </div>
      </header>

      {/* Color Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-paper-sunk/40 px-4 py-2 text-[11px] sm:px-5">
        <div className="flex flex-wrap items-center gap-3.5">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-press" /> Checked-In
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-cobalt" /> Booked
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border border-foreground/30 bg-[#e3dfd3]" /> Available Standard
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border border-apricot/60 bg-[#f2d4b3]" /> Available VIP
          </span>
        </div>
        <span className="text-muted-foreground">Click any occupied chair to inspect pass or check in</span>
      </div>

      {/* 3D Canvas + Fixed-Corner Interactive Organizer Seat Inspector */}
      <div className={cn('relative w-full bg-paper', fullscreenSeats ? 'min-h-0 flex-1' : 'h-[470px] sm:h-[520px]')}>
        <Venue3DCanvas
          ref={seatCanvasRef}
          mode="organizer"
          layout={venueLayout}
          seatAssignments={seatAssignments}
          selectedSeatId={inspectedSeatId}
          onSeatSelect={(seat) => {
            if (!seat) {
              setInspectedSeatId(null);
              return;
            }
            setInspectedSeatId((prev) => (prev === seat.seatId ? null : seat.seatId));
          }}
        />

        {/* Fixed-position Floating Pass Card (0px layout shift) */}
        {inspectedSeatId && (
          <div className="glass-dock absolute top-3 right-3 z-20 w-72 rounded-xl border border-rule-strong bg-card/95 p-4 text-xs shadow-md backdrop-blur-md">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Armchair className="size-3.5 text-cobalt" />
                <span className="num text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                  Seat Inspector
                </span>
              </div>
              <button
                type="button"
                onClick={() => setInspectedSeatId(null)}
                className="rounded p-0.5 text-muted-foreground hover:bg-paper-sunk hover:text-foreground"
                aria-label="Close seat inspector"
              >
                <X className="size-3.5" />
              </button>
            </div>

            {inspectedAssignment ? (
              <div className="mt-2.5 grid gap-2.5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-foreground">
                      {inspectedAssignment.attendeeName}
                    </span>
                    <Badge
                      variant={
                        inspectedAssignment.status === 'checked_in' || inspectedAssignment.checkedInAt
                          ? 'press'
                          : 'primary'
                      }
                      className="text-[10px]"
                    >
                      {inspectedAssignment.status === 'checked_in' || inspectedAssignment.checkedInAt
                        ? 'Checked in'
                        : 'Booked'}
                    </Badge>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                    {inspectedAssignment.attendeeEmail}
                  </p>
                </div>

                <dl className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-paper-sunk/40 p-2.5 text-[11px]">
                  <div>
                    <dt className="text-muted-foreground">Seat</dt>
                    <dd className="mt-0.5 font-semibold text-foreground">{inspectedAssignment.seatLabel}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Ticket</dt>
                    <dd className="num mt-0.5 font-mono font-medium text-foreground">
                      {inspectedAssignment.ticketCode}
                    </dd>
                  </div>
                </dl>

                <div className="flex items-center gap-2 pt-0.5">
                  {inspectedAssignment.status !== 'checked_in' && !inspectedAssignment.checkedInAt ? (
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 flex-1 text-xs"
                      disabled={checkingInSeat}
                      onClick={() => checkInAssignedSeat(inspectedAssignment)}
                    >
                      <CircleCheck className="size-3.5" />
                      {checkingInSeat ? 'Checking in…' : 'Check In Now'}
                    </Button>
                  ) : (
                    <span className="inline-flex flex-1 items-center gap-1 text-[11px] font-medium text-press">
                      <CircleCheck className="size-3.5" /> Already checked in
                    </span>
                  )}
                  <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs">
                    <Link to={`/app/tickets/${inspectedAssignment.registrationId}`}>
                      Pass <ExternalLink className="size-3" />
                    </Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-2.5">
                <p className="font-medium text-foreground">Open Seat</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  This chair is currently unclaimed and available on the public invite link.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );

  return (
    <div className="reveal">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Link to="/app/events" className="hover:text-cobalt">
          Events
        </Link>
        <span aria-hidden>/</span>
        <span className="truncate">{event.title}</span>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={statusTone[event.status] ?? 'muted'}>{statusLabel[event.status] ?? event.status}</Badge>
            <Badge variant="outline" className="capitalize">
              {event.category}
            </Badge>
            {has3DSeats && (
              <Badge variant="primary" className="num gap-1">
                <Armchair className="size-3" /> {seatedCount}/{totalSeats} 3D seats
              </Badge>
            )}
            {event.status === 'live' && <span className="pulse-dot" aria-label="happening now" />}
          </div>
          <h1 className="mt-2 text-[clamp(1.7rem,3.4vw,2.4rem)] leading-[1.05]">{event.title}</h1>
          <p className="mt-2 max-w-[64ch] text-sm text-muted-foreground">{event.summary}</p>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {event.venue_name ?? 'Venue to be confirmed'} · {range(event.starts_at, event.ends_at)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {has3DSeats && (
            <Button variant="outline" size="sm" onClick={() => switchTab('seats')}>
              <Box className="size-3.5 text-cobalt" /> Live 3D Seats
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil /> Edit
          </Button>
          <Button variant="outline" size="sm" onClick={() => setAnnouncing(true)}>
            <Megaphone /> Message attendees
          </Button>
          {event.status === 'draft' && (
            <Button size="sm" onClick={() => setStatus('published')}>
              Publish
            </Button>
          )}
          {event.status === 'published' && (
            <Button size="sm" onClick={() => setStatus('live')}>
              Start the event
            </Button>
          )}
          {event.status === 'live' && (
            <Button size="sm" onClick={() => setStatus('completed')}>
              Close the event
            </Button>
          )}
        </div>
      </div>

      <section className="mt-5 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Invitation link</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Anyone with this link can view the event{has3DSeats ? ', pick their 3D seat,' : ''} and RSVP without an
              account.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button asChild size="sm" variant="ghost">
              <a href={inviteUrl} target="_blank" rel="noreferrer">
                Preview <ExternalLink className="size-3.5" />
              </a>
            </Button>
            <Button size="sm" variant="outline" onClick={copyInviteLink}>
              <Copy /> Copy link
            </Button>
          </div>
        </div>
        <Input
          className="mt-3"
          aria-label="Event invitation link"
          readOnly
          value={inviteUrl}
          onFocus={(evt) => evt.target.select()}
        />
      </section>

      <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-4">
        {[
          ['Registered', `${event.registered}/${event.capacity}`, `${fill}% full`],
          [
            'Checked in',
            event.checked_in,
            `${event.registered ? Math.round((event.checked_in / event.registered) * 100) : 0}% turnout`,
          ],
          has3DSeats
            ? ['3D Seats Picked', `${seatedCount}/${totalSeats}`, `${seatedPct}% seated · ${openSeats} open`]
            : ['Waitlist', event.waitlisted, event.waitlisted ? 'seats open on cancellation' : 'no queue'],
          [
            'Budget',
            money(event.budget_actual),
            event.registered > 0
              ? `of ${money(event.budget_planned)} · ${money(Math.round(event.budget_actual / event.registered))}/guest`
              : `of ${money(event.budget_planned)} planned`,
          ],
        ].map(([label, value, note]) => (
          <div key={label} className="bg-card px-4 py-3">
            <div className="text-xs text-muted-foreground">{label}</div>
            <div className="num mt-1 font-display text-xl leading-none font-semibold">{value}</div>
            <div className="mt-1 text-xs text-muted-foreground">{note}</div>
          </div>
        ))}
      </div>

      <Tabs value={tab} onValueChange={switchTab} className="mt-7">
        <TabsList className="w-full justify-start overflow-x-auto sm:w-fit">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          {has3DSeats && (
            <TabsTrigger value="seats" className="gap-1.5">
              <Box className="size-3.5 text-cobalt" /> 3D Seat Map
              <span className="num rounded-full bg-cobalt/12 px-1.5 py-0.5 text-[10px] font-semibold text-cobalt">
                {seatedCount}/{totalSeats}
              </span>
            </TabsTrigger>
          )}
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
          {isOrganizerAccount && <TabsTrigger value="attendees">Attendees</TabsTrigger>}
          <TabsTrigger value="budget">Budget</TabsTrigger>
          {isOrganizerAccount && <TabsTrigger value="door">Door</TabsTrigger>}
          {isOrganizerAccount && (
            <TabsTrigger value="feedback" className="gap-1.5">
              <MessageSquareHeart className="size-3.5 text-apricot" /> Feedback
              {feedbackSummary.count > 0 && (
                <span className="num rounded-full bg-apricot/15 px-1.5 py-0.5 text-[10px] font-semibold text-apricot">
                  {feedbackSummary.count}
                </span>
              )}
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="overview" className="mt-5">
          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <section className="rounded-lg border bg-card p-5">
              <h2 className="text-base">About this event</h2>
              <p className="mt-2 text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
                {event.description ?? 'No description yet. Edit the event to add one.'}
              </p>

              <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
                <Meta label="Venue">{event.venue_name ?? 'Not set'}</Meta>
                <Meta label="City">{event.venue_city ?? '—'}</Meta>
                <Meta label="Capacity">{event.capacity}</Meta>
                <Meta label="Starts">{dateTime(event.starts_at)}</Meta>
                <Meta label="Ends">{dateTime(event.ends_at)}</Meta>
                <Meta label="Seats left">{Math.max(0, event.capacity - event.registered)}</Meta>
              </dl>

              <div className="mt-6">
                <div className="flex items-baseline justify-between text-xs text-muted-foreground">
                  <span>Capacity filled</span>
                  <span className="num">{fill}%</span>
                </div>
                <Progress value={fill} tone={fill >= 95 ? 'rose' : fill >= 70 ? 'apricot' : 'primary'} className="mt-1.5" />
              </div>
            </section>

            <section className="rounded-lg border bg-card">
              <header className="border-b px-4 py-3">
                <h2 className="text-sm font-semibold">Attendance log</h2>
              </header>
              <ul className="divide-y">
                {attendance.length === 0 && (
                  <li className="px-4 py-8 text-center text-sm text-muted-foreground">Nobody has scanned in yet.</li>
                )}
                {attendance.slice(0, 8).map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{entry.attendee_name}</span>
                      <span className="block text-xs text-muted-foreground capitalize">
                        {entry.action.replace('_', ' ')} · {entry.method}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{dateTime(entry.created_at)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </TabsContent>

        {has3DSeats && (
          <TabsContent value="seats" className="mt-5">
            {!fullscreenSeats && seatMapPanel}
          </TabsContent>
        )}

        <TabsContent value="schedule" className="mt-5">
          <div className="rounded-lg border bg-card">
            <header className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="text-sm font-semibold">Agenda</h2>
              {isOrganizerAccount && (
                <Button size="sm" variant="outline" onClick={() => setAddingSession(true)}>
                  <Plus /> Add slot
                </Button>
              )}
            </header>

            {sessions.length === 0 ? (
              <div className="p-4">
                <Empty
                  title="No agenda yet"
                  body="Lay out the day: doors, talks, breaks, the last set. Each slot gets a room and a time."
                  action={
                    isOrganizerAccount ? (
                      <Button size="sm" onClick={() => setAddingSession(true)}>
                        Add the first slot
                      </Button>
                    ) : null
                  }
                />
              </div>
            ) : (
              <div className="grid gap-6 p-4">
                {groupedSessions.map((group) => (
                  <div key={group.day}>
                    <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground">{group.day}</h3>
                    <ol className="relative border-l border-border pl-4">
                      {group.items.map((session) => (
                        <li key={session.id} className="relative pb-5 last:pb-0">
                          <span className="absolute top-1.5 -left-[21px] size-2 rounded-full border border-background bg-cobalt" />
                          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                            <span className="num font-mono text-xs text-muted-foreground">
                              {timeOnly(session.starts_at)}–{timeOnly(session.ends_at)}
                            </span>
                            <span className="text-sm font-medium">{session.title}</span>
                            {session.room && <Badge variant="outline">{session.room}</Badge>}
                            {isOrganizerAccount && (
                              <button
                                type="button"
                                onClick={() => removeSession(session.id)}
                                className="ml-auto text-muted-foreground hover:text-destructive"
                                aria-label={`Remove ${session.title}`}
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            )}
                          </div>
                          {session.speaker && (
                            <p className="mt-0.5 text-xs text-muted-foreground">{session.speaker}</p>
                          )}
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            )}
          </div>
        </TabsContent>

        {isOrganizerAccount && (
          <TabsContent value="attendees" className="mt-5">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, seat or ticket code"
                className="max-w-xs"
                aria-label="Search attendees"
              />
              <span className="text-xs text-muted-foreground">
                {filteredAttendees.length} of {attendees.length}
              </span>
              <Button size="sm" className="ml-auto" onClick={() => setAddingAttendee(true)}>
                <UserPlus /> Add attendee
              </Button>
            </div>
            <div className="overflow-hidden rounded-lg border bg-card">
              <AttendeeTable
                attendees={filteredAttendees}
                onChanged={() => {
                  attendeeList.reload();
                  detail.reload();
                }}
              />
            </div>
          </TabsContent>
        )}

        <TabsContent value="budget" className="mt-5">
          <BudgetTable
            eventId={id}
            items={budget}
            registered={event.registered}
            checkedIn={event.checked_in}
            onChanged={detail.reload}
            readOnly={!isOrganizerAccount}
          />
        </TabsContent>

        {isOrganizerAccount && (
          <TabsContent value="door" className="mt-5">
            <CheckinPanel eventId={id} />
          </TabsContent>
        )}

        {isOrganizerAccount && (
          <TabsContent value="feedback" className="mt-5">
            {feedbackSummary.count === 0 ? (
              <Empty
                title="No attendee feedback yet"
                body="Once guests rate this event from their digital pass or public invitation link, their scores and highlights appear here."
              />
            ) : (
              <div className="grid gap-6">
                {/* Summary Card: Average Score + 5-to-1 Distribution + Top Tags */}
                <section className="grid gap-6 rounded-2xl border border-border bg-card p-5 shadow-xs lg:grid-cols-[15rem_1fr_1fr]">
                  <div className="flex flex-col justify-center rounded-xl border border-border bg-paper-sunk/40 p-4 text-center lg:text-left">
                    <span className="num text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                      Average Rating
                    </span>
                    <div className="num mt-2 flex items-baseline justify-center gap-1.5 lg:justify-start">
                      <span className="font-display text-4xl leading-none font-semibold text-foreground">
                        {Number(feedbackSummary.averageRating ?? 0).toFixed(1)}
                      </span>
                      <span className="text-sm text-muted-foreground">/ 5.0</span>
                    </div>
                    <div className="mt-2 flex justify-center lg:justify-start">
                      <StarRatingDisplay rating={feedbackSummary.averageRating ?? 0} size="md" />
                    </div>
                    <p className="num mt-2 text-xs text-muted-foreground">
                      {feedbackSummary.count} verified response{feedbackSummary.count === 1 ? '' : 's'}
                    </p>
                  </div>

                  {/* 5-to-1 Rating Distribution Bars */}
                  <div className="grid content-center gap-2">
                    <span className="num text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                      Rating Breakdown
                    </span>
                    {[5, 4, 3, 2, 1].map((stars) => {
                      const count = feedbackSummary.distribution?.[stars] ?? 0;
                      const pct = feedbackSummary.count > 0 ? Math.round((count / feedbackSummary.count) * 100) : 0;
                      return (
                        <div key={stars} className="grid grid-cols-[2.25rem_1fr_2.5rem] items-center gap-2.5 text-xs">
                          <span className="num inline-flex items-center gap-0.5 font-medium text-foreground">
                            {stars}
                            <Star className="size-3 fill-apricot text-apricot" />
                          </span>
                          <span className="h-2 overflow-hidden rounded-full bg-paper-sunk">
                            <span
                              className="block h-full rounded-full bg-apricot transition-[width] duration-300"
                              style={{ width: `${count > 0 ? Math.max(4, pct) : 0}%` }}
                            />
                          </span>
                          <span className="num text-right text-muted-foreground">{count}</span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Top Highlight Tags */}
                  <div className="flex flex-col justify-center gap-2.5 border-t border-border pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
                    <span className="num text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                      Top Highlights
                    </span>
                    {feedbackSummary.topTags?.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {feedbackSummary.topTags.map((item) => (
                          <span
                            key={item.tag}
                            className="inline-flex items-center gap-1.5 rounded-full border border-cobalt/25 bg-cobalt/[0.06] px-3 py-1 text-xs font-medium text-foreground"
                          >
                            {item.tag}
                            <span className="num text-[11px] font-semibold text-cobalt">{item.count}</span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">No highlight tags selected yet.</p>
                    )}
                  </div>
                </section>

                {/* Chronological Attendee Feedback List */}
                <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
                  <header className="flex items-center justify-between border-b border-border bg-paper-sunk/40 px-5 py-3">
                    <h2 className="text-sm font-semibold text-foreground">Attendee Responses</h2>
                    <span className="num text-xs text-muted-foreground">{feedbackList.length} total</span>
                  </header>
                  <ul className="divide-y divide-border">
                    {feedbackList.map((entry) => (
                      <li key={entry.id} className="grid gap-2.5 px-5 py-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <StarRatingDisplay rating={entry.rating} size="sm" />
                            <span className="text-sm font-semibold text-foreground">{entry.attendeeName}</span>
                            {entry.checkedIn && (
                              <Badge variant="press" className="text-[10px]">
                                Checked In
                              </Badge>
                            )}
                            {entry.seatLabel && (
                              <Badge variant="outline" className="num border-cobalt/25 bg-cobalt/[0.06] text-[10px] text-cobalt">
                                {entry.seatLabel}
                              </Badge>
                            )}
                          </div>
                          <span className="num text-xs text-muted-foreground">{dateTime(entry.updatedAt)}</span>
                        </div>

                        {entry.tags?.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {entry.tags.map((tag) => (
                              <Badge key={tag} variant="outline" className="bg-paper-sunk/40 text-[11px]">
                                {tag}
                              </Badge>
                            ))}
                          </div>
                        )}

                        {entry.comment && (
                          <p className="max-w-prose text-sm leading-relaxed text-foreground/90">{entry.comment}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            )}
          </TabsContent>
        )}
      </Tabs>

      {/* Fullscreen Organizer 3D Seat Map Portal */}
      {fullscreenSeats && seatMapPanel ? createPortal(seatMapPanel, document.body) : null}

      <EventFormDialog
        open={editing}
        onOpenChange={setEditing}
        event={event}
        venues={venues.data?.venues ?? []}
        onSaved={() => detail.reload()}
      />
      <SessionDialog
        open={addingSession}
        onOpenChange={setAddingSession}
        eventId={id}
        onSaved={() => detail.reload()}
      />
      <AddAttendeeDialog
        open={addingAttendee}
        onOpenChange={setAddingAttendee}
        eventId={id}
        onSaved={() => {
          attendeeList.reload();
          detail.reload();
        }}
      />
      <AnnounceDialog open={announcing} onOpenChange={setAnnouncing} eventId={id} />
    </div>
  );
}
