import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, CircleCheck, Mail, MoreHorizontal, Ticket, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';
import { dateTime, statusLabel, statusTone } from '@/lib/format';

export default function AttendeeTable({ attendees, showEvent = false, onChanged }) {
  const [busy, setBusy] = useState(null);

  async function act(registration, run, successMessage) {
    setBusy(registration.id);
    try {
      const result = await run();
      const message = typeof successMessage === 'function' ? successMessage(result) : successMessage;
      if (message && typeof message === 'object' && 'type' in message) {
        toast[message.type](message.text);
      } else {
        toast.success(message);
      }
      onChanged?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  }

  if (!attendees?.length) {
    return (
      <div className="rounded-lg border border-dashed border-rule-strong/70 px-6 py-10 text-center text-sm text-muted-foreground">
        No attendees match that yet.
      </div>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Attendee</TableHead>
          {showEvent && <TableHead>Event</TableHead>}
          <TableHead>Type</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Ticket</TableHead>
          <TableHead>Checked in</TableHead>
          <TableHead className="w-10" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {attendees.map((person) => {
          const isCheckedIn = Boolean(person.checked_in_at && !person.checked_out_at);
          const canCheckIn = person.status !== 'cancelled' && person.status !== 'waitlisted';
          return (
            <TableRow key={person.id} className={busy === person.id ? 'opacity-60' : undefined}>
              <TableCell>
                <div className="font-medium">{person.attendee_name}</div>
                <div className="text-xs text-muted-foreground">{person.attendee_email}</div>
              </TableCell>
              {showEvent && (
                <TableCell>
                  <Link to={`/app/events/${person.event_id}`} className="text-sm hover:text-cobalt">
                    {person.event_title}
                  </Link>
                </TableCell>
              )}
              <TableCell>
                <Badge variant="outline" className="capitalize">
                  {person.ticket_type}
                </Badge>
              </TableCell>
              <TableCell>
                <Badge variant={statusTone[person.status] ?? 'muted'}>{statusLabel[person.status] ?? person.status}</Badge>
              </TableCell>
              <TableCell>
                <span className="font-mono text-[11px] text-muted-foreground">{person.ticket_code}</span>
              </TableCell>
              <TableCell className="text-xs text-muted-foreground">
                {isCheckedIn ? (
                  <span className="text-press">{dateTime(person.checked_in_at)}</span>
                ) : person.checked_out_at ? (
                  <span>Out · {dateTime(person.checked_out_at)}</span>
                ) : (
                  '—'
                )}
              </TableCell>
              <TableCell>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="size-7" aria-label={`Actions for ${person.attendee_name}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuLabel>Attendee</DropdownMenuLabel>
                    {isCheckedIn ? (
                      <DropdownMenuItem
                        onSelect={() =>
                          act(
                            person,
                            () => api(`/api/registrations/${person.id}/checkout`, { method: 'POST' }),
                            `${person.attendee_name} checked out`,
                          )
                        }
                      >
                        <Undo2 /> Check out
                      </DropdownMenuItem>
                    ) : canCheckIn ? (
                      <DropdownMenuItem
                        onSelect={() =>
                          act(
                            person,
                            () => api(`/api/registrations/${person.id}/checkin`, { method: 'POST' }),
                            `${person.attendee_name} checked in`,
                          )
                        }
                      >
                        <CircleCheck /> Check in
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem asChild>
                      <Link to={`/app/tickets/${person.id}`}>
                        <Ticket /> View ticket
                      </Link>
                    </DropdownMenuItem>
                    {person.status !== 'cancelled' && (
                      <DropdownMenuItem
                        onSelect={() =>
                          act(
                            person,
                            () => api(`/api/registrations/${person.id}/resend`, { method: 'POST' }),
                            (res) =>
                              res?.emailDelivery?.sent
                                ? { type: 'success', text: `Ticket emailed to ${person.attendee_email}` }
                                : { type: 'warning', text: res?.emailDelivery?.message ?? 'Email could not be sent' },
                          )
                        }
                      >
                        <Mail /> Resend ticket email
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    {person.status !== 'cancelled' && (
                      <>
                        <DropdownMenuItem
                          onSelect={() =>
                            act(
                              person,
                              () =>
                                api(`/api/events/attendees/${person.id}`, {
                                  method: 'PATCH',
                                  body: { status: person.status === 'waitlisted' ? 'confirmed' : 'waitlisted' },
                                }),
                              (res) => {
                                if (person.status === 'waitlisted') return 'Moved to confirmed';
                                return res?.promoted
                                  ? `Moved to waitlist · ${res.promotedAttendee} moved off waitlist`
                                  : 'Moved to the waitlist';
                              },
                            )
                          }
                        >
                          {person.status === 'waitlisted' ? 'Confirm the seat' : 'Move to waitlist'}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() =>
                            act(
                              person,
                              () => api(`/api/registrations/${person.id}/cancel`, { method: 'POST' }),
                              (res) =>
                                res?.promoted
                                  ? `${person.attendee_name} cancelled · ${res.promotedAttendee} moved off waitlist`
                                  : `${person.attendee_name} cancelled`,
                            )
                          }
                        >
                          <Ban /> {person.status === 'waitlisted' ? 'Cancel waitlist entry' : 'Cancel & promote waitlist'}
                        </DropdownMenuItem>
                      </>
                    )}
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() =>
                        act(
                          person,
                          () => api(`/api/events/attendees/${person.id}`, { method: 'DELETE' }),
                          (res) =>
                            res?.promoted
                              ? `Registration removed · ${res.promotedAttendee} moved off waitlist`
                              : 'Registration removed',
                        )
                      }
                    >
                      <Trash2 /> Remove
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
