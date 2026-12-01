import { useEffect, useState } from 'react';
import { toast } from 'sonner';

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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { toInputDateTime } from '@/lib/format';

const CATEGORIES = ['conference', 'workshop', 'meetup', 'festival', 'concert', 'expo', 'sports', 'other'];
const STATUSES = [
  ['draft', 'Draft'],
  ['published', 'Published'],
  ['live', 'Live now'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled'],
];
const ACCENTS = [
  ['indigo', 'Cobalt', 'bg-cobalt'],
  ['rose', 'Rose', 'bg-rose'],
  ['amber', 'Apricot', 'bg-apricot'],
  ['teal', 'Press', 'bg-press'],
  ['slate', 'Ink', 'bg-ink-faint'],
];

function defaultTimes(event) {
  if (event) {
    return { startsAt: toInputDateTime(event.starts_at), endsAt: toInputDateTime(event.ends_at) };
  }
  const start = new Date();
  start.setDate(start.getDate() + 14);
  start.setHours(18, 0, 0, 0);
  const end = new Date(start);
  end.setHours(22, 0, 0, 0);
  return { startsAt: toInputDateTime(start), endsAt: toInputDateTime(end) };
}

export default function EventFormDialog({ open, onOpenChange, event = null, venues = [], onSaved }) {
  const fallback = defaultTimes(event);
  const [category, setCategory] = useState(event?.category ?? 'conference');
  const [status, setStatus] = useState(event?.status ?? 'draft');
  const [venueId, setVenueId] = useState(event?.venue_id || '__none__');
  const [accent, setAccent] = useState(event?.accent ?? 'indigo');
  const [capacity, setCapacity] = useState(String(event?.capacity ?? 100));
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  // Reopening for a different event has to reset the controlled pickers.
  useEffect(() => {
    setCategory(event?.category ?? 'conference');
    setStatus(event?.status ?? 'draft');
    setVenueId(event?.venue_id || '__none__');
    setAccent(event?.accent ?? 'indigo');
    setCapacity(String(event?.capacity ?? 100));
    setError('');
  }, [event, open]);

  const selectedVenue = venues.find((venue) => venue.id === venueId);
  const overVenueCapacity =
    selectedVenue && selectedVenue.capacity > 0 && Number(capacity || 0) > selectedVenue.capacity;

  async function submit(submitEvent) {
    submitEvent.preventDefault();
    setPending(true);
    setError('');

    const form = new FormData(submitEvent.currentTarget);
    const startsRaw = form.get('startsAt');
    const endsRaw = form.get('endsAt');

    const body = {
      title: form.get('title'),
      summary: form.get('summary') || null,
      description: form.get('description') || null,
      category,
      status,
      accent,
      venueId: venueId && venueId !== '__none__' ? venueId : null,
      capacity: Number(capacity || 0),
      startsAt: startsRaw ? new Date(startsRaw).toISOString() : undefined,
      endsAt: endsRaw ? new Date(endsRaw).toISOString() : undefined,
    };

    try {
      const saved = event
        ? await api(`/api/events/${event.id}`, { method: 'PATCH', body })
        : await api('/api/events', { method: 'POST', body });
      toast.success(event ? 'Event updated' : 'Event created');
      onOpenChange(false);
      onSaved?.(saved.event);
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{event ? 'Edit event' : 'Create an event'}</DialogTitle>
          <DialogDescription>
            {event ? 'Changes apply immediately, including to the public listing.' : 'Start with the shape of the day. You can add the agenda and budget next.'}
          </DialogDescription>
        </DialogHeader>

        <form key={event?.id ?? (open ? 'new' : 'closed')} className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="event-title">Title</Label>
            <Input id="event-title" name="title" defaultValue={event?.title ?? ''} required autoFocus />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="event-summary">One-line summary</Label>
            <Input
              id="event-summary"
              name="summary"
              defaultValue={event?.summary ?? ''}
              placeholder="What this is, in a sentence someone would repeat."
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="event-description">Description</Label>
            <Textarea
              id="event-description"
              name="description"
              rows={3}
              defaultValue={event?.description ?? ''}
              placeholder="What people should know before they arrive."
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Category</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((value) => (
                    <SelectItem key={value} value={value} className="capitalize">
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-1.5">
              <Label>Venue</Label>
              <Select value={venueId} onValueChange={setVenueId}>
                <SelectTrigger>
                  <SelectValue placeholder="No venue yet" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">No venue yet</SelectItem>
                  {venues.map((venue) => (
                    <SelectItem key={venue.id} value={venue.id}>
                      {venue.name}
                      {venue.city ? ` — ${venue.city}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="event-start">Starts</Label>
              <Input id="event-start" name="startsAt" type="datetime-local" defaultValue={fallback.startsAt} required />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="event-end">Ends</Label>
              <Input id="event-end" name="endsAt" type="datetime-local" defaultValue={fallback.endsAt} required />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="event-capacity">Capacity</Label>
              <Input
                id="event-capacity"
                name="capacity"
                type="number"
                min={0}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
              {overVenueCapacity && (
                <p className="text-xs text-apricot">
                  Exceeds {selectedVenue.name}&apos;s capacity ({selectedVenue.capacity}).
                </p>
              )}
            </div>

            <div className="grid gap-1.5">
              <Label>Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label>Stub colour</Label>
            <div className="flex flex-wrap gap-2">
              {ACCENTS.map(([value, label, swatch]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setAccent(value)}
                  aria-pressed={accent === value}
                  className={cn(
                    'flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors',
                    accent === value ? 'border-cobalt bg-cobalt/8 text-cobalt' : 'border-border hover:bg-accent',
                  )}
                >
                  <span className={cn('size-2.5 rounded-full', swatch)} />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p className="rounded-md border border-destructive/30 bg-destructive/8 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving…' : event ? 'Save changes' : 'Create event'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
