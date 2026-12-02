import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Check,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  LocateFixed,
  Mail,
  MapPin,
  Navigation,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { money, toCents } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/session';
import { cn } from '@/lib/utils';

const RADIUS_OPTIONS = [
  { value: '1000', label: '1 km' },
  { value: '3000', label: '3 km' },
  { value: '5000', label: '5 km' },
  { value: '10000', label: '10 km' },
];

const CATEGORY_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'conference', label: 'Event & Conference' },
  { value: 'community', label: 'Community & Arts' },
  { value: 'hotel', label: 'Hotels' },
  { value: 'creative', label: 'Coworking' },
];

const QUICK_AREAS = ['Makati, Metro Manila', 'Bonifacio Global City', 'Cebu City', 'San Francisco'];

const CATEGORY_BADGE_TONE = {
  conference: 'primary',
  community: 'press',
  hotel: 'apricot',
  creative: 'rose',
  all: 'muted',
};

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters)} m away`;
  return `${(meters / 1000).toFixed(1)} km away`;
}

function formatWebsiteHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

function buildInquiryText(venue, organizerName) {
  const sender = organizerName?.trim() || 'Event Organizer';
  return [
    `Hi ${venue.name} team,`,
    '',
    'I am reaching out via Eventure to inquire about booking your space for an upcoming event.',
    '',
    'Could you share:',
    '- Available room capacities and seating layouts',
    '- Standard rental rates, packages, and AV/catering policies',
    '- Upcoming availability for a site visit or hold',
    '',
    'Thank you,',
    sender,
  ].join('\n');
}

function buildMailtoHref(venue, organizerName) {
  const subject = `Event Venue Booking Inquiry — ${venue.name}`;
  const body = buildInquiryText(venue, organizerName);
  return `mailto:${venue.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function buildImportNotes(venue) {
  const lines = [`Category: ${venue.category}`];
  if (venue.email) lines.push(`Email: ${venue.email}`);
  if (venue.website) lines.push(`Website: ${venue.website}`);
  if (venue.openingHours) lines.push(`Hours: ${venue.openingHours}`);
  lines.push(`OpenStreetMap: ${venue.osmUrl}`);
  return lines.join('\n');
}

function inferCityFromCenter(label) {
  if (!label || /^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(label)) return null;
  const first = label.split(',')[0]?.trim();
  return first || null;
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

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
              <Label htmlFor="venue-rate">Rate per day (PHP)</Label>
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

function DiscoverySkeletonGrid() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-live="polite">
      {Array.from({ length: 6 }).map((_, index) => (
        <div
          key={index}
          className="flex flex-col gap-3 rounded-lg border border-border/70 bg-card/70 p-4 animate-pulse"
          style={{ animationDelay: `${index * 60}ms` }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="h-5 w-3/5 rounded bg-muted" />
            <div className="h-5 w-20 rounded-full bg-muted" />
          </div>
          <div className="flex gap-2">
            <div className="h-4 w-24 rounded-full bg-muted" />
            <div className="h-4 w-20 rounded-full bg-muted" />
          </div>
          <div className="h-4 w-4/5 rounded bg-muted" />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <div className="h-6 w-28 rounded-md bg-muted" />
            <div className="h-6 w-24 rounded-md bg-muted" />
          </div>
          <div className="mt-auto flex items-center justify-between border-t pt-3">
            <div className="h-7 w-24 rounded-md bg-muted" />
            <div className="h-8 w-32 rounded-md bg-muted" />
          </div>
        </div>
      ))}
      <span className="sr-only">Searching nearby venues</span>
    </div>
  );
}

function DiscoverVenuesPanel({ myVenues, organizerName, onImported }) {
  const [queryText, setQueryText] = useState('');
  const [radius, setRadius] = useState('3000');
  const [type, setType] = useState('all');
  const [activeTarget, setActiveTarget] = useState(null);
  const [locating, setLocating] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [importingIds, setImportingIds] = useState(() => new Set());
  const [importedIds, setImportedIds] = useState(() => new Set());
  const [copiedId, setCopiedId] = useState(null);
  const requestIdRef = useRef(0);

  const savedLookup = useMemo(() => {
    const urls = new Set();
    const names = new Set();
    for (const v of myVenues) {
      if (v.notes) {
        const match = v.notes.match(/https:\/\/www\.openstreetmap\.org\/\S+/);
        if (match) urls.add(match[0]);
      }
      const key = `${String(v.name ?? '').trim().toLowerCase()}|${String(v.address ?? '').trim().toLowerCase()}`;
      names.add(key);
    }
    return { urls, names };
  }, [myVenues]);

  function isAlreadyImported(venue) {
    if (importedIds.has(venue.osmId)) return true;
    if (savedLookup.urls.has(venue.osmUrl)) return true;
    const key = `${venue.name.trim().toLowerCase()}|${String(venue.address ?? '').trim().toLowerCase()}`;
    return savedLookup.names.has(key);
  }

  async function runSearch(target, nextRadius = radius, nextType = type) {
    if (!target) return;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setActiveTarget(target);
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({
      radius: String(nextRadius),
      type: nextType,
    });
    if (target.mode === 'coords') {
      params.set('lat', String(target.lat));
      params.set('lon', String(target.lon));
    } else {
      params.set('q', target.q);
    }

    try {
      const data = await api(`/api/venues/discover?${params.toString()}`);
      if (requestIdRef.current !== requestId) return;
      setResult(data);
    } catch (err) {
      if (requestIdRef.current !== requestId) return;
      setError({
        message: err.message,
        retryable: err.status === 503 || !err.status,
      });
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  }

  function handleFormSubmit(event) {
    event.preventDefault();
    const trimmed = queryText.trim();
    if (!trimmed) {
      toast.error('Enter a city, neighborhood, or landmark to search');
      return;
    }
    runSearch({ mode: 'query', q: trimmed });
  }

  function handleQuickArea(area) {
    setQueryText(area);
    runSearch({ mode: 'query', q: area });
  }

  function handleUseMyLocation() {
    if (!navigator.geolocation) {
      setError({
        message: 'Geolocation is not supported by this browser. Search by city or neighborhood instead.',
        retryable: false,
      });
      return;
    }

    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const lat = Number(position.coords.latitude.toFixed(6));
        const lon = Number(position.coords.longitude.toFixed(6));
        setQueryText('');
        runSearch({ mode: 'coords', lat, lon });
      },
      (geoErr) => {
        setLocating(false);
        let message = 'Could not read your location. Search by city or neighborhood instead.';
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          message = 'Location permission was denied. Enable browser location access or search by city name.';
        } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
          message = 'Your current position is temporarily unavailable. Try searching by city name.';
        } else if (geoErr.code === geoErr.TIMEOUT) {
          message = 'Location lookup timed out. Try again or enter a city name.';
        }
        setError({ message, retryable: false });
        toast.error(message);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 },
    );
  }

  function handleRadiusChange(nextRadius) {
    setRadius(nextRadius);
    if (activeTarget) runSearch(activeTarget, nextRadius, type);
  }

  function handleCategoryChange(nextType) {
    setType(nextType);
    if (activeTarget) runSearch(activeTarget, radius, nextType);
  }

  async function handleCopyInquiry(venue) {
    try {
      await copyText(buildInquiryText(venue, organizerName));
      setCopiedId(venue.osmId);
      toast.success(`Booking inquiry for ${venue.name} copied to clipboard`);
      window.setTimeout(() => {
        setCopiedId((current) => (current === venue.osmId ? null : current));
      }, 2200);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  }

  async function handleImport(venue) {
    if (importingIds.has(venue.osmId) || isAlreadyImported(venue)) return;
    setImportingIds((prev) => new Set(prev).add(venue.osmId));
    try {
      await api('/api/venues', {
        method: 'POST',
        body: {
          name: venue.name,
          address: venue.address,
          city: venue.city || inferCityFromCenter(result?.center?.label),
          capacity: venue.capacity ?? 0,
          contactName: null,
          contactPhone: venue.phone ?? null,
          hourlyRateCents: 0,
          notes: buildImportNotes(venue),
        },
      });
      setImportedIds((prev) => new Set(prev).add(venue.osmId));
      toast.success(`${venue.name} added to My Venues`);
      onImported();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setImportingIds((prev) => {
        const next = new Set(prev);
        next.delete(venue.osmId);
        return next;
      });
    }
  }

  const discoveredVenues = result?.venues ?? [];

  return (
    <div className="space-y-5">
      {/* Search & filter controls */}
      <section className="rounded-lg border bg-card p-4">
        <form onSubmit={handleFormSubmit} className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={queryText}
              onChange={(event) => setQueryText(event.target.value)}
              placeholder="Search a city or neighborhood (e.g., Makati, BGC, Cebu City)..."
              className="pl-9"
              aria-label="Search a city or neighborhood"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-28 shrink-0">
              <Select value={radius} onValueChange={handleRadiusChange}>
                <SelectTrigger aria-label="Search radius">
                  <SelectValue placeholder="Radius" />
                </SelectTrigger>
                <SelectContent>
                  {RADIUS_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button type="submit" disabled={loading || locating}>
              {loading ? <Loader2 className="animate-spin" /> : <Search />}
              Search
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={handleUseMyLocation}
              disabled={loading || locating}
            >
              {locating ? <Loader2 className="animate-spin" /> : <LocateFixed />}
              Use My Location
            </Button>
          </div>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Venue category filter">
          {CATEGORY_FILTERS.map((filter) => {
            const active = type === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                onClick={() => handleCategoryChange(filter.value)}
                disabled={loading}
                aria-pressed={active}
                className={cn(
                  'hover-pill inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium cursor-pointer disabled:opacity-60',
                  active
                    ? 'border-cobalt bg-cobalt text-primary-foreground shadow-xs'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                {filter.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Retry / error banner */}
      {error && (
        <div
          role="alert"
          className={cn(
            'flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm',
            error.retryable
              ? 'border-apricot/40 bg-apricot/10 text-foreground'
              : 'border-destructive/30 bg-destructive/8 text-destructive',
          )}
        >
          <p className="min-w-0 flex-1">{error.message}</p>
          {error.retryable && activeTarget && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => runSearch(activeTarget, radius, type)}
              disabled={loading}
            >
              <RefreshCw className={cn(loading && 'animate-spin')} />
              Retry Search
            </Button>
          )}
        </div>
      )}

      {/* Active search summary */}
      {result && !loading && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">
              {discoveredVenues.length} venue{discoveredVenues.length === 1 ? '' : 's'} found
            </span>
            <span aria-hidden>·</span>
            <span className="truncate max-w-[48ch]" title={result.center?.label}>
              near {result.center?.label}
            </span>
            <span aria-hidden>·</span>
            <span>within {Number(result.radius) / 1000} km</span>
          </div>
          {result.cached && (
            <Badge variant="muted" className="text-[11px]">
              Instant cache
            </Badge>
          )}
        </div>
      )}

      {/* Results area */}
      {loading ? (
        <DiscoverySkeletonGrid />
      ) : !result ? (
        <div className="rounded-lg border border-dashed border-rule-strong/70 bg-card/50 px-6 py-11 text-center">
          <div className="mx-auto mb-3 grid size-11 place-items-center rounded-full border border-cobalt/20 bg-cobalt/8 text-cobalt">
            <Compass className="size-5" />
          </div>
          <h3 className="text-base font-semibold">Scout real nearby venues for free</h3>
          <p className="mx-auto mt-1.5 max-w-[52ch] text-sm text-muted-foreground">
            Search any city or neighborhood to pull event halls, conference centers, community spaces, hotels, and
            coworking hubs directly from OpenStreetMap—then reach out or import them in one click.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <span className="text-xs text-muted-foreground">Try:</span>
            {QUICK_AREAS.map((area) => (
              <button
                key={area}
                type="button"
                onClick={() => handleQuickArea(area)}
                className="hover-pill rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground cursor-pointer"
              >
                {area}
              </button>
            ))}
          </div>
        </div>
      ) : discoveredVenues.length === 0 ? (
        <Empty
          title="No matching venues in this radius"
          body="Try expanding the search radius to 5 km or 10 km, or switch the category filter back to All."
          action={
            <div className="flex flex-wrap gap-2">
              {type !== 'all' && (
                <Button size="sm" variant="outline" onClick={() => handleCategoryChange('all')}>
                  Show All Categories
                </Button>
              )}
              {Number(radius) < 10000 && (
                <Button size="sm" onClick={() => handleRadiusChange('10000')}>
                  Expand to 10 km
                </Button>
              )}
            </div>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {discoveredVenues.map((venue) => {
            const imported = isAlreadyImported(venue);
            const importing = importingIds.has(venue.osmId);
            const copied = copiedId === venue.osmId;
            const tone = CATEGORY_BADGE_TONE[venue.categoryGroup] ?? 'muted';
            const hasContact = Boolean(venue.email || venue.phone || venue.website);

            return (
              <article key={venue.osmId} className="hover-card flex flex-col rounded-lg border bg-card">
                <div className="p-4 pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="min-w-0 text-base leading-snug font-semibold">{venue.name}</h3>
                    <Badge variant="outline" className="num shrink-0 text-[11px]">
                      {formatDistance(venue.distanceMeters)}
                    </Badge>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Badge variant={tone} className="hover-pill">
                      {venue.category}
                    </Badge>
                    {venue.capacity && (
                      <Badge variant="muted" className="num">
                        <Users className="size-3" />
                        {venue.capacity.toLocaleString()} cap
                      </Badge>
                    )}
                    {venue.openingHours && (
                      <Badge variant="muted" className="max-w-[14rem] truncate" title={venue.openingHours}>
                        <Clock className="size-3 shrink-0" />
                        <span className="truncate">{venue.openingHours}</span>
                      </Badge>
                    )}
                  </div>

                  <p className="mt-2.5 flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                    <MapPin className="mt-0.5 size-3.5 shrink-0" />
                    <span>{venue.address || 'Address not listed on OpenStreetMap'}</span>
                  </p>

                  {/* Contact chips */}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {venue.email && (
                      <span
                        className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/80 bg-background px-2 py-0.5 text-[11px] text-foreground"
                        title={venue.email}
                      >
                        <Mail className="size-3 shrink-0 text-cobalt" />
                        <span className="truncate">{venue.email}</span>
                      </span>
                    )}
                    {venue.phone && (
                      <span
                        className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/80 bg-background px-2 py-0.5 text-[11px] text-foreground"
                        title={venue.phone}
                      >
                        <Phone className="size-3 shrink-0 text-press" />
                        <span className="truncate">{venue.phone}</span>
                      </span>
                    )}
                    {venue.website && (
                      <span
                        className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/80 bg-background px-2 py-0.5 text-[11px] text-foreground"
                        title={venue.website}
                      >
                        <Globe className="size-3 shrink-0 text-muted-foreground" />
                        <span className="truncate">{formatWebsiteHost(venue.website)}</span>
                      </span>
                    )}
                    {!hasContact && (
                      <span className="text-[11px] italic text-muted-foreground">
                        No direct contact tagged — use Copy Inquiry or Directions
                      </span>
                    )}
                  </div>
                </div>

                <div className="hairline mx-4" />

                {/* Reach-out actions */}
                <div className="flex flex-wrap items-center gap-1.5 px-4 py-3">
                  {venue.email && (
                    <Button asChild size="sm" variant="outline" className="hover-pill h-7 px-2.5 text-xs">
                      <a href={buildMailtoHref(venue, organizerName)}>
                        <Mail className="size-3.5" />
                        Email Venue
                      </a>
                    </Button>
                  )}
                  {venue.phone && (
                    <Button asChild size="sm" variant="outline" className="hover-pill h-7 px-2.5 text-xs">
                      <a href={`tel:${venue.phone}`}>
                        <Phone className="size-3.5" />
                        Call
                      </a>
                    </Button>
                  )}
                  {venue.website && (
                    <Button asChild size="sm" variant="outline" className="hover-pill h-7 px-2.5 text-xs">
                      <a href={venue.website} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="size-3.5" />
                        Website
                      </a>
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="hover-pill h-7 px-2.5 text-xs"
                    onClick={() => handleCopyInquiry(venue)}
                  >
                    {copied ? <Check className="size-3.5 text-press" /> : <Copy className="size-3.5" />}
                    {copied ? 'Copied' : 'Copy Inquiry'}
                  </Button>
                  <Button asChild size="sm" variant="ghost" className="hover-pill h-7 px-2 text-xs text-cobalt">
                    <a href={venue.osmUrl} target="_blank" rel="noopener noreferrer">
                      <Navigation className="size-3.5" />
                      Directions
                    </a>
                  </Button>
                </div>

                {/* 1-click import footer */}
                <div className="mt-auto flex items-center justify-between gap-2 border-t bg-paper-sunk/25 px-4 py-2.5">
                  <span className="text-[11px] text-muted-foreground">
                    {imported ? 'Saved to your venue roster' : 'Ready to import into Eventure'}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant={imported ? 'secondary' : 'default'}
                    disabled={imported || importing}
                    onClick={() => handleImport(venue)}
                    className="h-8 text-xs"
                  >
                    {importing ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        Adding…
                      </>
                    ) : imported ? (
                      'Added ✓'
                    ) : (
                      <>
                        <Plus className="size-3.5" />
                        Add to My Venues
                      </>
                    )}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* OSM ODbL Attribution Footer */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
        <span>
          Powered by{' '}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cobalt hover:underline"
          >
            OpenStreetMap contributors
          </a>{' '}
          (Nominatim &amp; Overpass API · ODbL).
        </span>
        <span>100% free &amp; open-source discovery</span>
      </footer>
    </div>
  );
}

export default function VenuesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const list = useApi('/api/venues');
  const [tab, setTab] = useState('mine');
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
        description="Manage the rooms you book and scout real nearby venues to reach out or import in one click."
        meta={<span>{venues.length} venue{venues.length === 1 ? '' : 's'} on file</span>}
      >
        <Button size="sm" variant="outline" onClick={() => setTab(tab === 'discover' ? 'mine' : 'discover')}>
          {tab === 'discover' ? <Building2 /> : <Compass />}
          {tab === 'discover' ? 'My Venues' : 'Discover Nearby'}
        </Button>
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus /> Add venue
        </Button>
      </PageHeader>

      <Tabs value={tab} onValueChange={setTab} className="gap-5">
        <TabsList>
          <TabsTrigger value="mine" className="px-3">
            <Building2 className="size-3.5" />
            My Venues
            <span className="num ml-1 rounded-full bg-background/80 px-1.5 py-0.5 text-[11px] text-muted-foreground">
              {venues.length}
            </span>
          </TabsTrigger>
          <TabsTrigger value="discover" className="px-3">
            <Compass className="size-3.5" />
            Discover Nearby
          </TabsTrigger>
        </TabsList>

        <TabsContent value="mine">
          <ErrorNote error={list.error} />

          {list.loading && !list.data ? (
            <PageLoading rows={3} />
          ) : venues.length === 0 ? (
            <Empty
              title="No venues yet"
              body="Add the rooms you work with manually, or discover real nearby spaces from OpenStreetMap."
              action={
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setCreating(true)}>
                    Add the first venue
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setTab('discover')}>
                    <Compass /> Discover Nearby
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {venues.map((venue) => (
                <article key={venue.id} className="hover-card flex flex-col rounded-lg border bg-card">
                  <div className="flex items-start justify-between gap-2 p-4 pb-3">
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-semibold">{venue.name}</h2>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="size-3 shrink-0" />
                        <span className="truncate">
                          {[venue.address, venue.city].filter(Boolean).join(', ') || 'No address yet'}
                        </span>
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

                  {venue.notes && (
                    <p className="whitespace-pre-line px-4 pb-3 text-xs leading-relaxed text-muted-foreground">
                      {venue.notes}
                    </p>
                  )}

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
        </TabsContent>

        <TabsContent value="discover" forceMount className="data-[state=inactive]:hidden">
          <DiscoverVenuesPanel
            myVenues={venues}
            organizerName={user?.full_name}
            onImported={list.reload}
          />
        </TabsContent>
      </Tabs>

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
