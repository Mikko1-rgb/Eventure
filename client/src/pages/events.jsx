import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';

import EventFormDialog from '@/components/event-form.jsx';
import { Empty, ErrorNote, EventTicket, PageHeader, PageLoading } from '@/components/shared.jsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useApi } from '@/lib/hooks';
import { isOrganizer, useAuth } from '@/lib/session';
import { cn } from '@/lib/utils';

const STATUS_FILTERS = [
  ['all', 'Everything'],
  ['draft', 'Draft'],
  ['published', 'Published'],
  ['live', 'Live'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled'],
];

export default function EventsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isOrganizerAccount = isOrganizer(user);

  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState('all');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const params = new URLSearchParams();
  if (debounced) params.set('q', debounced);
  if (isOrganizerAccount && status !== 'all') params.set('status', status);

  const list = useApi(`/api/events?${params.toString()}`);
  const venues = useApi('/api/venues');
  const events = list.data?.events ?? [];

  return (
    <div className="reveal">
      <PageHeader
        title="Events"
        description={
          'Every event in the workspace, from first draft to the night it runs.'
        }
        meta={<span>{events.length} event{events.length === 1 ? '' : 's'}</span>}
      >
        {isOrganizerAccount && (
          <Button size="sm" className="group" onClick={() => setCreating(true)}>
            <Plus className="transition-transform duration-200 group-hover:scale-105" /> New event
          </Button>
        )}
      </PageHeader>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search events or venues"
            className="pl-8 transition-colors hover:border-primary/40"
            aria-label="Search events"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setStatus(value)}
              aria-pressed={status === value}
              className={cn(
                'hover-pill cursor-pointer rounded-full border px-3 py-1.5 text-xs',
                status === value
                  ? 'border-cobalt/35 bg-cobalt/10 font-medium text-cobalt shadow-[0_1px_4px_-1px_rgba(43,63,224,0.18)]'
                  : 'border-border bg-card/60 text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <ErrorNote error={list.error} />

      {list.loading && !list.data ? (
        <PageLoading rows={3} />
      ) : events.length === 0 ? (
        <Empty
          title={debounced ? 'No event matches that' : 'Nothing here yet'}
          body={
            debounced
              ? 'Try a shorter search, or clear the filters to see everything.'
              : 'Create the first event and the schedule, guest list and budget follow it.'
          }
          action={
            isOrganizerAccount && !debounced ? (
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus /> Create an event
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {events.map((event) => (
            <EventTicket key={event.id} event={event} href={`/app/events/${event.id}`}>
            </EventTicket>
          ))}
        </div>
      )}

      <EventFormDialog
        open={creating}
        onOpenChange={setCreating}
        venues={venues.data?.venues ?? []}
        onSaved={(event) => {
          list.reload();
          if (event) navigate(`/app/events/${event.id}`);
        }}
      />
    </div>
  );
}
