import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Box, ExternalLink, MapPin, RotateCcw, SlidersHorizontal } from 'lucide-react';

import { Venue3DCanvas } from '@/components/venue-3d-canvas.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { api } from '@/lib/api';
import { dateShort, money, statusLabel } from '@/lib/format';
import { expandVenueLayout, normalizeVenue3DLayout } from '@/lib/venue-layout';
import { cn } from '@/lib/utils';

export function Venue3DModal({ open, onOpenChange, venue, hostedEvents = [], onCustomize }) {
  const canvasRef = useRef(null);
  const [selectedEventId, setSelectedEventId] = useState('custom');
  const [customPct, setCustomPct] = useState(45);
  const [liveSeatAssignments, setLiveSeatAssignments] = useState(null);
  const [previewSeat, setPreviewSeat] = useState(null);
  const [activeCam, setActiveCam] = useState('iso');

  useEffect(() => {
    if (!open || !venue) return;
    setPreviewSeat(null);
    setActiveCam('iso');
    if (hostedEvents.length > 0) {
      const liveOrNext = hostedEvents.find((e) => e.status === 'live' || e.status === 'published') ?? hostedEvents[0];
      setSelectedEventId(liveOrNext.id);
    } else {
      setSelectedEventId('custom');
      setCustomPct(45);
    }
  }, [open, venue, hostedEvents]);

  const layout = useMemo(() => (venue ? normalizeVenue3DLayout(venue.layout_config, venue) : null), [venue]);
  const expanded = useMemo(() => (layout ? expandVenueLayout(layout) : null), [layout]);

  const simulatedEvent = useMemo(
    () => (selectedEventId === 'custom' ? null : hostedEvents.find((e) => e.id === selectedEventId) ?? null),
    [selectedEventId, hostedEvents],
  );

  // Fetch REAL organizer seat assignments (booked + checked-in) for the selected hosted event
  useEffect(() => {
    if (!open || !simulatedEvent?.id) {
      setLiveSeatAssignments(null);
      return undefined;
    }
    let cancelled = false;
    api(`/api/events/${encodeURIComponent(simulatedEvent.id)}`)
      .then((res) => {
        if (!cancelled) setLiveSeatAssignments(Array.isArray(res?.seatAssignments) ? res.seatAssignments : []);
      })
      .catch(() => {
        if (!cancelled) setLiveSeatAssignments(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, simulatedEvent?.id]);

  const isOrganizerLiveMode = Boolean(simulatedEvent && Array.isArray(liveSeatAssignments));

  const customTakenSeats = useMemo(() => {
    if (!expanded || isOrganizerLiveMode) return [];
    const count = Math.round((expanded.totalSeats * customPct) / 100);
    return expanded.seats.slice(0, count).map((s) => s.seatId);
  }, [expanded, isOrganizerLiveMode, customPct]);

  if (!venue || !layout || !expanded) return null;

  const fullLocation = [venue.address, venue.city].filter(Boolean).join(', ');
  const osmDirectionsUrl = fullLocation
    ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(fullLocation)}`
    : null;

  const vipCount = expanded.seats.filter((s) => s.tier === 'vip').length;
  const bookedAssignments = liveSeatAssignments ?? [];
  const checkedInCount = bookedAssignments.filter((a) => a.status === 'checked_in' || a.checkedInAt).length;
  const takenCount = isOrganizerLiveMode ? bookedAssignments.length : customTakenSeats.length;
  const availableCount = Math.max(0, expanded.totalSeats - takenCount);

  function setCamera(preset) {
    setActiveCam(preset);
    canvasRef.current?.setCameraPreset(preset);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] w-[calc(100%-2rem)] max-w-6xl overflow-y-auto p-5 sm:p-6">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="primary" className="text-[11px]">
              <Box className="size-3" /> Interactive 3D Venue
            </Badge>
            <Badge variant="outline" className="num text-[11px]">
              {expanded.totalSeats} bookable seats · {layout.roomWidth}m × {layout.roomDepth}m
            </Badge>
          </div>
          <DialogTitle className="mt-1 text-xl">{venue.name}</DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5 text-cobalt" />
              {fullLocation || 'Address TBD'}
            </span>
            <span aria-hidden>·</span>
            <span className="num">{venue.capacity} room capacity</span>
            <span aria-hidden>·</span>
            <span className="num">{money(venue.hourly_rate_cents)}/day</span>
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-5 lg:grid-cols-[1.95fr_1fr]">
          {/* Left (~68%) — Real Three.js Interactive 3D Venue */}
          <div className="relative h-[430px] overflow-hidden rounded-xl border border-border bg-paper lg:h-[500px]">
            <Venue3DCanvas
              ref={canvasRef}
              mode={isOrganizerLiveMode ? 'organizer' : 'attendee'}
              layout={layout}
              takenSeats={customTakenSeats}
              seatAssignments={bookedAssignments}
              selectedSeatId={previewSeat?.seatId ?? null}
              onSeatSelect={(seat) =>
                setPreviewSeat((prev) => (!seat || prev?.seatId === seat.seatId ? null : seat))
              }
            />

            {/* Floating Top-Left Legend */}
            <div className="glass-dock pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap items-center gap-2.5 rounded-full border px-3 py-1 text-[11px]">
              {isOrganizerLiveMode ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-press" /> Checked-In ({checkedInCount})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-cobalt" /> Booked ({Math.max(0, takenCount - checkedInCount)})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full border border-foreground/30 bg-[#e3dfd3]" /> Open ({availableCount})
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-cobalt" /> Standard
                  </span>
                  {vipCount > 0 && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-2 rounded-full bg-apricot" /> VIP
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full bg-[#b8b4aa]" /> Taken ({takenCount})
                  </span>
                </>
              )}
            </div>

            {/* Floating Top-Right Camera Presets */}
            <div className="glass-dock absolute top-3 right-3 z-10 inline-flex items-center gap-0.5 rounded-full border p-0.5">
              {[
                { id: 'iso', label: '3D' },
                { id: 'top', label: 'Top' },
                { id: 'stage', label: 'Stage' },
              ].map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => setCamera(cam.id)}
                  className={cn(
                    'rounded-full px-2.5 py-1 text-[11px] transition-colors',
                    activeCam === cam.id
                      ? 'bg-cobalt font-medium text-white'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {cam.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCamera('iso')}
                className="rounded-full p-1 text-muted-foreground hover:text-foreground"
                aria-label="Reset 3D camera"
                title="Reset camera"
              >
                <RotateCcw className="size-3" />
              </button>
            </div>
          </div>

          {/* Right (~32%) — Live Occupancy Inspector & Actions */}
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-paper-sunk/40 p-4">
            <div className="grid gap-4">
              {/* Hosted Event Selector */}
              <div className="grid gap-2">
                <Label className="text-xs font-semibold">Live Seating Overlay</Label>
                <Select
                  value={selectedEventId}
                  onValueChange={(val) => {
                    setPreviewSeat(null);
                    setSelectedEventId(val);
                  }}
                >
                  <SelectTrigger className="bg-card text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {hostedEvents.map((ev) => (
                      <SelectItem key={ev.id} value={ev.id}>
                        {ev.title} ({dateShort(ev.starts_at)})
                      </SelectItem>
                    ))}
                    <SelectItem value="custom">Custom Preview Slider (0%–100%)</SelectItem>
                  </SelectContent>
                </Select>

                {selectedEventId === 'custom' ? (
                  <div className="mt-1 rounded-lg border border-border bg-card p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Preview Occupancy</span>
                      <span className="num font-semibold text-cobalt">{customPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={customPct}
                      onChange={(e) => setCustomPct(Number(e.target.value))}
                      className="mt-2 w-full accent-[var(--cobalt)]"
                      aria-label="Simulated room occupancy percentage"
                    />
                    <div className="num mt-1.5 flex justify-between text-[11px] text-muted-foreground">
                      <span>{takenCount} taken</span>
                      <span className="text-press">{availableCount} open</span>
                    </div>
                  </div>
                ) : simulatedEvent ? (
                  <div className="rounded-lg border border-border bg-card p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-foreground">{simulatedEvent.title}</span>
                      <Badge variant="outline" className="text-[10px]">
                        {statusLabel[simulatedEvent.status] ?? simulatedEvent.status}
                      </Badge>
                    </div>
                    <div className="num mt-2 grid grid-cols-3 gap-2 border-t border-border pt-2 text-center">
                      <div>
                        <div className="text-[10px] text-muted-foreground">Seats Picked</div>
                        <div className="font-semibold text-cobalt">
                          {takenCount}/{expanded.totalSeats}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">Checked-In</div>
                        <div className="font-semibold text-press">{checkedInCount}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-muted-foreground">Open Seats</div>
                        <div className="font-semibold text-foreground">{availableCount}</div>
                      </div>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                      <Link
                        to={`/app/events/${simulatedEvent.id}?tab=seats`}
                        onClick={() => onOpenChange(false)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-cobalt hover:underline"
                      >
                        Event 3D Seats <ArrowUpRight className="size-3" />
                      </Link>
                      {simulatedEvent.slug && (
                        <Link
                          to={`/invite/${simulatedEvent.slug}`}
                          onClick={() => onOpenChange(false)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-press hover:underline"
                        >
                          Attendee 3D Link <ExternalLink className="size-3" />
                        </Link>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Clicked Seat Preview */}
              {previewSeat && (
                <div className="rounded-lg border border-press/35 bg-press/8 px-3 py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{previewSeat.seatLabel}</span>
                    <Badge
                      variant={
                        previewSeat.assignment
                          ? previewSeat.assignment.status === 'checked_in'
                            ? 'press'
                            : 'primary'
                          : previewSeat.tier === 'vip'
                            ? 'apricot'
                            : 'outline'
                      }
                      className="text-[10px] uppercase"
                    >
                      {previewSeat.assignment
                        ? previewSeat.assignment.status === 'checked_in'
                          ? 'Checked In'
                          : 'Booked'
                        : previewSeat.tier}
                    </Badge>
                  </div>
                  {previewSeat.assignment ? (
                    <div className="mt-1.5 grid gap-0.5 text-[11px]">
                      <span className="font-medium text-foreground">{previewSeat.assignment.attendeeName}</span>
                      <span className="font-mono text-muted-foreground">{previewSeat.assignment.ticketCode}</span>
                    </div>
                  ) : (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Available for attendees to claim on the invite link.
                    </p>
                  )}
                </div>
              )}

              {/* Architecture Specs */}
              <div className="grid gap-2 border-t border-border pt-3">
                <span className="num text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                  3D Layout Inventory
                </span>
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                    <dt className="text-[10px] text-muted-foreground">Room Size</dt>
                    <dd className="num mt-0.5 font-medium">
                      {layout.roomWidth}m × {layout.roomDepth}m
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                    <dt className="text-[10px] text-muted-foreground">Bookable Seats</dt>
                    <dd className="num mt-0.5 font-medium">
                      {expanded.totalSeats} ({vipCount} VIP)
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                    <dt className="text-[10px] text-muted-foreground">Tables</dt>
                    <dd className="num mt-0.5 font-medium">{expanded.tables.length}</dd>
                  </div>
                  <div className="rounded-lg border border-border bg-card px-2.5 py-2">
                    <dt className="text-[10px] text-muted-foreground">Stages &amp; Desks</dt>
                    <dd className="num mt-0.5 font-medium">
                      {expanded.stages.length} / {expanded.desks.length}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            {/* Bottom Actions */}
            <div className="grid gap-2 border-t border-border pt-3">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  onCustomize?.(venue);
                }}
              >
                <SlidersHorizontal className="size-3.5" /> Customize Venue (3D)
              </Button>
              {osmDirectionsUrl && (
                <Button asChild type="button" size="sm" variant="outline">
                  <a href={osmDirectionsUrl} target="_blank" rel="noreferrer">
                    OpenStreetMap Directions <ExternalLink className="size-3.5" />
                  </a>
                </Button>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
