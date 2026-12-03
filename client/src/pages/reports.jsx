import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Armchair,
  ArrowRight,
  Box,
  ChevronDown,
  Download,
  FilterX,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';

import { Empty, PageHeader } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { compact, dateShort, money, statusLabel, statusTone } from '@/lib/format';
import { useAnalyticsStream, useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const SORT_OPTIONS = [
  { id: 'fillRate', label: 'Fill Rate %' },
  { id: 'registered', label: 'Registrations' },
  { id: 'checkinRate', label: 'Check-In %' },
  { id: 'seated', label: '3D Seats' },
  { id: 'budget', label: 'Budget Spend' },
];

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function ReportsSkeleton() {
  return (
    <div className="grid gap-6" aria-busy="true" aria-live="polite">
      <div className="h-16 animate-pulse rounded-xl border border-border bg-card/60" />
      <div className="h-44 animate-pulse rounded-2xl border border-border bg-card/60" />
      <div className="h-72 animate-pulse rounded-2xl border border-border bg-card/60" />
      <div className="h-52 animate-pulse rounded-2xl border border-border bg-card/60" />
      <span className="sr-only">Loading interactive reports</span>
    </div>
  );
}

export default function ReportsPage() {
  const analytics = useApi('/api/analytics');

  const [mixMode, setMixMode] = useState('status'); // 'status' | 'seating'
  const [hoveredSlice, setHoveredSlice] = useState(null);
  const [lockedSlice, setLockedSlice] = useState(null);
  const [sortBy, setSortBy] = useState('fillRate');
  const [expandedId, setExpandedId] = useState(null);
  const [hoveredRowId, setHoveredRowId] = useState(null);

  const reloadAnalytics = analytics.reload;
  useAnalyticsStream({
    onSnapshot: () => reloadAnalytics(),
    onSeatBooked: () => reloadAnalytics(),
  });

  const data = analytics.data;
  const totals = data?.totals ?? null;
  const categories = useMemo(() => data?.categories ?? [], [data?.categories]);
  const ticketTypes = useMemo(() => data?.ticketTypes ?? [], [data?.ticketTypes]);

  const enrichedEvents = useMemo(() => {
    const raw = data?.eventsReport ?? [];
    return raw.map((ev) => {
      const fillRate = ev.capacity > 0 ? Math.min(100, Math.round((ev.registered / ev.capacity) * 100)) : 0;
      const checkinRate = ev.registered > 0 ? Math.min(100, Math.round((ev.checkedIn / ev.registered) * 100)) : 0;
      const seatedRate = ev.totalSeats > 0 ? Math.min(100, Math.round((ev.seatedCount / ev.totalSeats) * 100)) : 0;
      const budgetUtil = ev.budgetPlanned > 0 ? Math.round((ev.budgetSpent / ev.budgetPlanned) * 100) : 0;
      const costPerGuest = ev.registered > 0 ? Math.round(ev.budgetSpent / ev.registered) : 0;
      const generalRsvp = Math.max(0, ev.registered - ev.seatedCount);
      return {
        ...ev,
        fillRate,
        checkinRate,
        seatedRate,
        budgetUtil,
        overBudget: ev.budgetSpent > ev.budgetPlanned && ev.budgetPlanned > 0,
        costPerGuest,
        generalRsvp,
      };
    });
  }, [data?.eventsReport]);

  // Build proportional conversion ribbon segments
  const mixSegments = useMemo(() => {
    if (!totals) return [];
    if (mixMode === 'seating') {
      const seated = totals.seated_count ?? 0;
      const general = totals.general_rsvp_count ?? Math.max(0, (totals.registrations ?? 0) - seated);
      const total = Math.max(1, seated + general);
      return [
        {
          id: 'seated',
          label: '3D Seat Picked',
          count: seated,
          pct: Math.round((seated / total) * 100),
          color: '#2b3fe0',
          swatch: 'bg-cobalt',
          hatched: false,
          matchEvent: (ev) => ev.seatedCount > 0,
          sliceValue: (ev) => ev.seatedCount,
        },
        {
          id: 'general',
          label: 'General RSVP',
          count: general,
          pct: Math.round((general / total) * 100),
          color: '#0d6b52',
          swatch: 'bg-press',
          hatched: true,
          matchEvent: (ev) => ev.generalRsvp > 0,
          sliceValue: (ev) => ev.generalRsvp,
        },
      ];
    }

    const checkedIn = totals.checked_in ?? 0;
    const confirmedPending = totals.confirmed_pending ?? Math.max(0, (totals.registrations ?? 0) - checkedIn - (totals.waitlisted ?? 0));
    const waitlisted = totals.waitlisted ?? 0;
    const cancelled = totals.cancelled ?? 0;
    const total = Math.max(1, checkedIn + confirmedPending + waitlisted + cancelled);

    return [
      {
        id: 'checked_in',
        label: 'Checked-In',
        count: checkedIn,
        pct: Math.round((checkedIn / total) * 100),
        color: '#0d6b52',
        swatch: 'bg-press',
        hatched: false,
        matchEvent: (ev) => ev.checkedIn > 0,
        sliceValue: (ev) => ev.checkedIn,
      },
      {
        id: 'confirmed_pending',
        label: 'Confirmed · Pending Door',
        count: confirmedPending,
        pct: Math.round((confirmedPending / total) * 100),
        color: '#2b3fe0',
        swatch: 'bg-cobalt',
        hatched: false,
        matchEvent: (ev) => ev.confirmedPending > 0,
        sliceValue: (ev) => ev.confirmedPending,
      },
      {
        id: 'waitlisted',
        label: 'Waitlisted',
        count: waitlisted,
        pct: Math.round((waitlisted / total) * 100),
        color: '#d9781f',
        swatch: 'bg-apricot',
        hatched: true,
        matchEvent: (ev) => ev.waitlisted > 0,
        sliceValue: (ev) => ev.waitlisted,
      },
      {
        id: 'cancelled',
        label: 'Cancelled',
        count: cancelled,
        pct: Math.round((cancelled / total) * 100),
        color: '#f5406e',
        swatch: 'bg-rose',
        hatched: true,
        matchEvent: (ev) => ev.cancelled > 0,
        sliceValue: (ev) => ev.cancelled,
      },
    ];
  }, [totals, mixMode]);

  const activeSliceId = hoveredSlice ?? lockedSlice;
  const activeSliceMeta = useMemo(
    () => mixSegments.find((s) => s.id === activeSliceId) ?? null,
    [mixSegments, activeSliceId],
  );
  const lockedSliceMeta = useMemo(
    () => mixSegments.find((s) => s.id === lockedSlice) ?? null,
    [mixSegments, lockedSlice],
  );

  // Compute proportional ribbon layout coordinates (SVG 800x54)
  const ribbonRects = useMemo(() => {
    const W = 800;
    const gap = 6;
    const nonZero = mixSegments.filter((s) => s.count > 0);
    if (nonZero.length === 0) return [];
    const totalCount = nonZero.reduce((sum, s) => sum + s.count, 0);
    const usableW = W - gap * Math.max(0, nonZero.length - 1);
    let cursorX = 0;
    return nonZero.map((seg, idx) => {
      const rawW = (seg.count / totalCount) * usableW;
      const width = idx === nonZero.length - 1 ? Math.max(24, W - cursorX) : Math.max(24, rawW);
      const rect = { ...seg, x: cursorX, width };
      cursorX += width + gap;
      return rect;
    });
  }, [mixSegments]);

  // Sorted & cross-filtered Frontier Leaderboard rows
  const leaderboard = useMemo(() => {
    const filtered = lockedSliceMeta
      ? enrichedEvents.filter((ev) => lockedSliceMeta.matchEvent(ev))
      : enrichedEvents;

    return [...filtered].sort((a, b) => {
      if (sortBy === 'fillRate') return b.fillRate - a.fillRate || b.registered - a.registered;
      if (sortBy === 'registered') return b.registered - a.registered || b.fillRate - a.fillRate;
      if (sortBy === 'checkinRate') return b.checkinRate - a.checkinRate || b.checkedIn - a.checkedIn;
      if (sortBy === 'seated') return b.seatedCount - a.seatedCount || b.totalSeats - a.totalSeats;
      return b.budgetSpent - a.budgetSpent || b.budgetPlanned - a.budgetPlanned;
    });
  }, [enrichedEvents, lockedSliceMeta, sortBy]);

  const maxSpend = useMemo(
    () => Math.max(10000, ...enrichedEvents.map((e) => Math.max(e.budgetPlanned, e.budgetSpent))),
    [enrichedEvents],
  );

  const totalDemand = useMemo(
    () => mixSegments.reduce((sum, s) => sum + s.count, 0),
    [mixSegments],
  );

  function switchMixMode(nextMode) {
    setMixMode(nextMode);
    setHoveredSlice(null);
    setLockedSlice(null);
  }

  function exportCsv() {
    const header = [
      'Event',
      'Status',
      'Category',
      'Start',
      'Venue',
      'Capacity',
      'Registered',
      'Checked In',
      'Waitlisted',
      'Cancelled',
      'Turnout %',
      '3D Total Seats',
      '3D Seats Picked',
      'Budget Planned',
      'Budget Actual',
      'Cost Per Guest',
      'Variance',
    ];
    const lines = enrichedEvents.map((event) => [
      event.title,
      event.status,
      event.category,
      new Date(event.starts_at).toISOString(),
      event.venue_name ?? '',
      event.capacity,
      event.registered,
      event.checkedIn,
      event.waitlisted,
      event.cancelled,
      event.checkinRate,
      event.totalSeats,
      event.seatedCount,
      (event.budgetPlanned / 100).toFixed(2),
      (event.budgetSpent / 100).toFixed(2),
      (event.costPerGuest / 100).toFixed(2),
      ((event.budgetPlanned - event.budgetSpent) / 100).toFixed(2),
    ]);

    const csv = [header, ...lines].map((row) => row.map(csvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `eventure-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function primaryMetricLabel(ev) {
    if (sortBy === 'fillRate') return { main: `${ev.fillRate}%`, sub: `${ev.registered}/${ev.capacity}` };
    if (sortBy === 'registered') return { main: compact(ev.registered), sub: `${ev.fillRate}% filled` };
    if (sortBy === 'checkinRate') return { main: `${ev.checkinRate}%`, sub: `${ev.checkedIn} checked in` };
    if (sortBy === 'seated') {
      return ev.totalSeats > 0
        ? { main: `${ev.seatedCount}/${ev.totalSeats}`, sub: `${ev.seatedRate}% 3D seated` }
        : { main: '—', sub: 'No 3D map' };
    }
    return { main: money(ev.budgetSpent), sub: `${ev.budgetUtil}% of plan` };
  }

  if (analytics.loading && !analytics.data) return <ReportsSkeleton />;

  if (analytics.error) {
    return (
      <div className="stage-card flex flex-wrap items-center justify-between gap-4 rounded-2xl border-destructive/35 bg-destructive/10 p-5 text-sm text-destructive">
        <span>{analytics.error.message ?? 'Could not load reports.'}</span>
        <Button type="button" size="sm" variant="outline" onClick={analytics.reload}>
          <RefreshCw className="size-3.5" /> Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="reveal grid gap-6">
      <PageHeader
        title="Reports & Telemetry"
        description="Cross-filtered attendance conversion, live 3D seating adoption, and spend efficiency across every event."
        meta={
          <>
            <span className="num">{enrichedEvents.length} events tracked</span>
            <span aria-hidden>·</span>
            <span className="num">{compact(totals?.registrations ?? 0)} active registrations</span>
            <span aria-hidden>·</span>
            <span className="num">{compact(totals?.seated_count ?? 0)} 3D seats claimed</span>
          </>
        }
      >
        <Button size="sm" variant="outline" onClick={exportCsv} disabled={enrichedEvents.length === 0}>
          <Download className="size-3.5" /> Export CSV
        </Button>
      </PageHeader>

      {enrichedEvents.length === 0 ? (
        <Empty
          title="No report data yet"
          body="Publish an event and collect RSVPs to unlock live conversion ribbons, ranked performance leaderboards, and spend efficiency insights."
        />
      ) : (
        <>
          {/* VISUALIZATION 1 — INTERACTIVE ATTENDANCE & TICKET MIX FLOW VISUALIZER */}
          <section className="stage-card overflow-hidden rounded-2xl">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-paper-sunk/40 px-5 py-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base font-semibold text-foreground">
                    Attendance &amp; Mix Conversion Ribbon
                  </h2>
                  <Badge variant="outline" className="num text-[10px]">
                    {compact(totalDemand)} total
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Hover or click any segment to cross-filter the ranked Event Leaderboard below.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {lockedSliceMeta && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1.5 border-cobalt/35 bg-cobalt/8 px-2.5 text-xs text-cobalt"
                    onClick={() => setLockedSlice(null)}
                  >
                    <FilterX className="size-3.5" /> Reset Filter ({lockedSliceMeta.label})
                  </Button>
                )}

                <div className="inline-flex rounded-full border border-border bg-card p-0.5" role="tablist" aria-label="Mix breakdown mode">
                  {[
                    { id: 'status', label: 'Status Flow' },
                    { id: 'seating', label: '3D Seated vs. General' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="tab"
                      aria-selected={mixMode === opt.id}
                      onClick={() => switchMixMode(opt.id)}
                      className={cn(
                        'rounded-full px-3 py-1 text-xs transition-colors',
                        mixMode === opt.id
                          ? 'bg-ink font-medium text-paper'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </header>

            <div className="p-5" onMouseLeave={() => setHoveredSlice(null)}>
              {/* Interactive Proportional SVG Ribbon */}
              <svg
                viewBox="0 0 800 58"
                className="h-14 w-full select-none"
                role="img"
                aria-label="Interactive attendance conversion ribbon"
              >
                <defs>
                  <pattern
                    id="report-hatch"
                    width="6"
                    height="6"
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(45)"
                  >
                    <line x1="0" y1="0" x2="0" y2="6" stroke="#fbfaf6" strokeOpacity="0.28" strokeWidth="1.4" />
                  </pattern>
                </defs>

                {ribbonRects.length === 0 ? (
                  <rect x="0" y="6" width="800" height="44" rx="10" fill="#e6e1d3" />
                ) : (
                  ribbonRects.map((seg) => {
                    const isFocused = !activeSliceId || activeSliceId === seg.id;
                    const isLocked = lockedSlice === seg.id;
                    return (
                      <g
                        key={seg.id}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredSlice(seg.id)}
                        onClick={() => setLockedSlice((prev) => (prev === seg.id ? null : seg.id))}
                        style={{
                          opacity: isFocused ? 1 : 0.28,
                          transition: 'opacity 180ms ease-out',
                        }}
                      >
                        <rect
                          x={seg.x}
                          y={isLocked ? 3 : 6}
                          width={seg.width}
                          height={isLocked ? 50 : 44}
                          rx="8"
                          fill={seg.color}
                          stroke="#17161b"
                          strokeOpacity={isLocked ? 0.9 : 0.25}
                          strokeWidth={isLocked ? 1.8 : 1}
                        />
                        {seg.hatched && (
                          <rect
                            x={seg.x}
                            y={isLocked ? 3 : 6}
                            width={seg.width}
                            height={isLocked ? 50 : 44}
                            rx="8"
                            fill="url(#report-hatch)"
                            pointerEvents="none"
                          />
                        )}
                        {seg.width >= 74 && (
                          <text
                            x={seg.x + seg.width / 2}
                            y="32"
                            textAnchor="middle"
                            fontSize="12"
                            fontWeight="600"
                            fill="#fbfaf6"
                            fontFamily="var(--font-mono)"
                            pointerEvents="none"
                          >
                            {seg.pct}% ({compact(seg.count)})
                          </text>
                        )}
                      </g>
                    );
                  })
                )}
              </svg>

              {/* Clickable Segment Legend Tiles */}
              <div
                className={cn(
                  'mt-4 grid gap-2.5',
                  mixMode === 'seating' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2 lg:grid-cols-4',
                )}
              >
                {mixSegments.map((seg) => {
                  const isLocked = lockedSlice === seg.id;
                  const isHovered = hoveredSlice === seg.id;
                  const dimmed = Boolean(activeSliceId && activeSliceId !== seg.id);
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onMouseEnter={() => setHoveredSlice(seg.id)}
                      onClick={() => setLockedSlice((prev) => (prev === seg.id ? null : seg.id))}
                      aria-pressed={isLocked}
                      className={cn(
                        'rounded-xl border px-3.5 py-2.5 text-left transition-all duration-150',
                        isLocked
                          ? 'border-ink bg-ink text-paper shadow-xs'
                          : isHovered
                            ? 'border-cobalt/45 bg-cobalt/[0.06] text-foreground'
                            : 'border-border bg-paper-sunk/35 text-foreground hover:border-rule-strong',
                        dimmed && !isLocked && 'opacity-55',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className={cn('size-2 shrink-0 rounded-full', seg.swatch)} aria-hidden />
                          <span className={cn('truncate', isLocked ? 'text-paper/80' : 'text-muted-foreground')}>
                            {seg.label}
                          </span>
                        </span>
                        <span className={cn('num font-semibold', isLocked ? 'text-paper' : 'text-foreground')}>
                          {seg.pct}%
                        </span>
                      </div>
                      <div className="num mt-1 font-display text-lg leading-none font-semibold">
                        {compact(seg.count)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* VISUALIZATION 2 — INTERACTIVE FRONTIER-STYLE EVENT PERFORMANCE LEADERBOARD */}
          <section className="stage-card overflow-hidden rounded-2xl">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-paper-sunk/40 px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <SlidersHorizontal className="size-4 text-cobalt" />
                <h2 className="font-display text-base font-semibold text-foreground">
                  Event Performance Leaderboard
                </h2>
                {activeSliceMeta && (
                  <Badge variant="primary" className="text-[11px]">
                    {lockedSlice ? 'Filtered' : 'Highlighting'}: {activeSliceMeta.label}
                  </Badge>
                )}
              </div>

              {/* Segmented Sort Switcher */}
              <div
                className="inline-flex flex-wrap items-center rounded-lg border border-border bg-card p-0.5"
                role="tablist"
                aria-label="Sort leaderboard by"
              >
                {SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={sortBy === opt.id}
                    onClick={() => setSortBy(opt.id)}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs transition-colors',
                      sortBy === opt.id
                        ? 'bg-cobalt font-medium text-white shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </header>

            {leaderboard.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-muted-foreground">
                No events match the active filter.{' '}
                <button
                  type="button"
                  onClick={() => setLockedSlice(null)}
                  className="font-medium text-cobalt hover:underline"
                >
                  Reset filter
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-border" onMouseLeave={() => setHoveredRowId(null)}>
                {leaderboard.map((ev, idx) => {
                  const rank = String(idx + 1).padStart(2, '0');
                  const metric = primaryMetricLabel(ev);
                  const isExpanded = expandedId === ev.id;
                  const isHovered = hoveredRowId === ev.id;
                  const matchesHoverSlice = !activeSliceMeta || activeSliceMeta.matchEvent(ev);
                  const regBarPct = ev.capacity > 0 ? Math.min(100, Math.round((ev.registered / ev.capacity) * 100)) : 0;
                  const inBarPct = ev.capacity > 0 ? Math.min(100, Math.round((ev.checkedIn / ev.capacity) * 100)) : 0;

                  return (
                    <li
                      key={ev.id}
                      onMouseEnter={() => setHoveredRowId(ev.id)}
                      className={cn(
                        'transition-opacity duration-200',
                        !matchesHoverSlice && 'opacity-35',
                      )}
                    >
                      <div
                        className={cn(
                          'cue-row relative grid grid-cols-1 gap-3 px-5 py-3.5 md:grid-cols-[3rem_minmax(0,1.25fr)_minmax(0,1.55fr)_6.5rem_auto] md:items-center md:gap-4',
                          isExpanded && 'bg-cobalt/[0.04]',
                        )}
                      >
                        {/* Rank */}
                        <div className="flex items-center">
                          <span
                            className={cn(
                              'num inline-grid h-7 w-9 place-items-center rounded-md border text-xs font-semibold',
                              idx < 3
                                ? 'border-cobalt/35 bg-cobalt/10 text-cobalt'
                                : 'border-border bg-paper-sunk/60 text-muted-foreground',
                            )}
                          >
                            #{rank}
                          </span>
                        </div>

                        {/* Identity */}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/app/events/${ev.id}`}
                              className="truncate text-sm font-semibold text-foreground transition-colors hover:text-cobalt"
                            >
                              {ev.title}
                            </Link>
                            <Badge variant={statusTone[ev.status] ?? 'muted'} className="shrink-0 text-[10px]">
                              {statusLabel[ev.status] ?? ev.status}
                            </Badge>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {dateShort(ev.starts_at)} · {ev.venue_name ?? 'Venue TBD'}
                            {activeSliceMeta && (
                              <span className="num ml-2 font-medium text-cobalt">
                                · {activeSliceMeta.sliceValue(ev)} {activeSliceMeta.label.split(' ')[0].toLowerCase()}
                              </span>
                            )}
                          </p>
                        </div>

                        {/* Multi-Layer Interactive Benchmark Bar + Hover Crosshair Tooltip */}
                        <div className="relative min-w-0">
                          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                            <span className="num">
                              {ev.registered}/{ev.capacity} reg ·{' '}
                              <span className="text-press">{ev.checkedIn} in</span>
                            </span>
                            {ev.totalSeats > 0 && (
                              <span className="num inline-flex items-center gap-1 text-cobalt">
                                <Armchair className="size-3" /> {ev.seatedCount}/{ev.totalSeats}
                              </span>
                            )}
                          </div>

                          {/* Hatched Capacity Scale -> Cobalt Registered -> Press-Green Checked-In */}
                          <div
                            className="relative mt-1.5 h-3 w-full overflow-hidden rounded-full border border-ink/20"
                            style={{
                              backgroundImage:
                                'repeating-linear-gradient(45deg, #fbfaf6, #fbfaf6 3px, rgba(23,22,27,0.08) 3px, rgba(23,22,27,0.08) 6px)',
                            }}
                          >
                            <div
                              className="absolute inset-y-0 left-0 rounded-full bg-cobalt/80 transition-[width] duration-300"
                              style={{ width: `${regBarPct}%` }}
                            />
                            <div
                              className="absolute inset-y-0 left-0 rounded-full bg-press transition-[width] duration-300"
                              style={{ width: `${inBarPct}%` }}
                            />
                          </div>

                          {/* Floating dark-ink crosshair popover on bar row hover */}
                          {isHovered && !isExpanded && (
                            <div className="pointer-events-none absolute right-0 bottom-full z-20 mb-2 hidden rounded-lg border border-white/15 bg-[#17161b]/95 px-3 py-1.5 text-[11px] text-[#fbfaf6] shadow-md lg:flex lg:items-center lg:gap-3">
                              <span className="num text-[#8ba0ff]">Fill {ev.fillRate}%</span>
                              <span className="num text-[#5ad4b0]">Show-Up {ev.checkinRate}%</span>
                              {ev.waitlisted > 0 && (
                                <span className="num text-[#f4a455]">Waitlist {ev.waitlisted}</span>
                              )}
                              {ev.totalSeats > 0 && (
                                <span className="num text-[#fbfaf6]">
                                  3D {ev.seatedCount}/{ev.totalSeats}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Right-aligned primary sort metric */}
                        <div className="text-left md:text-right">
                          <div className="num font-display text-base leading-none font-semibold text-foreground">
                            {metric.main}
                          </div>
                          <div className="num mt-0.5 text-[11px] text-muted-foreground">{metric.sub}</div>
                        </div>

                        {/* Dedicated Non-Overlapping Expand & Quick Links */}
                        <div className="flex shrink-0 items-center justify-end gap-1">
                          {ev.totalSeats > 0 && (
                            <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs text-cobalt">
                              <Link to={`/app/events/${ev.id}?tab=seats`} title="Inspect Live 3D Seat Map">
                                <Box className="size-3.5" /> 3D
                              </Link>
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedId((prev) => (prev === ev.id ? null : ev.id))}
                          >
                            Details
                            <ChevronDown
                              className={cn('size-3.5 transition-transform duration-200', isExpanded && 'rotate-180')}
                            />
                          </Button>
                        </div>
                      </div>

                      {/* Click-to-Expand Inline Event Breakdown Drawer */}
                      {isExpanded && (
                        <div className="border-t border-border bg-paper-sunk/40 px-5 py-4">
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                            <div className="rounded-lg border border-border bg-card px-3 py-2.5">
                              <div className="text-[11px] text-muted-foreground">Checked-In / Reg</div>
                              <div className="num mt-0.5 font-display text-base font-semibold text-press">
                                {ev.checkedIn} / {ev.registered} ({ev.checkinRate}%)
                              </div>
                            </div>
                            <div className="rounded-lg border border-border bg-card px-3 py-2.5">
                              <div className="text-[11px] text-muted-foreground">Queue &amp; Cancels</div>
                              <div className="num mt-0.5 text-sm font-semibold text-foreground">
                                <span className="text-apricot">{ev.waitlisted} waitlisted</span> ·{' '}
                                <span className="text-rose">{ev.cancelled} cancelled</span>
                              </div>
                            </div>
                            <div className="rounded-lg border border-border bg-card px-3 py-2.5">
                              <div className="text-[11px] text-muted-foreground">3D Seat Adoption</div>
                              <div className="num mt-0.5 font-display text-base font-semibold text-cobalt">
                                {ev.totalSeats > 0 ? `${ev.seatedCount}/${ev.totalSeats} (${ev.seatedRate}%)` : 'No 3D plan'}
                              </div>
                            </div>
                            <div className="rounded-lg border border-border bg-card px-3 py-2.5">
                              <div className="text-[11px] text-muted-foreground">Cost / Guest</div>
                              <div className="num mt-0.5 font-display text-base font-semibold text-foreground">
                                {ev.registered > 0 ? money(ev.costPerGuest) : '—'}
                              </div>
                            </div>
                            <div className="flex flex-col justify-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2.5">
                              <Link
                                to={`/app/events/${ev.id}`}
                                className="inline-flex items-center justify-between text-xs font-medium text-cobalt hover:underline"
                              >
                                Open Event Control <ArrowRight className="size-3.5" />
                              </Link>
                              {ev.totalSeats > 0 && (
                                <Link
                                  to={`/app/events/${ev.id}?tab=seats`}
                                  className="inline-flex items-center justify-between text-xs font-medium text-press hover:underline"
                                >
                                  Open 3D Seat Map <Box className="size-3.5" />
                                </Link>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* VISUALIZATION 3 — INTERACTIVE BUDGET VS. TURNOUT EFFICIENCY MATRIX */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="stage-card overflow-hidden rounded-2xl lg:col-span-8">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-paper-sunk/40 px-5 py-3.5">
                <div>
                  <h2 className="font-display text-base font-semibold text-foreground">
                    Spend vs. Attendance Efficiency
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Planned vs. committed spend alongside real cost per registered guest.
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-4 rounded-xs border border-ink/35"
                      style={{
                        backgroundImage:
                          'repeating-linear-gradient(45deg, #fbfaf6, #fbfaf6 2px, rgba(23,22,27,0.14) 2px, rgba(23,22,27,0.14) 4px)',
                      }}
                    />
                    Planned
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-4 rounded-xs bg-cobalt" /> Actual
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-4 rounded-xs bg-rose" /> Over Plan
                  </span>
                </div>
              </header>

              <ul className="divide-y divide-border">
                {enrichedEvents.map((ev) => {
                  const plannedW = Math.min(100, Math.round((ev.budgetPlanned / maxSpend) * 100));
                  const actualW = Math.min(100, Math.round((ev.budgetSpent / maxSpend) * 100));
                  const variance = ev.budgetPlanned - ev.budgetSpent;
                  return (
                    <li
                      key={ev.id}
                      title={`${ev.title}: ${money(ev.budgetSpent)} actual vs ${money(ev.budgetPlanned)} planned (${ev.budgetUtil}%) · ${money(ev.costPerGuest)}/guest`}
                      className="grid grid-cols-1 gap-2.5 px-5 py-3.5 sm:grid-cols-[12rem_minmax(0,1fr)_7.5rem] sm:items-center sm:gap-4"
                    >
                      <div className="min-w-0">
                        <Link
                          to={`/app/events/${ev.id}`}
                          className="block truncate text-sm font-medium text-foreground hover:text-cobalt"
                        >
                          {ev.title}
                        </Link>
                        <span className="num text-[11px] text-muted-foreground">
                          {ev.registered > 0 ? `${money(ev.costPerGuest)} / guest` : 'No guests yet'}
                        </span>
                      </div>

                      <div className="grid gap-1.5">
                        {/* Planned hatched track */}
                        <div className="flex items-center gap-2">
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-paper-sunk/60">
                            <div
                              className="h-full rounded-full border border-ink/30"
                              style={{
                                width: `${Math.max(ev.budgetPlanned > 0 ? 4 : 0, plannedW)}%`,
                                backgroundImage:
                                  'repeating-linear-gradient(45deg, #fbfaf6, #fbfaf6 3px, rgba(23,22,27,0.12) 3px, rgba(23,22,27,0.12) 6px)',
                              }}
                            />
                          </div>
                          <span className="num w-16 text-right text-[11px] text-muted-foreground">
                            {money(ev.budgetPlanned)}
                          </span>
                        </div>

                        {/* Actual spend bar */}
                        <div className="flex items-center gap-2">
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-paper-sunk/60">
                            <div
                              className={cn(
                                'h-full rounded-full transition-[width] duration-300',
                                ev.overBudget ? 'bg-rose' : 'bg-cobalt',
                              )}
                              style={{ width: `${Math.max(ev.budgetSpent > 0 ? 4 : 0, actualW)}%` }}
                            />
                          </div>
                          <span
                            className={cn(
                              'num w-16 text-right text-[11px] font-medium',
                              ev.overBudget ? 'text-rose' : 'text-foreground',
                            )}
                          >
                            {money(ev.budgetSpent)}
                          </span>
                        </div>
                      </div>

                      <div className="text-left sm:text-right">
                        <div
                          className={cn(
                            'num text-xs font-semibold',
                            ev.overBudget ? 'text-rose' : 'text-press',
                          )}
                        >
                          {ev.budgetUtil}% of plan
                        </div>
                        <div className="num text-[11px] text-muted-foreground">
                          {variance < 0 ? `−${money(Math.abs(variance))}` : `+${money(variance)}`}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Right 4 cols — Category & Ticket Tier Summary */}
            <aside className="stage-card flex flex-col justify-between overflow-hidden rounded-2xl lg:col-span-4">
              <div>
                <header className="border-b border-border bg-paper-sunk/40 px-5 py-3.5">
                  <h2 className="font-display text-base font-semibold text-foreground">Category &amp; Ticket Mix</h2>
                  <p className="text-xs text-muted-foreground">Live workspace rollup across active tickets.</p>
                </header>

                <div className="grid gap-5 p-5">
                  <div>
                    <span className="num text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                      By Category
                    </span>
                    <ul className="mt-2.5 grid gap-2">
                      {categories.map((cat) => {
                        const maxCat = Math.max(1, ...categories.map((c) => c.registrations));
                        const pct = Math.max(4, Math.round((cat.registrations / maxCat) * 100));
                        return (
                          <li key={cat.category} className="grid grid-cols-[6rem_1fr_auto] items-center gap-2.5 text-xs">
                            <span className="truncate font-medium capitalize text-foreground">{cat.category}</span>
                            <span className="h-2 overflow-hidden rounded-full bg-paper-sunk">
                              <span className="block h-full rounded-full bg-cobalt" style={{ width: `${pct}%` }} />
                            </span>
                            <span className="num text-muted-foreground">{cat.registrations}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div className="border-t border-border pt-4">
                    <span className="num text-[10px] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
                      Ticket Tiers
                    </span>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {ticketTypes.map((tier) => (
                        <span
                          key={tier.ticket_type}
                          className="num inline-flex items-center gap-1.5 rounded-full border border-border bg-paper-sunk/50 px-2.5 py-1 text-xs"
                        >
                          <span className="capitalize text-foreground">{tier.ticket_type}</span>
                          <span className="font-semibold text-cobalt">{tier.count}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <footer className="border-t border-border bg-paper-sunk/30 px-5 py-3 text-xs text-muted-foreground">
                <div className="flex items-center justify-between">
                  <span>Paid Out Total</span>
                  <span className="num font-semibold text-foreground">{money(totals?.budget_paid ?? 0)}</span>
                </div>
              </footer>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
