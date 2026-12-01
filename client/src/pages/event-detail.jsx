import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Copy, Megaphone, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import { toast } from 'sonner';

import AttendeeTable from '@/components/attendee-table.jsx';
import BudgetTable from '@/components/budget-table.jsx';
import CheckinPanel from '@/components/checkin-panel.jsx';
import EventFormDialog from '@/components/event-form.jsx';
import { Empty, ErrorNote, PageLoading } from '@/components/shared.jsx';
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
import { useApi } from '@/lib/hooks';
import { isOrganizer, useAuth } from '@/lib/session';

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
  const { user } = useAuth();
  const isOrganizerAccount = isOrganizer(user);

  const detail = useApi(`/api/events/${id}`);
  const venues = useApi('/api/venues');
  const attendeeList = useApi(isOrganizerAccount ? `/api/events/${id}/attendees` : null);

  const [tab, setTab] = useState('overview');
  const [editing, setEditing] = useState(false);
  const [addingSession, setAddingSession] = useState(false);
  const [addingAttendee, setAddingAttendee] = useState(false);
  const [announcing, setAnnouncing] = useState(false);
  const [search, setSearch] = useState('');

  const event = detail.data?.event;
  const sessions = detail.data?.sessions ?? [];
  const budget = detail.data?.budget ?? [];
  const attendance = detail.data?.attendance ?? [];
  const attendees = attendeeList.data?.attendees ?? [];

  const filteredAttendees = useMemo(() => {
    const all = attendeeList.data?.attendees ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return all;
    return all.filter(
      (person) =>
        person.attendee_name.toLowerCase().includes(term) ||
        person.attendee_email.toLowerCase().includes(term) ||
        person.ticket_code.toLowerCase().includes(term),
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
  const inviteUrl = `${window.location.origin}/invite/${encodeURIComponent(event.slug)}`;

  async function copyInviteLink() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      toast.success('Invitation link copied');
    } catch {
      toast.error('Could not copy the link. Select and copy it from the field.');
    }
  }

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
            {event.status === 'live' && <span className="pulse-dot" aria-label="happening now" />}
          </div>
          <h1 className="mt-2 text-[clamp(1.7rem,3.4vw,2.4rem)] leading-[1.05]">{event.title}</h1>
          <p className="mt-2 max-w-[64ch] text-sm text-muted-foreground">{event.summary}</p>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {event.venue_name ?? 'Venue to be confirmed'} · {range(event.starts_at, event.ends_at)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <>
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
          </>
        </div>
      </div>

      <section className="mt-5 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Invitation link</h2>
            <p className="mt-1 text-xs text-muted-foreground">Anyone with this link can view the event and RSVP without an account.</p>
          </div>
          <Button size="sm" variant="outline" onClick={copyInviteLink}>
            <Copy /> Copy link
          </Button>
        </div>
        <Input className="mt-3" aria-label="Event invitation link" readOnly value={inviteUrl} onFocus={(event) => event.target.select()} />
      </section>

      <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-4">
        {[
          ['Registered', `${event.registered}/${event.capacity}`, `${fill}% full`],
          ['Checked in', event.checked_in, `${event.registered ? Math.round((event.checked_in / event.registered) * 100) : 0}% turnout`],
          ['Waitlist', event.waitlisted, event.waitlisted ? 'seats open on cancellation' : 'no queue'],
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

      <Tabs value={tab} onValueChange={setTab} className="mt-7">
        <TabsList className="w-full justify-start overflow-x-auto sm:w-fit">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
          {isOrganizerAccount && <TabsTrigger value="attendees">Attendees</TabsTrigger>}
          <TabsTrigger value="budget">Budget</TabsTrigger>
          {isOrganizerAccount && <TabsTrigger value="door">Door</TabsTrigger>}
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
                placeholder="Search name, email or ticket code"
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
      </Tabs>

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
