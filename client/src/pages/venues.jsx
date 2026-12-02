import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Empty, ErrorNote, PageHeader, PageLoading } from '@/components/shared.jsx';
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
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { money, toCents } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/session';

function VenueDialog({ open, onOpenChange, venue, onSaved }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(submitEvent) {
    submitEvent.preventDefault();
    setPending(true);
    setError('');
    const form = new FormData(submitEvent.currentTarget);
    const body = {
      name: form.get('name'),
      address: form.get('address') || null,
      city: form.get('city') || null,
      capacity: Number(form.get('capacity') || 0),
      contactName: form.get('contactName') || null,
      contactPhone: form.get('contactPhone') || null,
      hourlyRateCents: toCents(form.get('hourlyRate')),
      notes: form.get('notes') || null,
    };
    try {
      if (venue) await api(`/api/venues/${venue.id}`, { method: 'PATCH', body });
      else await api('/api/venues', { method: 'POST', body });
      toast.success(venue ? 'Venue updated' : 'Venue added');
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
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{venue ? 'Edit venue' : 'Add a venue'}</DialogTitle>
          <DialogDescription>Capacity here is the room's limit, used to sanity-check an event.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1.5">
            <Label htmlFor="venue-name">Name</Label>
            <Input id="venue-name" name="name" defaultValue={venue?.name ?? ''} required autoFocus />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="venue-address">Address</Label>
              <Input id="venue-address" name="address" defaultValue={venue?.address ?? ''} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="venue-city">City</Label>
              <Input id="venue-city" name="city" defaultValue={venue?.city ?? ''} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="venue-capacity">Capacity</Label>
              <Input id="venue-capacity" name="capacity" type="number" min={0} defaultValue={venue?.capacity ?? 0} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="venue-rate">Rate per day (USD)</Label>
              <Input
                id="venue-rate"
                name="hourlyRate"
                type="number"
                min={0}
                step="0.01"
                defaultValue={(venue?.hourly_rate_cents ?? 0) / 100}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="venue-contact">Contact</Label>
              <Input id="venue-contact" name="contactName" defaultValue={venue?.contact_name ?? ''} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="venue-phone">Phone</Label>
              <Input id="venue-phone" name="contactPhone" defaultValue={venue?.contact_phone ?? ''} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="venue-notes">Notes</Label>
            <Textarea
              id="venue-notes"
              name="notes"
              rows={3}
              defaultValue={venue?.notes ?? ''}
              placeholder="Load-in access, rigging limits, what the rate includes."
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving…' : venue ? 'Save changes' : 'Add venue'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function VenuesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const list = useApi('/api/venues');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const venues = list.data?.venues ?? [];

  async function remove(venue) {
    if (!window.confirm(`Remove ${venue.name}? Events keep running, they just lose the venue link.`)) return;
    try {
      await api(`/api/venues/${venue.id}`, { method: 'DELETE' });
      toast.success('Venue removed');
      list.reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="reveal">
      <PageHeader
        title="Venues"
        description="The rooms you book. Capacity here is the hard limit, not a suggestion."
        meta={<span>{venues.length} venue{venues.length === 1 ? '' : 's'} on file</span>}
      >
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus /> Add venue
        </Button>
      </PageHeader>

      <ErrorNote error={list.error} />

      {list.loading && !list.data ? (
        <PageLoading rows={3} />
      ) : venues.length === 0 ? (
        <Empty
          title="No venues yet"
          body="Add the rooms you work with so events can be attached to a real place with a real capacity."
          action={
            <Button size="sm" onClick={() => setCreating(true)}>
              Add the first venue
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {venues.map((venue) => (
            <article key={venue.id} className="flex flex-col rounded-lg border bg-card">
              <div className="flex items-start justify-between gap-2 p-4 pb-3">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold">{venue.name}</h2>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                    <MapPin className="size-3" />
                    {[venue.address, venue.city].filter(Boolean).join(', ') || 'No address yet'}
                  </p>
                </div>
                <div className="flex shrink-0 gap-0.5">
                  <Button variant="ghost" size="icon" className="size-7" onClick={() => setEditing(venue)} aria-label={`Edit ${venue.name}`}>
                    <Pencil />
                  </Button>
                  {isAdmin && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 text-muted-foreground hover:text-destructive"
                      onClick={() => remove(venue)}
                      aria-label={`Remove ${venue.name}`}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </div>

              <div className="hairline mx-4" />

              <dl className="grid grid-cols-3 gap-2 px-4 py-3 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Capacity</dt>
                  <dd className="num mt-0.5 font-medium">{venue.capacity}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Day rate</dt>
                  <dd className="num mt-0.5 font-medium">{money(venue.hourly_rate_cents)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Events</dt>
                  <dd className="num mt-0.5 font-medium">{venue.event_count}</dd>
                </div>
              </dl>

              {venue.notes && <p className="px-4 pb-3 text-xs leading-relaxed text-muted-foreground">{venue.notes}</p>}

              <div className="mt-auto flex items-center justify-between gap-2 border-t px-4 py-2.5">
                <Badge variant={venue.upcoming_count > 0 ? 'primary' : 'muted'}>
                  {venue.upcoming_count > 0 ? `${venue.upcoming_count} upcoming` : 'Nothing booked'}
                </Badge>
                <Link to="/app/events" className="text-xs text-cobalt hover:underline">
                  View events
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}

      <VenueDialog open={creating} onOpenChange={setCreating} onSaved={list.reload} />
      <VenueDialog
        open={Boolean(editing)}
        onOpenChange={(open) => !open && setEditing(null)}
        venue={editing}
        onSaved={list.reload}
      />
    </div>
  );
}
