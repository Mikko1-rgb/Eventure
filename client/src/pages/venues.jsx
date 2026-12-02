import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Box,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  LocateFixed,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';

import { Empty, ErrorNote, PageLoading } from '@/components/shared.jsx';
import { Venue3DModal } from '@/components/venue-3d-modal.jsx';
import { VenueCustomizerFullscreen } from '@/components/venue-customizer-fullscreen.jsx';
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
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { compact, dateShort, money, statusLabel, statusTone, toCents } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { countLayoutSeats, expandVenueLayout, normalizeVenue3DLayout } from '@/lib/venue-layout';
import { cn } from '@/lib/utils';

const RADIUS_OPTIONS = [
  { label: '1 km', value: 1000 },
  { label: '3 km', value: 3000 },
  { label: '5 km', value: 5000 },
  { label: '10 km', value: 10000 },
];

const CATEGORY_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'conference', label: 'Conference' },
  { id: 'community_arts', label: 'Community & Arts' },
  { id: 'hotel', label: 'Hotels' },
  { id: 'coworking', label: 'Coworking' },
];

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function buildInquiryTemplate(venue) {
  const location = [venue.address, venue.city].filter(Boolean).join(', ');
  return `Hi ${venue.name} team,\n\nWe are planning an upcoming event${location ? ` near ${location}` : ''} and would love to inquire about availability, room capacity, and day-rate packages for ${venue.name}.\n\nCould you share your open dates and pricing details?\n\nThank you!`;
}

// Lightweight architectural SVG preview inside VenueInspector (0ms switch, 0 WebGL overhead, 0px layout shift)
function VenueBlueprintThumb({ layout }) {
  const expanded = useMemo(() => expandVenueLayout(layout), [layout]);
  const w = expanded.layout.roomWidth;
  const d = expanded.layout.roomDepth;

  return (
    <div className="relative h-[168px] w-full overflow-hidden rounded-xl border border-border bg-paper">
      <svg
        viewBox={`${-w / 2 - 1.4} ${-d / 2 - 1.4} ${w + 2.8} ${d + 2.8}`}
        className="size-full"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden
      >
        {/* Architectural floor slab */}
        <rect
          x={-w / 2}
          y={-d / 2}
          width={w}
          height={d}
          rx="0.45"
          fill="#fbfaf6"
          stroke="#17161b"
          strokeOpacity="0.26"
          strokeWidth="0.14"
        />
        {/* Entrance mark */}
        <rect x={-1.6} y={d / 2 - 0.16} width={3.2} height={0.22} rx="0.06" fill="#2b3fe0" />

        {/* Stages */}
        {expanded.stages.map((st) => (
          <rect
            key={st.itemId}
            x={st.x - st.width / 2}
            y={st.z - st.depth / 2}
            width={st.width}
            height={st.depth}
            rx="0.22"
            fill="#17161b"
            transform={`rotate(${(-st.rotationY * 180) / Math.PI} ${st.x} ${st.z})`}
          />
        ))}

        {/* Desks */}
        {expanded.desks.map((dk) => (
          <rect
            key={dk.itemId}
            x={dk.x - dk.width / 2}
            y={dk.z - dk.depth / 2}
            width={dk.width}
            height={dk.depth}
            rx="0.15"
            fill="#2b3fe0"
            fillOpacity="0.72"
            transform={`rotate(${(-dk.rotationY * 180) / Math.PI} ${dk.x} ${dk.z})`}
          />
        ))}

        {/* Tables */}
        {expanded.tables.map((t, idx) =>
          t.kind === 'round' ? (
            <circle
              key={`${t.itemId}-${idx}`}
              cx={t.x}
              cy={t.z}
              r={t.radius}
              fill={t.tier === 'vip' ? '#f3dfc8' : '#e6e1d3'}
              stroke="#17161b"
              strokeOpacity="0.2"
              strokeWidth="0.08"
            />
          ) : (
            <rect
              key={`${t.itemId}-${idx}`}
              x={t.x - t.width / 2}
              y={t.z - t.depth / 2}
              width={t.width}
              height={t.depth}
              rx="0.15"
              fill={t.tier === 'vip' ? '#f3dfc8' : '#e6e1d3'}
              stroke="#17161b"
              strokeOpacity="0.2"
              strokeWidth="0.08"
              transform={`rotate(${(-t.rotationY * 180) / Math.PI} ${t.x} ${t.z})`}
            />
          ),
        )}

        {/* Seats */}
        {expanded.seats.map((seat) => (
          <circle
            key={seat.seatId}
            cx={seat.x}
            cy={seat.z}
            r="0.29"
            fill={seat.tier === 'vip' ? '#d9781f' : '#2b3fe0'}
          />
        ))}
      </svg>
    </div>
  );
}

function VenueRingGauge({ pct = 0, label, detail }) {
  const clamped = Math.min(100, Math.max(0, Math.round(pct)));
  const r = 22;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  const stroke = clamped >= 95 ? 'var(--rose)' : clamped >= 70 ? 'var(--apricot)' : 'var(--cobalt)';

  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-paper-sunk/45 px-3 py-2.5">
      <div className="relative grid size-13 shrink-0 place-items-center">
        <svg viewBox="0 0 56 56" className="size-13 -rotate-90" aria-hidden>
          <circle cx="28" cy="28" r={r} fill="none" stroke="rgba(23, 22, 27, 0.10)" strokeWidth="4.5" />
          <circle
            cx="28"
            cy="28"
            r={r}
            fill="none"
            stroke={stroke}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            style={{ transition: 'stroke-dashoffset 400ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        </svg>
        <span className="num absolute text-[11px] font-semibold text-foreground">{clamped}%</span>
      </div>
      <div className="min-w-0">
        <div className="text-[11px] text-muted-foreground">{label}</div>
        <div className="num mt-0.5 truncate text-xs font-medium text-foreground">{detail}</div>
      </div>
    </div>
  );
}

function VenueDialog({ open, onOpenChange, venue, onSaved }) {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [capacity, setCapacity] = useState(180);
  const [hourlyRate, setHourlyRate] = useState('0');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [layoutConfig, setLayoutConfig] = useState(() => normalizeVenue3DLayout(null));
  const [customizing3D, setCustomizing3D] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(venue?.name ?? '');
    setAddress(venue?.address ?? '');
    setCity(venue?.city ?? '');
    setCapacity(venue?.capacity ?? 180);
    setHourlyRate(String((venue?.hourly_rate_cents ?? 0) / 100));
    setContactName(venue?.contact_name ?? '');
    setContactPhone(venue?.contact_phone ?? '');
    setNotes(venue?.notes ?? '');
    setLayoutConfig(normalizeVenue3DLayout(venue?.layout_config, venue));
    setCustomizing3D(false);
    setError('');
  }, [venue, open]);

  const layoutSeatCount = useMemo(() => countLayoutSeats(layoutConfig), [layoutConfig]);

  async function submit(submitEvent) {
    submitEvent.preventDefault();
    setPending(true);
    setError('');
    const body = {
      name: name.trim(),
      address: address.trim() || null,
      city: city.trim() || null,
      capacity: Number(capacity || 0),
      contactName: contactName.trim() || null,
      contactPhone: contactPhone.trim() || null,
      hourlyRateCents: toCents(hourlyRate),
      notes: notes.trim() || null,
      layoutConfig,
    };
    try {
      const saved = venue
        ? await api(`/api/venues/${venue.id}`, { method: 'PATCH', body })
        : await api('/api/venues', { method: 'POST', body });
      toast.success(venue ? 'Venue updated' : 'Venue added');
      onOpenChange(false);
      onSaved(saved?.venue);
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Dialog open={open && !customizing3D} onOpenChange={(nextOpen) => !customizing3D && onOpenChange(nextOpen)}>
        <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{venue ? 'Edit venue' : 'Add a venue'}</DialogTitle>
            <DialogDescription>
              Configure room details and launch the full-screen 3D Venue Customizer to arrange chairs, tables, and
              stages for attendee seat booking.
            </DialogDescription>
          </DialogHeader>

          <form className="grid gap-4" onSubmit={submit}>
            <div className="grid gap-1.5">
              <Label htmlFor="venue-name">Name</Label>
              <Input
                id="venue-name"
                name="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="The Foundry"
                required
                autoFocus
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="venue-address">Address</Label>
                <Input
                  id="venue-address"
                  name="address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="venue-city">City</Label>
                <Input id="venue-city" name="city" value={city} onChange={(e) => setCity(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="venue-capacity">Capacity</Label>
                <Input
                  id="venue-capacity"
                  name="capacity"
                  type="number"
                  min={0}
                  value={capacity}
                  onChange={(e) => setCapacity(Number(e.target.value || 0))}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="venue-rate">Rate per day (USD)</Label>
                <Input
                  id="venue-rate"
                  name="hourlyRate"
                  type="number"
                  min={0}
                  step="0.01"
                  value={hourlyRate}
                  onChange={(e) => setHourlyRate(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="venue-contact">Contact</Label>
                <Input
                  id="venue-contact"
                  name="contactName"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="venue-phone">Phone</Label>
                <Input
                  id="venue-phone"
                  name="contactPhone"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="venue-notes">Notes</Label>
              <Textarea
                id="venue-notes"
                name="notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Load-in access, rigging limits, what the rate includes."
              />
            </div>

            {/* 3D Venue Seating Layout Launcher */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-paper-sunk/45 px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Box className="size-3.5 text-cobalt" /> 3D Seating Floorplan
                </div>
                <p className="num mt-0.5 text-[11px] text-muted-foreground">
                  {layoutSeatCount} bookable seat{layoutSeatCount === 1 ? '' : 's'} · {layoutConfig.items.length}{' '}
                  element{layoutConfig.items.length === 1 ? '' : 's'} · {layoutConfig.roomWidth}m ×{' '}
                  {layoutConfig.roomDepth}m
                </p>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => setCustomizing3D(true)}>
                <SlidersHorizontal className="size-3.5 text-cobalt" /> Customize Venue (3D)
              </Button>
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

      <VenueCustomizerFullscreen
        open={open && customizing3D}
        venueName={name || 'New Venue'}
        initialLayout={layoutConfig}
        venueCapacity={capacity}
        onCancel={() => setCustomizing3D(false)}
        onSave={({ layoutConfig: nextLayout, syncCapacity, totalSeats }) => {
          setLayoutConfig(nextLayout);
          if (syncCapacity && totalSeats > 0) setCapacity(totalSeats);
          setCustomizing3D(false);
          toast.success(`3D floorplan updated (${totalSeats} seats) — click Save to persist`);
        }}
      />
    </>
  );
}

function VenueInspector({ venue, hostedEvents, index, total, onPrev, onNext, onEdit, onRemove, onOpen3D, onCustomize3D }) {
  if (!venue) {
    return (
      <aside className="ticket-stub flex min-h-[580px] flex-col justify-center rounded-2xl border border-border bg-card p-6 text-center shadow-xs">
        <p className="text-sm font-medium text-foreground">No venue selected</p>
        <p className="mt-1 text-xs text-muted-foreground">Select a room from the list or scout one nearby.</p>
      </aside>
    );
  }

  const layout = normalizeVenue3DLayout(venue.layout_config, venue);
  const seatCount = countLayoutSeats(layout);
  const peakRegistered = hostedEvents.reduce((max, ev) => Math.max(max, ev.registered || 0), 0);
  const utilization = venue.capacity > 0 ? Math.min(100, Math.round((peakRegistered / venue.capacity) * 100)) : 0;
  const fullLocation = [venue.address, venue.city].filter(Boolean).join(', ');
  const osmDirectionsUrl = fullLocation
    ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(fullLocation)}`
    : null;

  return (
    <aside className="ticket-stub flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
      {/* Inspector Header */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border bg-paper-sunk/45 px-4">
        <div className="flex items-center gap-2">
          <span className={venue.upcoming_count > 0 ? 'pulse-dot-teal' : 'size-2 rounded-full bg-muted-foreground'} aria-hidden />
          <span className="num text-[10px] tracking-[0.16em] text-muted-foreground uppercase">Venue Inspector</span>
        </div>
        {total > 1 && (
          <div className="flex items-center gap-1">
            <span className="num mr-1 text-[11px] text-muted-foreground">
              {String(index + 1).padStart(2, '0')}/{String(total).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={onPrev}
              className="grid size-6 place-items-center rounded-md border border-border bg-card text-muted-foreground transition-colors hover:border-cobalt/40 hover:text-foreground"
              aria-label="Previous venue"
            >
              <ChevronLeft className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={onNext}
              className="grid size-6 place-items-center rounded-md border border-border bg-card text-muted-foreground transition-colors hover:border-cobalt/40 hover:text-foreground"
              aria-label="Next venue"
            >
              <ChevronRight className="size-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Top Half — Instant Blueprint Preview + Fixed-Height Identity & Gauges (0px shift on switch) */}
      <div className="p-5">
        <button
          type="button"
          onClick={() => onOpen3D(venue)}
          className="group relative block w-full overflow-hidden rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          aria-label={`Open interactive 3D venue for ${venue.name}`}
        >
          <VenueBlueprintThumb layout={layout} />
          <span className="glass-dock num pointer-events-none absolute top-2.5 left-2.5 rounded-full border px-2 py-0.5 text-[10px] font-medium text-foreground">
            {seatCount} 3D seats · {layout.roomWidth}×{layout.roomDepth}m
          </span>
          <span className="glass-dock pointer-events-none absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium text-cobalt transition-colors group-hover:border-cobalt/45 group-hover:bg-card">
            <Box className="size-3" /> Open 3D Stage
          </span>
        </button>

        <div className="mt-4 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <Badge variant={venue.upcoming_count > 0 ? 'primary' : 'muted'} className="text-[11px]">
              {venue.upcoming_count > 0 ? `${venue.upcoming_count} upcoming` : 'Open calendar'}
            </Badge>
            <h2 className="mt-2 truncate font-display text-xl leading-snug font-semibold text-foreground">
              {venue.name}
            </h2>
          </div>
          <div className="flex shrink-0 gap-1">
            <Button variant="ghost" size="icon" className="size-7" onClick={() => onEdit(venue)} aria-label={`Edit ${venue.name}`}>
              <Pencil className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground hover:text-destructive"
              onClick={() => onRemove(venue)}
              aria-label={`Remove ${venue.name}`}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </div>

        <p className="mt-1.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
          <MapPin className="size-3.5 shrink-0 text-cobalt" />
          <span className="truncate">{fullLocation || 'No address recorded yet'}</span>
        </p>

        {/* Primary 3D Studio CTAs */}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button type="button" size="sm" onClick={() => onCustomize3D(venue)}>
            <SlidersHorizontal className="size-3.5" /> Customize Venue (3D)
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => onOpen3D(venue)}>
            <Box className="size-3.5" /> View 3D Venue
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <VenueRingGauge
            pct={utilization}
            label="Peak Load"
            detail={venue.capacity > 0 ? `${peakRegistered}/${venue.capacity}` : 'No limit'}
          />
          <div className="flex flex-col justify-center rounded-xl border border-border bg-paper-sunk/45 px-3.5 py-2.5">
            <span className="text-[11px] text-muted-foreground">Day Rate</span>
            <span className="num mt-0.5 font-display text-lg font-semibold text-foreground">
              {money(venue.hourly_rate_cents)}
            </span>
            <span className="num text-[11px] text-muted-foreground">{venue.capacity} max cap</span>
          </div>
        </div>

        {/* Fixed-height Contact block */}
        <div className="mt-3.5 rounded-lg border border-border bg-card px-3 py-2 text-xs">
          <div className="text-[10px] tracking-[0.12em] text-muted-foreground uppercase">Venue Contact</div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="truncate font-medium text-foreground">{venue.contact_name || 'On-site desk'}</span>
            {venue.contact_phone ? (
              <a href={`tel:${venue.contact_phone}`} className="num shrink-0 text-cobalt hover:underline">
                {venue.contact_phone}
              </a>
            ) : (
              <span className="num shrink-0 text-muted-foreground">—</span>
            )}
          </div>
        </div>

        <p className="mt-3 line-clamp-2 min-h-[2.25rem] text-xs leading-relaxed text-muted-foreground">
          {venue.notes || 'No rigging or load-in notes on file.'}
        </p>
      </div>

      {/* Perforated Divider */}
      <div className="ticket-perf relative mx-4" aria-hidden>
        <span className="ticket-notch ticket-notch-left" />
        <span className="ticket-notch ticket-notch-right" />
      </div>

      {/* Bottom Stub — Fixed-Height Hosted Events Scroll Area */}
      <div className="grid gap-2.5 bg-paper-sunk/30 p-5">
        <div className="flex items-center justify-between">
          <span className="num text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
            Hosted Events ({hostedEvents.length})
          </span>
          {osmDirectionsUrl ? (
            <a
              href={osmDirectionsUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-cobalt hover:underline"
            >
              Directions <ExternalLink className="size-3" />
            </a>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          )}
        </div>

        <div className="h-[124px] overflow-y-auto pr-0.5">
          {hostedEvents.length === 0 ? (
            <div className="grid h-full place-items-center rounded-lg border border-dashed border-border px-3 text-center text-xs text-muted-foreground">
              No events assigned to this room yet.
            </div>
          ) : (
            <ul className="grid gap-1.5">
              {hostedEvents.map((ev) => (
                <li key={ev.id}>
                  <Link
                    to={`/app/events/${ev.id}`}
                    className="cue-row group flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="block truncate font-medium text-foreground group-hover:text-cobalt">
                        {ev.title}
                      </span>
                      <span className="num text-[11px] text-muted-foreground">
                        {dateShort(ev.starts_at)} · {ev.registered}/{ev.capacity}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Badge variant={statusTone[ev.status] ?? 'muted'} className="text-[10px]">
                        {statusLabel[ev.status] ?? ev.status}
                      </Badge>
                      <ArrowUpRight className="size-3.5 text-muted-foreground transition-colors group-hover:text-cobalt" />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}

export default function VenuesPage() {
  const list = useApi('/api/venues');
  const eventsQuery = useApi('/api/events');

  const [tab, setTab] = useState('mine'); // 'mine' | 'discover'
  const [creating, setCreating] = useState(false);
  const [editingVenue, setEditingVenue] = useState(null);
  const [viewing3D, setViewing3D] = useState(null);
  const [customizingVenue, setCustomizingVenue] = useState(null);
  const [savingLayout, setSavingLayout] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [hoveredId, setHoveredId] = useState(null);

  // Discover Nearby (OSM) state
  const [searchText, setSearchText] = useState('');
  const [radius, setRadius] = useState(3000);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [discoverState, setDiscoverState] = useState({ loading: false, error: '', data: null });
  const [locating, setLocating] = useState(false);
  const [importingId, setImportingId] = useState(null);
  const [importedIds, setImportedIds] = useState({});

  const venues = useMemo(() => list.data?.venues ?? [], [list.data]);
  const events = useMemo(() => eventsQuery.data?.events ?? [], [eventsQuery.data]);

  const eventsByVenue = useMemo(() => {
    const map = new Map();
    for (const ev of events) {
      if (!ev.venue_id) continue;
      const arr = map.get(ev.venue_id) ?? [];
      arr.push(ev);
      map.set(ev.venue_id, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime());
    }
    return map;
  }, [events]);

  useEffect(() => {
    if (!selectedId || !venues.some((v) => v.id === selectedId)) {
      setSelectedId(venues[0]?.id ?? null);
    }
  }, [selectedId, venues]);

  const activeId = hoveredId && venues.some((v) => v.id === hoveredId) ? hoveredId : selectedId;
  const selectedIndex = Math.max(
    0,
    venues.findIndex((v) => v.id === activeId),
  );
  const inspectedVenue = venues[selectedIndex] ?? null;
  const totalCapacity = venues.reduce((sum, v) => sum + (v.capacity || 0), 0);

  const existingVenueNames = useMemo(
    () => new Set(venues.map((v) => v.name.trim().toLowerCase())),
    [venues],
  );

  async function saveVenue3DLayout({ layoutConfig, syncCapacity, totalSeats }) {
    if (!customizingVenue) return;
    setSavingLayout(true);
    try {
      const body = {
        layoutConfig,
        ...(syncCapacity && totalSeats > 0 ? { capacity: totalSeats } : {}),
      };
      await api(`/api/venues/${customizingVenue.id}`, { method: 'PATCH', body });
      toast.success(`Saved 3D layout for ${customizingVenue.name} (${totalSeats} seats)`);
      setCustomizingVenue(null);
      list.reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingLayout(false);
    }
  }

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

  async function runDiscover(params) {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (Number.isFinite(params.lat) && Number.isFinite(params.lon)) {
      qs.set('lat', String(params.lat));
      qs.set('lon', String(params.lon));
    }
    qs.set('radius', String(params.radius ?? radius));

    setDiscoverState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const data = await api(`/api/venues/discover?${qs.toString()}`);
      setDiscoverState({ loading: false, error: '', data });
    } catch (err) {
      setDiscoverState((prev) => ({ ...prev, loading: false, error: err.message }));
    }
  }

  function submitDiscover(event) {
    event.preventDefault();
    const q = searchText.trim();
    if (!q) {
      toast.error('Enter a city or neighborhood to search');
      return;
    }
    runDiscover({ q, radius });
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported in this browser');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setSearchText('Near my location');
        runDiscover({ lat: pos.coords.latitude, lon: pos.coords.longitude, q: 'Near my location', radius });
      },
      () => {
        setLocating(false);
        toast.error('Could not access location. Type a city name instead.');
      },
      { timeout: 8000 },
    );
  }

  async function copyInquiry(venue) {
    try {
      await navigator.clipboard.writeText(buildInquiryTemplate(venue));
      toast.success(`Inquiry template copied for ${venue.name}`);
    } catch {
      toast.error('Could not copy inquiry template');
    }
  }

  async function importVenue(venue) {
    setImportingId(venue.osmId);
    try {
      const notes = [
        venue.categoryLabel,
        venue.website ? `Website: ${venue.website}` : null,
        venue.email ? `Email: ${venue.email}` : null,
        `Imported from OpenStreetMap (${venue.osmUrl})`,
      ]
        .filter(Boolean)
        .join(' · ');

      const created = await api('/api/venues', {
        method: 'POST',
        body: {
          name: venue.name,
          address: venue.address,
          city: venue.city,
          capacity: venue.capacity ?? 0,
          contactPhone: venue.phone,
          notes,
        },
      });
      setImportedIds((prev) => ({ ...prev, [venue.osmId]: true }));
      toast.success(`${venue.name} imported to My Venues`);
      list.reload();
      if (created?.venue?.id) setSelectedId(created.venue.id);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setImportingId(null);
    }
  }

  const discoveredVenues = useMemo(() => {
    const items = discoverState.data?.venues ?? [];
    if (categoryFilter === 'all') return items;
    return items.filter((v) => v.category === categoryFilter);
  }, [discoverState.data, categoryFilter]);

  function stepVenue(delta) {
    if (venues.length <= 1) return;
    const nextIdx = (selectedIndex + delta + venues.length) % venues.length;
    setHoveredId(null);
    setSelectedId(venues[nextIdx].id);
  }

  return (
    <div className="reveal grid gap-6">
      {/* Editorial Venues Studio Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="num">
              {venues.length} room{venues.length === 1 ? '' : 's'} on file
            </span>
            <span aria-hidden>·</span>
            <span className="num">{compact(totalCapacity)} combined capacity</span>
          </div>
          <h1 className="mt-2 font-display text-[clamp(1.7rem,3.2vw,2.25rem)] leading-[1.05] font-semibold">
            Venues Studio
          </h1>
          <p className="mt-1.5 max-w-[62ch] text-sm text-muted-foreground">
            Build interactive 3D seating plans for attendee seat booking, inspect rooms in 3D, or scout real nearby
            spaces with OpenStreetMap.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-full border border-border bg-card p-1" role="tablist" aria-label="Venues view">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'mine'}
              onClick={() => setTab('mine')}
              className={cn(
                'flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition-colors',
                tab === 'mine'
                  ? 'bg-cobalt/12 font-medium text-cobalt shadow-[inset_0_0_0_1px_rgba(43,63,224,0.26)]'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Building2 className="size-3.5" /> My Venues
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'discover'}
              onClick={() => setTab('discover')}
              className={cn(
                'flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition-colors',
                tab === 'discover'
                  ? 'bg-cobalt/12 font-medium text-cobalt shadow-[inset_0_0_0_1px_rgba(43,63,224,0.26)]'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Compass className="size-3.5" /> Discover Nearby
            </button>
          </div>

          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="size-4" /> Add Venue
          </Button>
        </div>
      </header>

      {/* TAB 1 — MY VENUES MASTER-DETAIL STAGE (items-start prevents cross-column vertical shift) */}
      {tab === 'mine' && (
        <>
          <ErrorNote error={list.error} />

          {list.loading && !list.data ? (
            <PageLoading rows={3} />
          ) : venues.length === 0 ? (
            <Empty
              title="No venues on file yet"
              body="Add a room manually, design its 3D seating plan, or switch to Discover Nearby to import real spaces in one click."
              action={
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setCreating(true)}>
                    <Plus /> Add Venue
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setTab('discover')}>
                    <Compass /> Discover Nearby
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="grid min-w-0 items-start gap-6 lg:grid-cols-12">
              {/* Left 7 cols — Anchored, Zero-Shift Booked & Available Spaces Panel */}
              <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-xs lg:col-span-7">
                <header className="flex h-12 items-center justify-between border-b border-border bg-paper-sunk/40 px-5">
                  <span className="text-sm font-semibold">Booked &amp; Available Spaces</span>
                  <span className="text-xs text-muted-foreground">Hover to preview · click to lock</span>
                </header>
                <ul className="divide-y divide-border" onMouseLeave={() => setHoveredId(null)}>
                  {venues.map((venue) => {
                    const hosted = eventsByVenue.get(venue.id) ?? [];
                    const peakReg = hosted.reduce((max, ev) => Math.max(max, ev.registered || 0), 0);
                    const util = venue.capacity > 0 ? Math.min(100, Math.round((peakReg / venue.capacity) * 100)) : 0;
                    const active = inspectedVenue?.id === venue.id;
                    const layout = normalizeVenue3DLayout(venue.layout_config, venue);
                    const seatCount = countLayoutSeats(layout);

                    return (
                      <li
                        key={venue.id}
                        onMouseEnter={() => setHoveredId(venue.id)}
                        onClick={() => {
                          setHoveredId(null);
                          setSelectedId(venue.id);
                        }}
                        className={cn(
                          'cue-row group cursor-pointer px-5 py-4',
                          active && 'bg-cobalt/[0.055]',
                        )}
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <h2 className="truncate text-sm font-semibold text-foreground transition-colors group-hover:text-cobalt">
                                {venue.name}
                              </h2>
                              <Badge variant={venue.upcoming_count > 0 ? 'primary' : 'muted'} className="shrink-0 text-[10px]">
                                {venue.event_count} event{venue.event_count === 1 ? '' : 's'}
                              </Badge>
                              <Badge variant="outline" className="num hidden shrink-0 text-[10px] sm:inline-flex">
                                {seatCount} seats
                              </Badge>
                            </div>
                            <p className="mt-1 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                              <MapPin className="size-3 shrink-0" />
                              <span className="truncate">
                                {[venue.address, venue.city].filter(Boolean).join(', ') || 'No address set'}
                              </span>
                            </p>
                          </div>

                          {/* Fixed-width telemetry + permanent 3D action buttons (0px layout shift) */}
                          <div className="flex shrink-0 items-center gap-3">
                            <div className="hidden w-20 text-right sm:block">
                              <div className="num whitespace-nowrap text-xs font-medium text-foreground">
                                {venue.capacity} cap
                              </div>
                              <div className="num whitespace-nowrap text-[11px] text-muted-foreground">
                                {money(venue.hourly_rate_cents)}/day
                              </div>
                            </div>

                            <div
                              className="hidden w-24 md:block"
                              title={`Peak event load: ${peakReg} of ${venue.capacity} capacity (${util}%)`}
                            >
                              <div className="flex items-baseline justify-between text-[10px] text-muted-foreground">
                                <span>Load</span>
                                <span className="num">{util}%</span>
                              </div>
                              <Progress
                                value={util}
                                tone={util >= 95 ? 'rose' : util >= 70 ? 'apricot' : 'primary'}
                                className="mt-1"
                              />
                            </div>

                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 shrink-0 whitespace-nowrap px-2.5 text-xs"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedId(venue.id);
                                setCustomizingVenue(venue);
                              }}
                              aria-label={`Customize 3D layout for ${venue.name}`}
                            >
                              <SlidersHorizontal className="size-3 text-cobalt" /> 3D Studio
                            </Button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>

              {/* Right 5 cols — Stable, Zero-Shift Venue Inspector */}
              <div className="min-w-0 lg:col-span-5">
                <VenueInspector
                  venue={inspectedVenue}
                  hostedEvents={inspectedVenue ? eventsByVenue.get(inspectedVenue.id) ?? [] : []}
                  index={selectedIndex}
                  total={venues.length}
                  onPrev={() => stepVenue(-1)}
                  onNext={() => stepVenue(1)}
                  onEdit={setEditingVenue}
                  onRemove={remove}
                  onOpen3D={setViewing3D}
                  onCustomize3D={setCustomizingVenue}
                />
              </div>
            </div>
          )}
        </>
      )}

      {/* TAB 2 — FREE OPENSTREETMAP DISCOVER NEARBY SCOUT */}
      {tab === 'discover' && (
        <section className="grid gap-5">
          <div className="rounded-2xl border border-border bg-card p-5 shadow-xs">
            <form className="flex flex-wrap items-center gap-2.5" onSubmit={submitDiscover}>
              <div className="relative min-w-56 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search a city, district, or neighborhood (e.g. Portland, Austin, Manila)…"
                  className="h-10 bg-background/70 pl-9"
                  aria-label="Search city or area for nearby venues"
                />
              </div>
              <Button type="submit" size="default" className="h-10" disabled={discoverState.loading}>
                {discoverState.loading ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Scouting…
                  </>
                ) : (
                  <>
                    <Search className="size-4" /> Search
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="default"
                className="h-10"
                onClick={useMyLocation}
                disabled={locating || discoverState.loading}
              >
                {locating ? <Loader2 className="size-4 animate-spin" /> : <LocateFixed className="size-4 text-cobalt" />}
                Use My Location
              </Button>
            </form>

            {/* Radius & Category Pills */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="num mr-1 text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Radius</span>
                {RADIUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setRadius(opt.value);
                      if (discoverState.data?.center) {
                        runDiscover({
                          lat: discoverState.data.center.lat,
                          lon: discoverState.data.center.lon,
                          q: discoverState.data.center.label,
                          radius: opt.value,
                        });
                      }
                    }}
                    className={cn(
                      'hover-pill num rounded-full border px-2.5 py-1 text-xs',
                      radius === opt.value
                        ? 'border-cobalt/35 bg-cobalt/10 font-medium text-cobalt'
                        : 'border-border bg-background/60 text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {CATEGORY_FILTERS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={cn(
                      'hover-pill rounded-full border px-2.5 py-1 text-xs',
                      categoryFilter === cat.id
                        ? 'border-cobalt/35 bg-cobalt/10 font-medium text-cobalt'
                        : 'border-border bg-background/60 text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {discoverState.error && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/35 bg-destructive/8 px-4 py-3 text-sm text-destructive">
              <span>{discoverState.error}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => searchText.trim() && runDiscover({ q: searchText.trim(), radius })}
              >
                <RefreshCw className="size-3.5" /> Retry
              </Button>
            </div>
          )}

          {discoverState.loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="h-52 animate-pulse rounded-xl border border-border bg-card/65" />
              ))}
            </div>
          ) : !discoverState.data ? (
            <Empty
              title="Scout real nearby event spaces for free"
              body="Enter any city or neighborhood above (or share your location) to search conference halls, arts centers, hotels, and coworking venues via OpenStreetMap."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  {['Portland, OR', 'Austin, TX', 'San Francisco, CA'].map((city) => (
                    <Button
                      key={city}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSearchText(city);
                        runDiscover({ q: city, radius });
                      }}
                    >
                      Try {city}
                    </Button>
                  ))}
                </div>
              }
            />
          ) : discoveredVenues.length === 0 ? (
            <Empty
              title="No spaces matched those filters"
              body="Try expanding the radius or switching the category pill back to All."
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  Showing <strong className="num text-foreground">{discoveredVenues.length}</strong> spaces near{' '}
                  <strong className="text-foreground">{discoverState.data.center.label}</strong>
                </span>
                <span>Powered by OpenStreetMap contributors</span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {discoveredVenues.map((venue) => {
                  const alreadyAdded =
                    Boolean(importedIds[venue.osmId]) || existingVenueNames.has(venue.name.trim().toLowerCase());
                  const isImporting = importingId === venue.osmId;
                  const mailtoHref = venue.email
                    ? `mailto:${encodeURIComponent(venue.email)}?subject=${encodeURIComponent(`Event Venue Inquiry — ${venue.name}`)}&body=${encodeURIComponent(buildInquiryTemplate(venue))}`
                    : null;

                  return (
                    <article key={venue.osmId} className="stage-card flex flex-col justify-between rounded-xl p-4">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <Badge variant="outline" className="text-[11px]">
                            {venue.categoryLabel}
                          </Badge>
                          <span className="num rounded-full border border-border bg-paper-sunk/60 px-2 py-0.5 text-[11px] text-foreground/85">
                            {formatDistance(venue.distanceMeters)}
                          </span>
                        </div>

                        <h3 className="mt-3 font-display text-base leading-snug font-semibold text-foreground">
                          {venue.name}
                        </h3>

                        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-muted-foreground">
                          <MapPin className="mt-0.5 size-3.5 shrink-0 text-cobalt" />
                          <span>{venue.address || `${venue.lat.toFixed(4)}, ${venue.lon.toFixed(4)}`}</span>
                        </p>

                        {venue.capacity && (
                          <p className="num mt-2 text-xs text-foreground/80">Tagged capacity: {venue.capacity}</p>
                        )}

                        <div className="mt-3.5 flex flex-wrap gap-1.5">
                          {mailtoHref && (
                            <a
                              href={mailtoHref}
                              className="hover-pill inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-foreground hover:text-cobalt"
                            >
                              <Mail className="size-3" /> Email
                            </a>
                          )}
                          {venue.phone && (
                            <a
                              href={`tel:${venue.phone}`}
                              className="hover-pill inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-foreground hover:text-cobalt"
                            >
                              <Phone className="size-3" /> Call
                            </a>
                          )}
                          {venue.website && (
                            <a
                              href={venue.website}
                              target="_blank"
                              rel="noreferrer"
                              className="hover-pill inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-foreground hover:text-cobalt"
                            >
                              <Globe className="size-3" /> Website
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => copyInquiry(venue)}
                            className="hover-pill inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-foreground hover:text-cobalt"
                          >
                            <Copy className="size-3" /> Copy Inquiry
                          </button>
                          <a
                            href={venue.osmUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="hover-pill inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground hover:text-cobalt"
                          >
                            OSM <ExternalLink className="size-2.5" />
                          </a>
                        </div>
                      </div>

                      <div className="mt-4 border-t border-border pt-3">
                        <Button
                          type="button"
                          size="sm"
                          variant={alreadyAdded ? 'outline' : 'default'}
                          className={cn('w-full', alreadyAdded && 'border-press/40 bg-press/10 text-press')}
                          disabled={alreadyAdded || isImporting}
                          onClick={() => importVenue(venue)}
                        >
                          {alreadyAdded ? (
                            <>
                              <Check className="size-3.5" /> Added to My Venues
                            </>
                          ) : isImporting ? (
                            <>
                              <Loader2 className="size-3.5 animate-spin" /> Importing…
                            </>
                          ) : (
                            <>
                              <Plus className="size-3.5" /> Import to My Venues
                            </>
                          )}
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>

              <p className="text-center text-xs text-muted-foreground">
                Powered by{' '}
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noreferrer"
                  className="text-cobalt hover:underline"
                >
                  OpenStreetMap contributors
                </a>
                . Free &amp; open-source geocoding and venue discovery.
              </p>
            </>
          )}
        </section>
      )}

      {/* Full Interactive 3D Venue Viewer Modal */}
      <Venue3DModal
        open={Boolean(viewing3D)}
        onOpenChange={(open) => !open && setViewing3D(null)}
        venue={viewing3D}
        hostedEvents={viewing3D ? eventsByVenue.get(viewing3D.id) ?? [] : []}
        onCustomize={(v) => setCustomizingVenue(v)}
      />

      {/* Full-Screen 3D Venue Customizer Studio */}
      <VenueCustomizerFullscreen
        open={Boolean(customizingVenue)}
        venueName={customizingVenue?.name ?? 'Venue'}
        initialLayout={customizingVenue ? normalizeVenue3DLayout(customizingVenue.layout_config, customizingVenue) : null}
        venueCapacity={customizingVenue?.capacity ?? 0}
        saving={savingLayout}
        onCancel={() => setCustomizingVenue(null)}
        onSave={saveVenue3DLayout}
      />

      {/* Add / Edit Venue Dialog */}
      <VenueDialog
        open={creating}
        onOpenChange={setCreating}
        onSaved={(savedVenue) => {
          list.reload();
          if (savedVenue?.id) setSelectedId(savedVenue.id);
        }}
      />
      <VenueDialog
        open={Boolean(editingVenue)}
        onOpenChange={(open) => !open && setEditingVenue(null)}
        venue={editingVenue}
        onSaved={(savedVenue) => {
          list.reload();
          if (savedVenue?.id) setSelectedId(savedVenue.id);
        }}
      />
    </div>
  );
}
