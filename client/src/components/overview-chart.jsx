import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BarChart3, CalendarDays, MapPin, Wallet } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { compact, dateShort, money, statusLabel, statusTone } from '@/lib/format';
import { cn } from '@/lib/utils';

const ATTENDANCE_SERIES = [
  { key: 'capacity', label: 'Capacity', color: 'var(--rule-strong)', swatch: 'bg-rule-strong/60 border border-rule-strong' },
  { key: 'registered', label: 'Registered', color: 'var(--cobalt)', swatch: 'bg-cobalt' },
  { key: 'checked_in', label: 'Checked-In', color: 'var(--press)', swatch: 'bg-press' },
  { key: 'waitlisted', label: 'Waitlist', color: 'var(--apricot)', swatch: 'bg-apricot' },
];

const BUDGET_SERIES = [
  { key: 'planned', label: 'Planned', color: 'var(--cobalt)', swatch: 'bg-cobalt/75' },
  { key: 'actual', label: 'Actual spend', color: 'var(--press)', swatch: 'bg-press' },
];

const SCOPES = [
  ['all', 'All'],
  ['upcoming', 'Upcoming'],
  ['past', 'Past'],
];

// Computes clean, human-readable axis ceiling and ticks with zero awkward decimals.
function niceScale(maxValue, tickCount = 4) {
  const safeMax = Math.max(maxValue, 1);
  const roughStep = safeMax / tickCount;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const residual = roughStep / magnitude;
  const niceResidual = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 2.5 ? 2.5 : residual <= 5 ? 5 : 10;
  const step = Math.max(1, Math.ceil(niceResidual * magnitude));
  const ceiling = step * tickCount;
  const ticks = [];
  for (let i = 0; i <= tickCount; i += 1) {
    ticks.push(i * step);
  }
  return { ceiling, ticks };
}

// Draws a rectangle with rounded top corners (rx) and a flat bottom flush with the baseline.
function topRoundedRect(x, y, width, height, radius = 6) {
  if (height <= 0 || width <= 0) return '';
  const r = Math.min(radius, width / 2, height);
  const right = x + width;
  const bottom = y + height;
  return `M${x},${bottom} L${x},${y + r} Q${x},${y} ${x + r},${y} L${right - r},${y} Q${right},${y} ${right},${y + r} L${right},${bottom} Z`;
}

function truncateLabel(title, maxChars = 15) {
  const clean = String(title ?? '').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

function formatAxisTick(value, mode) {
  if (mode === 'budget') {
    if (value === 0) return '$0';
    return `$${compact(value / 100)}`;
  }
  return compact(value);
}

function isPastEvent(event) {
  return event.status === 'completed' || new Date(event.ends_at).getTime() < Date.now();
}

export function OverviewChart({ events = [] }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState('attendance'); // 'attendance' | 'budget'
  const [scope, setScope] = useState('all'); // 'all' | 'upcoming' | 'past'
  const [hoveredId, setHoveredId] = useState(null);
  const [hiddenAttendance, setHiddenAttendance] = useState(() => new Set());
  const [hiddenBudget, setHiddenBudget] = useState(() => new Set());

  const scopeCounts = useMemo(() => {
    let upcoming = 0;
    let past = 0;
    for (const event of events) {
      if (isPastEvent(event)) past += 1;
      else upcoming += 1;
    }
    return { all: events.length, upcoming, past };
  }, [events]);

  const visibleEvents = useMemo(() => {
    const filtered = events.filter((event) => {
      if (scope === 'upcoming') return !isPastEvent(event);
      if (scope === 'past') return isPastEvent(event);
      return true;
    });
    if (mode === 'budget') {
      const withBudget = filtered.filter((event) => event.budget_planned > 0 || event.budget_actual > 0);
      return withBudget.length > 0 ? withBudget : filtered;
    }
    return filtered;
  }, [events, scope, mode]);

  const hiddenSet = mode === 'attendance' ? hiddenAttendance : hiddenBudget;
  const seriesConfig = mode === 'attendance' ? ATTENDANCE_SERIES : BUDGET_SERIES;

  function toggleSeries(key) {
    const updater = mode === 'attendance' ? setHiddenAttendance : setHiddenBudget;
    const foregroundKeys =
      mode === 'attendance' ? ['registered', 'checked_in', 'waitlisted'] : ['planned', 'actual'];

    updater((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
        return next;
      }
      // Keep at least one primary foreground series visible so the chart stays readable.
      const remainingForeground = foregroundKeys.filter((k) => k !== key && !next.has(k));
      if (foregroundKeys.includes(key) && remainingForeground.length === 0) {
        return prev;
      }
      next.add(key);
      return next;
    });
  }

  const showCapacity = mode === 'attendance' && !hiddenAttendance.has('capacity');
  const activeBars = useMemo(() => {
    if (mode === 'attendance') {
      return [
        { key: 'registered', label: 'Registered', color: 'var(--cobalt)' },
        { key: 'checked_in', label: 'Checked-In', color: 'var(--press)' },
        { key: 'waitlisted', label: 'Waitlist', color: 'var(--apricot)' },
      ].filter((series) => !hiddenAttendance.has(series.key));
    }
    return [
      { key: 'planned', label: 'Planned', color: 'var(--cobalt)' },
      { key: 'actual', label: 'Actual spend', color: 'var(--press)' },
    ].filter((series) => !hiddenBudget.has(series.key));
  }, [mode, hiddenAttendance, hiddenBudget]);

  const maxValue = useMemo(() => {
    let peak = 0;
    for (const event of visibleEvents) {
      if (mode === 'attendance') {
        if (showCapacity) peak = Math.max(peak, event.capacity ?? 0);
        if (!hiddenAttendance.has('registered')) peak = Math.max(peak, event.registered ?? 0);
        if (!hiddenAttendance.has('checked_in')) peak = Math.max(peak, event.checked_in ?? 0);
        if (!hiddenAttendance.has('waitlisted')) peak = Math.max(peak, event.waitlisted ?? 0);
      } else {
        if (!hiddenBudget.has('planned')) peak = Math.max(peak, event.budget_planned ?? 0);
        if (!hiddenBudget.has('actual')) peak = Math.max(peak, event.budget_actual ?? 0);
      }
    }
    if (mode === 'budget') return Math.max(peak, 10000);
    return Math.max(peak, 10);
  }, [visibleEvents, mode, showCapacity, hiddenAttendance, hiddenBudget]);

  const { ceiling, ticks } = useMemo(
    () => (mode === 'budget' ? niceScale(maxValue / 100, 4) : niceScale(maxValue, 4)),
    [maxValue, mode],
  );
  const scaleCeiling = mode === 'budget' ? ceiling * 100 : ceiling;
  const axisTicks = mode === 'budget' ? ticks.map((t) => t * 100) : ticks;

  const hoveredIndex = visibleEvents.findIndex((event) => event.id === hoveredId);
  const hoveredEvent = hoveredIndex >= 0 ? visibleEvents[hoveredIndex] : null;

  // Responsive SVG geometry with generous spacing and horizontal scroll for dense workspaces.
  const height = 276;
  const pad = { top: 20, right: 16, bottom: 44, left: 50 };
  const innerH = height - pad.top - pad.bottom;
  const slotWidth = Math.max(96, Math.min(138, visibleEvents.length > 0 ? 640 / visibleEvents.length : 120));
  const width = Math.max(580, pad.left + pad.right + visibleEvents.length * slotWidth);
  const innerW = width - pad.left - pad.right;
  const colStep = visibleEvents.length > 0 ? innerW / visibleEvents.length : innerW;

  const valueToY = (value) => pad.top + innerH - (Math.min(Math.max(value, 0), scaleCeiling) / scaleCeiling) * innerH;
  const valueToH = (value) => (Math.min(Math.max(value, 0), scaleCeiling) / scaleCeiling) * innerH;

  // Position floating tooltip on the opposite horizontal half from the hovered bar
  // so it never covers the spotlighted column and never clips left/right edges.
  const tooltipRatio =
    hoveredIndex >= 0 && visibleEvents.length > 0 ? (hoveredIndex + 0.5) / visibleEvents.length : 0.5;
  const tooltipAlignClass = tooltipRatio < 0.5 ? 'right-3' : 'left-3';

  function openEvent(event) {
    navigate(`/app/events/${event.id}${mode === 'budget' ? '?tab=budget' : ''}`);
  }

  return (
    <section className="flex flex-col overflow-hidden rounded-lg border bg-card transition-colors duration-200 hover:border-primary/25">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">
            {mode === 'attendance' ? 'Event attendance & capacity' : 'Event budget vs. actual spend'}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {mode === 'attendance'
              ? 'Compare room capacity, registrations, check-ins, and waitlists across events.'
              : 'Compare planned estimates against committed spend per event.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Chart metric mode"
            className="inline-flex rounded-md border bg-muted/70 p-0.5 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'attendance'}
              onClick={() => {
                setMode('attendance');
                setHoveredId(null);
              }}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 font-medium transition-all duration-180',
                mode === 'attendance'
                  ? 'bg-card text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <BarChart3 className="size-3.5" />
              Attendance
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'budget'}
              onClick={() => {
                setMode('budget');
                setHoveredId(null);
              }}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 font-medium transition-all duration-180',
                mode === 'budget'
                  ? 'bg-card text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Wallet className="size-3.5" />
              Budget
            </button>
          </div>

          <div className="inline-flex items-center gap-1" role="group" aria-label="Event timeframe">
            {SCOPES.map(([value, label]) => {
              const count = scopeCounts[value];
              const isActive = scope === value;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setScope(value);
                    setHoveredId(null);
                  }}
                  aria-pressed={isActive}
                  className={cn(
                    'hover-pill cursor-pointer rounded-full border px-2.5 py-1 text-[11px]',
                    isActive
                      ? 'border-cobalt/35 bg-cobalt/10 font-medium text-cobalt'
                      : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  {label}
                  <span className="num ml-1 opacity-70">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-paper-sunk/25 px-4 py-2 sm:px-5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Toggle chart series">
          {seriesConfig.map((series) => {
            const hidden = hiddenSet.has(series.key);
            return (
              <button
                key={series.key}
                type="button"
                onClick={() => toggleSeries(series.key)}
                aria-pressed={!hidden}
                className={cn(
                  'hover-pill inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium',
                  hidden
                    ? 'border-border/70 bg-transparent text-muted-foreground/60 line-through'
                    : 'border-border bg-card text-foreground shadow-2xs',
                )}
              >
                <span className={cn('size-2 rounded-full', series.swatch, hidden && 'opacity-30')} aria-hidden />
                {series.label}
              </button>
            );
          })}
          {mode === 'budget' && !hiddenBudget.has('actual') && (
            <span className="inline-flex items-center gap-1.5 px-1.5 text-[11px] text-muted-foreground">
              <span className="size-2 rounded-full bg-rose" aria-hidden />
              Over plan
            </span>
          )}
        </div>
        <span className="text-[11px] text-muted-foreground">Hover to inspect · Click a bar to open</span>
      </div>

      {visibleEvents.length === 0 ? (
        <div className="grid place-items-center px-6 py-16 text-center">
          <p className="text-sm font-medium">No events in this view</p>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            {scope === 'all'
              ? 'Create an event and its capacity, registrations, check-ins, and budget will plot here live.'
              : `No ${scope} events match right now. Switch back to All to compare your full calendar.`}
          </p>
          {scope !== 'all' && (
            <button
              type="button"
              onClick={() => setScope('all')}
              className="hover-pill mt-3 cursor-pointer rounded-full border border-cobalt/35 bg-cobalt/10 px-3 py-1 text-xs font-medium text-cobalt"
            >
              Show all events
            </button>
          )}
        </div>
      ) : (
        <div className="relative flex-1 px-2 pt-3 pb-3 sm:px-4" onMouseLeave={() => setHoveredId(null)}>
          {/* Floating spotlight tooltip — auto-positioned so it never clips left/right */}
          {hoveredEvent && (
            <div
              role="status"
              className={cn(
                'pointer-events-none absolute top-3 z-20 w-[17.5rem] rounded-lg border border-primary/30 bg-popover/96 p-3.5 shadow-[0_16px_38px_-18px_rgba(23,22,27,0.38)] backdrop-blur-sm transition-all duration-180',
                tooltipAlignClass,
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-display text-sm leading-snug font-semibold text-foreground">
                  {hoveredEvent.title}
                </p>
                <Badge variant={statusTone[hoveredEvent.status] ?? 'muted'} className="shrink-0 text-[10px]">
                  {statusLabel[hoveredEvent.status] ?? hoveredEvent.status}
                </Badge>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <CalendarDays className="size-3" />
                  {dateShort(hoveredEvent.starts_at)}
                </span>
                <span className="inline-flex items-center gap-1 truncate">
                  <MapPin className="size-3 shrink-0" />
                  {hoveredEvent.venue_name ?? 'Venue TBD'}
                </span>
              </div>

              <div className="hairline my-2.5" />

              {mode === 'attendance' ? (
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Capacity</dt>
                    <dd className="num font-medium">{hoveredEvent.capacity.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Registered</dt>
                    <dd className="num font-medium text-cobalt">
                      {hoveredEvent.registered.toLocaleString()}
                      <span className="ml-1 text-[10px] text-muted-foreground">
                        ({hoveredEvent.capacity > 0 ? Math.round((hoveredEvent.registered / hoveredEvent.capacity) * 100) : 0}% full)
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Checked-In</dt>
                    <dd className="num font-medium text-press">
                      {hoveredEvent.checked_in.toLocaleString()}
                      <span className="ml-1 text-[10px] text-muted-foreground">
                        ({hoveredEvent.registered > 0 ? Math.round((hoveredEvent.checked_in / hoveredEvent.registered) * 100) : 0}% show-up)
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Waitlisted</dt>
                    <dd className={cn('num font-medium', hoveredEvent.waitlisted > 0 ? 'text-apricot' : 'text-muted-foreground')}>
                      {hoveredEvent.waitlisted > 0 ? `${hoveredEvent.waitlisted} waiting` : 'None'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Planned</dt>
                    <dd className="num font-medium text-cobalt">{money(hoveredEvent.budget_planned)}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Actual spend</dt>
                    <dd
                      className={cn(
                        'num font-medium',
                        hoveredEvent.budget_actual > hoveredEvent.budget_planned ? 'text-rose' : 'text-press',
                      )}
                    >
                      {money(hoveredEvent.budget_actual)}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[11px] text-muted-foreground">Variance</dt>
                    {(() => {
                      const diff = hoveredEvent.budget_planned - hoveredEvent.budget_actual;
                      const pct =
                        hoveredEvent.budget_planned > 0
                          ? Math.round((hoveredEvent.budget_actual / hoveredEvent.budget_planned) * 100)
                          : hoveredEvent.budget_actual > 0
                            ? 100
                            : 0;
                      return (
                        <dd className={cn('num font-medium', diff < 0 ? 'text-rose' : 'text-press')}>
                          {diff < 0
                            ? `${money(Math.abs(diff))} over plan (${pct}%)`
                            : `${money(diff)} remaining (${pct}% used)`}
                        </dd>
                      );
                    })()}
                  </div>
                </dl>
              )}

              <p className="mt-2.5 flex items-center gap-1 text-[11px] font-medium text-cobalt">
                Click bar to open event
                <ArrowRight className="size-3" />
              </p>
            </div>
          )}

          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              style={{ minWidth: visibleEvents.length > 6 ? `${width}px` : undefined }}
              className="w-full select-none"
              role="img"
              aria-label={
                mode === 'attendance'
                  ? 'Grouped bar chart comparing capacity, registrations, check-ins, and waitlists per event'
                  : 'Grouped bar chart comparing planned budget and actual spend per event'
              }
            >
              {/* Horizontal dashed gridlines & Y-axis labels */}
              {axisTicks.map((tick) => {
                const y = valueToY(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={pad.left}
                      x2={width - pad.right}
                      y1={y}
                      y2={y}
                      stroke="var(--rule)"
                      strokeDasharray={tick === 0 ? '0' : '3 4'}
                    />
                    <text
                      x={pad.left - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fontSize="10.5"
                      fill="var(--ink-faint)"
                      fontFamily="var(--font-mono)"
                    >
                      {formatAxisTick(tick, mode)}
                    </text>
                  </g>
                );
              })}

              {/* Event columns */}
              {visibleEvents.map((event, index) => {
                const colX = pad.left + index * colStep;
                const colCenter = colX + colStep / 2;
                const isHovered = hoveredId === event.id;
                const isDimmed = hoveredId !== null && !isHovered;

                const groupWidth = Math.min(colStep * 0.72, 76);
                const groupX = colCenter - groupWidth / 2;
                const barGap = 4;
                const barCount = Math.max(1, activeBars.length);
                const barWidth = Math.max(
                  10,
                  Math.min(24, (groupWidth - barGap * (barCount - 1)) / barCount),
                );
                const totalBarsWidth = barWidth * barCount + barGap * (barCount - 1);
                const barsStartX = colCenter - totalBarsWidth / 2;

                const capacityH = showCapacity ? valueToH(event.capacity ?? 0) : 0;
                const capacityY = pad.top + innerH - capacityH;

                return (
                  <g
                    key={event.id}
                    tabIndex={0}
                    role="button"
                    aria-label={`${event.title}: ${
                      mode === 'attendance'
                        ? `${event.registered} registered of ${event.capacity} capacity, ${event.checked_in} checked in`
                        : `${money(event.budget_actual)} spent of ${money(event.budget_planned)} planned`
                    }. Press Enter to open event.`}
                    className="cursor-pointer outline-none"
                    style={{
                      opacity: isDimmed ? 0.42 : 1,
                      transition: 'opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    onMouseEnter={() => setHoveredId(event.id)}
                    onFocus={() => setHoveredId(event.id)}
                    onBlur={() => setHoveredId((current) => (current === event.id ? null : current))}
                    onClick={() => openEvent(event)}
                    onKeyDown={(keyEvent) => {
                      if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
                        keyEvent.preventDefault();
                        openEvent(event);
                      }
                    }}
                  >
                    {/* Invisible full-height hit zone + spotlight hover column band */}
                    <rect
                      x={colX + 4}
                      y={pad.top - 4}
                      width={Math.max(0, colStep - 8)}
                      height={innerH + 8}
                      rx="8"
                      fill="var(--cobalt)"
                      fillOpacity={isHovered ? '0.06' : '0'}
                      style={{ transition: 'fill-opacity 200ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                    />

                    {/* Capacity backdrop rail in Attendance mode */}
                    {showCapacity && capacityH > 0 && (
                      <g>
                        <path
                          d={topRoundedRect(groupX, capacityY, groupWidth, capacityH, 7)}
                          fill="var(--paper-sunk)"
                          stroke="var(--rule-strong)"
                          strokeOpacity={isHovered ? '0.85' : '0.45'}
                          strokeWidth="1"
                          strokeDasharray="3 3"
                          style={{ transition: 'all 300ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                        />
                      </g>
                    )}

                    {/* Foreground grouped bars */}
                    {activeBars.map((series, seriesIndex) => {
                      const rawValue =
                        mode === 'attendance'
                          ? event[series.key] ?? 0
                          : series.key === 'planned'
                            ? event.budget_planned ?? 0
                            : event.budget_actual ?? 0;
                      const barH = rawValue > 0 ? Math.max(4, valueToH(rawValue)) : 0;
                      const barY = pad.top + innerH - barH;
                      const barX = barsStartX + seriesIndex * (barWidth + barGap);
                      const fill =
                        mode === 'budget' && series.key === 'actual' && event.budget_actual > event.budget_planned
                          ? 'var(--rose)'
                          : series.color;
                      const fillOpacity =
                        mode === 'budget' && series.key === 'planned' ? (isHovered ? 0.55 : 0.38) : 1;

                      return (
                        <path
                          key={series.key}
                          d={topRoundedRect(barX, barY, barWidth, barH, 6)}
                          fill={fill}
                          fillOpacity={fillOpacity}
                          style={{ transition: 'all 300ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                        />
                      );
                    })}

                    {/* Live indicator dot next to X-axis label if event is live */}
                    {event.status === 'live' && (
                      <circle cx={colCenter} cy={pad.top + innerH + 11} r="2.6" fill="var(--rose)" />
                    )}

                    {/* Smartly truncated X-axis event label */}
                    <text
                      x={colCenter}
                      y={pad.top + innerH + 26}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight={isHovered ? '600' : '400'}
                      fill={isHovered ? 'var(--cobalt)' : 'var(--ink-soft)'}
                      fontFamily="var(--font-sans)"
                      style={{ transition: 'fill 180ms ease-out' }}
                    >
                      {truncateLabel(event.title, visibleEvents.length > 6 ? 12 : 16)}
                    </text>
                    <text
                      x={colCenter}
                      y={pad.top + innerH + 39}
                      textAnchor="middle"
                      fontSize="9.5"
                      fill="var(--ink-faint)"
                      fontFamily="var(--font-mono)"
                    >
                      {dateShort(event.starts_at)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}
    </section>
  );
}

export default OverviewChart;
