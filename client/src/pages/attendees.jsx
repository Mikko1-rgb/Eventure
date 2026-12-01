import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';

import AttendeeTable from '@/components/attendee-table.jsx';
import { ErrorNote, PageHeader, PageLoading } from '@/components/shared.jsx';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useApi } from '@/lib/hooks';

export default function AttendeesPage() {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [eventId, setEventId] = useState('all');
  const [status, setStatus] = useState('all');

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const events = useApi('/api/events');
  const params = new URLSearchParams();
  if (debounced) params.set('q', debounced);
  if (eventId !== 'all') params.set('eventId', eventId);
  if (status !== 'all') params.set('status', status);

  const list = useApi(`/api/registrations/all?${params.toString()}`);
  const attendees = list.data?.registrations ?? [];
  const checkedIn = attendees.filter((person) => person.checked_in_at && !person.checked_out_at).length;
  const waitlisted = attendees.filter((person) => person.status === 'waitlisted').length;

  return (
    <div className="reveal">
      <PageHeader
        title="Attendees"
        description="Every registration across every event, with the ticket code that opens the door."
        meta={
          <>
            <span>{attendees.length} registrations</span>
            <span aria-hidden>·</span>
            <span>{checkedIn} checked in</span>
            <span aria-hidden>·</span>
            <span>{waitlisted} on waitlists</span>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, email or ticket code"
            className="pl-8"
            aria-label="Search attendees"
          />
        </div>

        <Select value={eventId} onValueChange={setEventId}>
          <SelectTrigger className="w-52">
            <SelectValue placeholder="All events" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All events</SelectItem>
            {(events.data?.events ?? []).map((event) => (
              <SelectItem key={event.id} value={event.id}>
                {event.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any status</SelectItem>
            <SelectItem value="confirmed">Confirmed</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="waitlisted">Waitlisted</SelectItem>
            <SelectItem value="cancelled">Cancelled</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <ErrorNote error={list.error} />

      {list.loading && !list.data ? (
        <PageLoading rows={4} />
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <AttendeeTable attendees={attendees} showEvent onChanged={list.reload} />
        </div>
      )}
    </div>
  );
}
