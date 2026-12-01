import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';

import EventFormDialog from '@/components/event-form.jsx';
import { Empty, ErrorNote, EventTicket, PageHeader, PageLoading } from '@/components/shared.jsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/session';
import { cn } from '@/lib/utils';

const STATUS_FILTERS = [
  ['all', 'Everything'],
  ['draft', 'Draft'],
  ['published', 'Published'],
  ['live', 'Live'],
  ['completed', 'Completed'],
];

export default function EventsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState('all');
  const [scope, setScope] = useState('all');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const params = new URLSearchParams();
  if (debounced) params.set('q', debounced);
  if (isAdmin && status !== 'all') params.set('status', status);
  if (!isAdmin && scope === 'mine') params.set('scope', 'mine');

  const list = useApi(`/api/events?${params.toString()}`);
  const venues = useApi('/api/venues');
  const events = list.data?.events ?? [];

  return (
    <div className="reveal">
      <PageHeader
        title={isAdmin ? 'Events' : 'Discover events'}
        description={
          isAdmin
            ? 'Every event in the workspace, from first draft to the night it runs.'
            : 'Everything currently open for registration.'
        }
        meta={<span>{events.length} event{events.length === 1 ? '' : 's'}</span>}
      >
        {isAdmin && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus /> New event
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
            className="pl-8"
            aria-label="Search events"
          />
        </div>

        {isAdmin ? (
          <>
            <div className="flex flex-wrap gap-1">
              {STATUS_FILTERS.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setStatus(value)}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-xs transition-colors',
                    status === value
                      ? 'border-cobalt/30 bg-cobalt/10 font-medium text-cobalt'
                      : 'border-border text-muted-foreground hover:bg-accent',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="flex gap-1">
            {[
              ['all', 'All events'],
              ['mine', 'My registrations'],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setScope(value)}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-xs transition-colors',
                  scope === value
                    ? 'border-cobalt/30 bg-cobalt/10 font-medium text-cobalt'
                    : 'border-border text-muted-foreground hover:bg-accent',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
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
              : isAdmin
                ? 'Create the first event and the schedule, guest list and budget follow it.'
                : 'No events are open right now. Check back soon.'
          }
          action={
            isAdmin && !debounced ? (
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
              {!isAdmin && event.isRegistered && (
                <div className="hairline mx-4 py-2 text-xs font-medium text-press">You are registered</div>
              )}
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
