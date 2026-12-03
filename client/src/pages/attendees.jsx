import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Search } from 'lucide-react';
import { toast } from 'sonner';

import AttendeeTable from '@/components/attendee-table.jsx';
import { ErrorNote, PageHeader, PageLoading } from '@/components/shared.jsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { api } from '@/lib/api';
import { exportAttendeesCsv } from '@/lib/format';
import { useApi } from '@/lib/hooks';

const PAGE_SIZE = 100;

export default function AttendeesPage() {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [eventId, setEventId] = useState('all');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(0);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(query.trim());
      setPage(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const events = useApi('/api/events');
  const params = new URLSearchParams();
  if (debounced) params.set('q', debounced);
  if (eventId !== 'all') params.set('eventId', eventId);
  if (status !== 'all') params.set('status', status);
  params.set('limit', String(PAGE_SIZE));
  params.set('offset', String(page * PAGE_SIZE));

  const list = useApi(`/api/registrations/all?${params.toString()}`);
  const attendees = list.data?.registrations ?? [];
  const total = list.data?.total ?? attendees.length;
  const checkedIn = list.data?.checkedIn ?? attendees.filter((person) => person.checked_in_at && !person.checked_out_at).length;
  const waitlisted = list.data?.waitlisted ?? attendees.filter((person) => person.status === 'waitlisted').length;
  const start = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const end = Math.min(total, page * PAGE_SIZE + attendees.length);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  async function handleExport() {
    if (total === 0) return;
    setExporting(true);
    try {
      const all = [];
      let cursor = 0;
      while (cursor < total) {
        const exportParams = new URLSearchParams();
        if (debounced) exportParams.set('q', debounced);
        if (eventId !== 'all') exportParams.set('eventId', eventId);
        if (status !== 'all') exportParams.set('status', status);
        exportParams.set('limit', '500');
        exportParams.set('offset', String(cursor));
        const chunk = await api(`/api/registrations/all?${exportParams.toString()}`);
        const batch = chunk.registrations ?? [];
        all.push(...batch);
        if (batch.length < 500) break;
        cursor += batch.length;
      }
      exportAttendeesCsv(`eventure-attendees-${new Date().toISOString().slice(0, 10)}.csv`, all, {
        includeEvent: true,
      });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="reveal">
      <PageHeader
        title="Attendees"
        description="Every registration across every event, with the ticket code that opens the door."
        meta={
          <>
            <span>{total} registration{total === 1 ? '' : 's'}</span>
            <span aria-hidden>·</span>
            <span>{checkedIn} checked in</span>
            <span aria-hidden>·</span>
            <span>{waitlisted} on waitlists</span>
          </>
        }
      >
        <Button size="sm" variant="outline" disabled={total === 0 || exporting} onClick={handleExport}>
          <Download /> {exporting ? 'Exporting…' : 'Export CSV'}
        </Button>
      </PageHeader>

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

        <Select
          value={eventId}
          onValueChange={(value) => {
            setEventId(value);
            setPage(0);
          }}
        >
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

        <Select
          value={status}
          onValueChange={(value) => {
            setStatus(value);
            setPage(0);
          }}
        >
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
        <>
          <div className="overflow-hidden rounded-lg border bg-card">
            <AttendeeTable attendees={attendees} showEvent onChanged={list.reload} />
          </div>
          {total > PAGE_SIZE && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>
                Showing {start}–{end} of {total} · Page {page + 1} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page === 0 || list.loading}
                  onClick={() => setPage((current) => Math.max(0, current - 1))}
                >
                  <ChevronLeft /> Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={end >= total || list.loading}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next <ChevronRight />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
