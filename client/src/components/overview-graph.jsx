import { useMemo, useState } from 'react';
import { BarChart3, TrendingUp, Wallet } from 'lucide-react';

import { compact, dateShort, money } from '@/lib/format';
import { cn } from '@/lib/utils';

const MODES = [
  { id: 'attendance', label: 'Attendance', icon: BarChart3 },
  { id: 'trend', label: 'Trend', icon: TrendingUp },
  { id: 'budget', label: 'Budget', icon: Wallet },
];

const SCOPES = [
  { id: 'all', label: 'All' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'past', label: 'Past' },
];

const SERIES_BY_MODE = {
  attendance: [
    { key: 'registered', label: 'Registered', color: 'var(--cobalt)' },
    { key: 'checked_in', label: 'Checked-In', color: 'var(--press)' },
    { key: 'waitlisted', label: 'Waitlisted', color: 'var(--apricot)' },
  ],
  trend: [
    { key: 'fillPct', label: 'Fill %', color: 'var(--cobalt)' },
    { key: 'checkinPct', label: 'Check-In %', color: 'var(--press)' },
  ],
  budget: [
    { key: 'planned', label: 'Planned', color: 'rgba(23, 22, 27, 0.25)' },
    { key: 'actual', label: 'Actual', color: 'var(--cobalt)' },
  ],
};

function shortLabel(title, max = 14) {
  const clean = String(title ?? '').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function formatAxisCurrency(cents) {
  const dollars = Math.round(Number(cents ?? 0) / 100);
  if (dollars === 0) return '$0';
  if (dollars >= 1000) return `$${(dollars / 1000).toFixed(dollars % 1000 === 0 ? 0 : 1)}k`;
  return `$${dollars}`;
}

function niceMax(value, floor = 10) {
  const raw = Math.max(floor, value);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = norm <= 1.2 ? 1.2 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return Math.ceil((raw / (step * mag)) * 4) * ((step * mag) / 4);
}

function smoothCurve(points) {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  let d = `M ${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

export function OverviewGraph({
  events = [],
  scope = 'all',
  onScopeChange,
  selectedId = null,
  hoveredId = null,
  onHoverChange,
  onSelect,
  connected = false,
}) {
  const [mode, setMode] = useState('attendance');
  const [focusedMetric, setFocusedMetric] = useState(null);
  const [hiddenSeries, setHiddenSeries] = useState({});

  const ordered = useMemo(() => {
    return [...events]
      .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())
      .map((event) => {
        const fillPct = event.capacity > 0 ? Math.min(100, Math.round((event.registered / event.capacity) * 100)) : 0;
        const checkinPct = event.registered > 0 ? Math.min(100, Math.round((event.checked_in / event.registered) * 100)) : 0;
        const overBudget = event.budget_actual > event.budget_planned && event.budget_planned > 0;
        const budgetPct = event.budget_planned > 0 ? Math.round((event.budget_actual / event.budget_planned) * 100) : 0;
        return { ...event, fillPct, checkinPct, overBudget, budgetPct };
      });
  }, [events]);

  const summary = useMemo(() => {
    const capacity = ordered.reduce((sum, e) => sum + (e.capacity || 0), 0);
    const registered = ordered.reduce((sum, e) => sum + (e.registered || 0), 0);
    const checkedIn = ordered.reduce((sum, e) => sum + (e.checked_in || 0), 0);
    const waitlisted = ordered.reduce((sum, e) => sum + (e.waitlisted || 0), 0);
    const waitlistEvents = ordered.filter((e) => (e.waitlisted || 0) > 0).length;
    const planned = ordered.reduce((sum, e) => sum + (e.budget_planned || 0), 0);
    const actual = ordered.reduce((sum, e) => sum + (e.budget_actual || 0), 0);
    return {
      capacity,
      registered,
      checkedIn,
      waitlisted,
      waitlistEvents,
      planned,
      actual,
      fillPct: capacity > 0 ? Math.round((registered / capacity) * 100) : 0,
      checkinPct: registered > 0 ? Math.round((checkedIn / registered) * 100) : 0,
      budgetPct: planned > 0 ? Math.round((actual / planned) * 100) : 0,
      overBudget: actual > planned && planned > 0,
    };
  }, [ordered]);

  const series = SERIES_BY_MODE[mode];
  const isSeriesVisible = (key) => !hiddenSeries[`${mode}:${key}`];

  function toggleSeries(key) {
    const composite = `${mode}:${key}`;
    setHiddenSeries((current) => {
      const next = { ...current, [composite]: !current[composite] };
      const remaining = series.filter((s) => !next[`${mode}:${s.key}`]);
      return remaining.length === 0 ? current : next;
    });
  }

  function clickMetricTab(metricId) {
    const next = focusedMetric === metricId ? null : metricId;
    setFocusedMetric(next);
    if (!next) return;
    if (metricId === 'budget') {
      setMode('budget');
    } else if (metricId === 'waitlisted') {
      setMode('attendance');
    } else if (mode === 'budget') {
      setMode('attendance');
    }
  }

  function seriesOpacity(key) {
    if (!isSeriesVisible(key)) return 0.08;
    if (!focusedMetric) return 1;
    if (mode === 'attendance') {
      if (focusedMetric === 'registered') return key === 'registered' ? 1 : 0.25;
      if (focusedMetric === 'checked_in') return key === 'checked_in' ? 1 : 0.25;
      if (focusedMetric === 'waitlisted') return key === 'waitlisted' ? 1 : 0.25;
    }
    if (mode === 'trend') {
      if (focusedMetric === 'registered') return key === 'fillPct' ? 1 : 0.25;
      if (focusedMetric === 'checked_in') return key === 'checkinPct' ? 1 : 0.25;
    }
    if (mode === 'budget' && focusedMetric === 'budget') {
      return key === 'actual' ? 1 : 0.45;
    }
    return 1;
  }

  const W = 760;
  const H = 280;
  const pad = { top: 26, right: 20, bottom: 44, left: 54 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;

  const yMax = useMemo(() => {
    if (ordered.length === 0) return 100;
    if (mode === 'trend') return 100;
    if (mode === 'budget') {
      const maxVal = Math.max(...ordered.map((e) => Math.max(e.budget_planned, e.budget_actual)), 10000);
      return niceMax(maxVal, 10000);
    }
    const maxVal = Math.max(...ordered.map((e) => Math.max(e.capacity, e.registered, e.checked_in)), 10);
    return niceMax(maxVal, 10);
  }, [ordered, mode]);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => ({
    value: Math.round(yMax * frac),
    y: pad.top + innerH * (1 - frac),
  }));

  const count = ordered.length;
  const slotW = count > 0 ? innerW / count : innerW;
  const xCenter = (index) => (count === 1 ? pad.left + innerW / 2 : pad.left + slotW * index + slotW / 2);
  const yPos = (value) => pad.top + innerH - (Math.min(yMax, Math.max(0, value)) / Math.max(yMax, 1)) * innerH;

  const hoveredIndex = hoveredId ? ordered.findIndex((e) => e.id === hoveredId) : -1;
  const hoveredEvent = hoveredIndex >= 0 ? ordered[hoveredIndex] : null;

  const fillPoints = ordered.map((e, i) => ({ x: xCenter(i), y: yPos(e.fillPct), event: e }));
  const checkinPoints = ordered.map((e, i) => ({ x: xCenter(i), y: yPos(e.checkinPct), event: e }));
  const fillPath = smoothCurve(fillPoints);
  const checkinPath = smoothCurve(checkinPoints);
  const fillArea =
    fillPoints.length > 0
      ? `${fillPath} L ${fillPoints[fillPoints.length - 1].x.toFixed(1)},${(pad.top + innerH).toFixed(1)} L ${fillPoints[0].x.toFixed(1)},${(pad.top + innerH).toFixed(1)} Z`
      : '';

  const metricTabs = [
    {
      id: 'registered',
      label: 'Total Registered',
      value: compact(summary.registered),
      meta: `${summary.fillPct}% of ${compact(summary.capacity)} cap`,
      dot: 'bg-cobalt',
    },
    {
      id: 'checked_in',
      label: 'Checked-In',
      value: compact(summary.checkedIn),
      meta: `${summary.checkinPct}% conversion`,
      dot: 'bg-press',
    },
    {
      id: 'waitlisted',
      label: 'Waitlist Demand',
      value: compact(summary.waitlisted),
      meta:
        summary.waitlistEvents > 0
          ? `across ${summary.waitlistEvents} event${summary.waitlistEvents === 1 ? '' : 's'}`
          : 'no active queue',
      dot: 'bg-apricot',
    },
    {
      id: 'budget',
      label: 'Budget Utilized',
      value: money(summary.actual),
      meta: `${summary.budgetPct}% of ${money(summary.planned)}`,
      dot: summary.overBudget ? 'bg-rose' : 'bg-cobalt',
      alert: summary.overBudget,
    },
  ];

  const tooltipLeftPct = hoveredIndex >= 0 && count > 0 ? (xCenter(hoveredIndex) / W) * 100 : 50;
  const tooltipAlignClass =
    tooltipLeftPct < 24 ? 'translate-x-0' : tooltipLeftPct > 76 ? '-translate-x-full' : '-translate-x-1/2';

  return (
    <section className="stage-card flex flex-col overflow-hidden rounded-2xl">
      {/* Integrated 4-Metric Control Strip */}
      <div className="grid grid-cols-2 gap-px border-b border-border bg-border sm:grid-cols-4">
        {metricTabs.map((metric) => {
          const active = focusedMetric === metric.id;
          return (
            <button
              key={metric.id}
              type="button"
              onClick={() => clickMetricTab(metric.id)}
              aria-pressed={active}
              className={cn(
                'group relative bg-card px-4 py-3.5 text-left transition-colors duration-200 hover:bg-paper-sunk/40 focus-visible:z-10',
                active && 'bg-cobalt/[0.06]',
              )}
            >
              <span
                className={cn(
                  'absolute inset-x-0 top-0 h-[2px] transition-opacity duration-200',
                  metric.alert ? 'bg-rose' : 'bg-cobalt',
                  active ? 'opacity-100' : 'opacity-0 group-hover:opacity-45',
                )}
                aria-hidden
              />
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className={cn('size-1.5 rounded-full', metric.dot)} aria-hidden />
                <span className="truncate">{metric.label}</span>
              </div>
              <div className="num mt-1.5 font-display text-xl leading-none font-semibold text-foreground sm:text-2xl">
                {metric.value}
              </div>
              <div className={cn('num mt-1 truncate text-[11px]', metric.alert ? 'text-rose' : 'text-muted-foreground')}>
                {metric.meta}
              </div>
            </button>
          );
        })}
      </div>

      {/* Mode Switcher + Scope Filter + Interactive Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-paper-sunk/30 px-4 py-3 sm:px-5">
        <div className="inline-flex rounded-lg border border-border bg-card p-0.5" role="tablist" aria-label="Graph view mode">
          {MODES.map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setMode(item.id);
                  if (item.id === 'budget' && focusedMetric && focusedMetric !== 'budget') setFocusedMetric(null);
                  if (item.id !== 'budget' && focusedMetric === 'budget') setFocusedMetric(null);
                }}
                className={cn(
                  'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs transition-colors duration-150',
                  active
                    ? 'bg-cobalt/12 font-medium text-cobalt shadow-[inset_0_0_0_1px_rgba(43,63,224,0.24)]'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-border bg-card p-0.5">
            {SCOPES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onScopeChange?.(item.id)}
                className={cn(
                  'rounded-full px-2.5 py-0.5 text-[11px] transition-colors',
                  scope === item.id
                    ? 'bg-secondary font-medium text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <span className="hidden h-4 w-px bg-border sm:inline-block" aria-hidden />

          <div className="flex flex-wrap items-center gap-1.5">
            {series.map((item) => {
              const visible = isSeriesVisible(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => toggleSeries(item.key)}
                  aria-pressed={visible}
                  className={cn(
                    'hover-pill inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] transition-opacity',
                    visible
                      ? 'border-border bg-card text-foreground/90'
                      : 'border-border/50 bg-transparent text-muted-foreground/50 line-through',
                  )}
                >
                  <span
                    className="size-2 rounded-full"
                    style={{ background: item.color, opacity: visible ? 1 : 0.35 }}
                    aria-hidden
                  />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Clean Paper-Stock SVG Stage */}
      <div className="relative flex-1 bg-card px-3 pt-4 pb-3 sm:px-5" onMouseLeave={() => onHoverChange?.(null)}>
        {ordered.length === 0 ? (
          <div className="grid h-[280px] place-items-center text-center">
            <div>
              <p className="text-sm font-medium text-foreground">No events in this scope</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Switch to “All” or create a new event to visualize live metrics.
              </p>
            </div>
          </div>
        ) : (
          <div className="relative">
            {/* Clean Paper-Stock Hover Tooltip */}
            {hoveredEvent && (
              <div
                style={{ left: `${Math.min(92, Math.max(8, tooltipLeftPct))}%` }}
                className={cn(
                  'pointer-events-none absolute top-0.5 z-20 w-56 rounded-xl border border-rule-strong bg-card/98 p-3 text-xs text-foreground shadow-[0_14px_32px_-14px_rgba(23,22,27,0.22)] backdrop-blur-xs transition-all duration-150',
                  tooltipAlignClass,
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="truncate font-semibold text-foreground">{hoveredEvent.title}</span>
                  <span className="num shrink-0 text-[10px] text-muted-foreground">
                    {dateShort(hoveredEvent.starts_at)}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  {hoveredEvent.venue_name ?? 'Venue TBD'}
                </p>

                <div className="mt-2 grid gap-1 border-t border-border pt-2">
                  {mode === 'budget' ? (
                    <>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Planned</span>
                        <span className="num text-foreground">{money(hoveredEvent.budget_planned)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Actual</span>
                        <span className={cn('num font-medium', hoveredEvent.overBudget ? 'text-rose' : 'text-cobalt')}>
                          {money(hoveredEvent.budget_actual)}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Registered</span>
                        <span className="num font-medium text-cobalt">
                          {hoveredEvent.registered}/{hoveredEvent.capacity} ({hoveredEvent.fillPct}%)
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Checked-In</span>
                        <span className="num font-medium text-press">
                          {hoveredEvent.checked_in} ({hoveredEvent.checkinPct}%)
                        </span>
                      </div>
                      {(hoveredEvent.totalSeats ?? 0) > 0 && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">3D Seats</span>
                          <span className="num text-foreground">
                            {hoveredEvent.seatedCount ?? 0}/{hoveredEvent.totalSeats}
                          </span>
                        </div>
                      )}
                      {hoveredEvent.waitlisted > 0 && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Waitlisted</span>
                          <span className="num font-medium text-apricot">{hoveredEvent.waitlisted}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full select-none overflow-visible"
              role="img"
              aria-label={`Interactive ${mode} overview chart across ${ordered.length} events`}
            >
              <defs>
                <linearGradient id="overview-trend-wash" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--cobalt)" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="var(--cobalt)" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Subtle 1px horizontal gridlines & Y-axis ticks */}
              {yTicks.map((tick, idx) => (
                <g key={idx}>
                  <line
                    x1={pad.left}
                    x2={W - pad.right}
                    y1={tick.y}
                    y2={tick.y}
                    stroke={idx === 0 ? 'rgba(23, 22, 27, 0.24)' : 'var(--rule)'}
                    strokeWidth="1"
                    strokeDasharray={idx === 0 ? '0' : '3 5'}
                  />
                  <text
                    x={pad.left - 10}
                    y={tick.y + 3.5}
                    textAnchor="end"
                    fontSize="10"
                    fill="var(--ink-faint)"
                    fontFamily="var(--font-mono)"
                  >
                    {mode === 'trend'
                      ? `${tick.value}%`
                      : mode === 'budget'
                        ? formatAxisCurrency(tick.value)
                        : compact(tick.value)}
                  </text>
                </g>
              ))}

              {/* MODE 1: ATTENDANCE — Clean Layered Paper-Stock Columns */}
              {mode === 'attendance' &&
                ordered.map((event, index) => {
                  const cx = xCenter(index);
                  const isSpotlit = hoveredId ? hoveredId === event.id : true;
                  const isHovered = hoveredId === event.id;
                  const isSelected = selectedId === event.id;
                  const activeCol = isHovered || isSelected;

                  const capW = Math.min(48, Math.max(26, slotW * 0.44));
                  const capY = yPos(event.capacity);
                  const capH = Math.max(4, pad.top + innerH - capY);

                  const regVisible = isSeriesVisible('registered');
                  const regH = regVisible && event.registered > 0 ? Math.max(4, pad.top + innerH - yPos(event.registered)) : 0;
                  const regY = pad.top + innerH - regH;

                  const inVisible = isSeriesVisible('checked_in');
                  const inW = Math.max(12, capW - 14);
                  const inH = inVisible && event.checked_in > 0 ? Math.max(4, pad.top + innerH - yPos(event.checked_in)) : 0;
                  const inY = pad.top + innerH - inH;

                  const waitVisible = isSeriesVisible('waitlisted') && event.waitlisted > 0;
                  const labelY = Math.max(13, Math.min(capY, regY) - 8);

                  return (
                    <g
                      key={event.id}
                      onMouseEnter={() => onHoverChange?.(event.id)}
                      onClick={() => onSelect?.(event.id)}
                      className="cursor-pointer"
                      style={{
                        opacity: isSpotlit ? 1 : 0.38,
                        transition: 'opacity 180ms ease-out',
                      }}
                    >
                      <rect x={cx - slotW / 2} y={pad.top - 10} width={slotW} height={innerH + 44} fill="transparent" />

                      {/* Crisp paper-stock capacity frame */}
                      <rect
                        x={cx - capW / 2}
                        y={capY}
                        width={capW}
                        height={capH}
                        rx="5"
                        fill="#f2f0e9"
                        stroke={activeCol ? 'rgba(23, 22, 27, 0.45)' : 'rgba(23, 22, 27, 0.16)'}
                        strokeWidth="1"
                      />

                      {/* Cobalt Registered fill */}
                      {regH > 0 && (
                        <rect
                          x={cx - capW / 2 + 1.5}
                          y={regY}
                          width={capW - 3}
                          height={regH}
                          rx="4"
                          fill="var(--cobalt)"
                          style={{
                            opacity: seriesOpacity('registered'),
                            transition: 'y 240ms ease-out, height 240ms ease-out, opacity 180ms ease-out',
                          }}
                        />
                      )}

                      {/* Press-Green Checked-In inner bar */}
                      {inH > 0 && (
                        <rect
                          x={cx - inW / 2}
                          y={inY}
                          width={inW}
                          height={inH}
                          rx="3.5"
                          fill="var(--press)"
                          stroke="#fbfaf6"
                          strokeWidth="1"
                          style={{
                            opacity: seriesOpacity('checked_in'),
                            transition: 'y 240ms ease-out, height 240ms ease-out, opacity 180ms ease-out',
                          }}
                        />
                      )}

                      {/* Minimal apricot dot for waitlisted demand */}
                      {waitVisible && (
                        <circle
                          cx={cx + capW / 2 - 2}
                          cy={capY + 2}
                          r="4"
                          fill="var(--apricot)"
                          stroke="#fbfaf6"
                          strokeWidth="1.2"
                          style={{ opacity: seriesOpacity('waitlisted') }}
                        />
                      )}

                      {activeCol && (
                        <text
                          x={cx}
                          y={labelY}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="600"
                          fill={event.fillPct >= 95 ? 'var(--rose)' : 'var(--cobalt)'}
                          fontFamily="var(--font-mono)"
                        >
                          {event.fillPct}%
                        </text>
                      )}

                      {isSelected && (
                        <rect x={cx - capW / 2} y={pad.top + innerH + 4} width={capW} height="2" rx="1" fill="var(--cobalt)" />
                      )}

                      <text
                        x={cx}
                        y={H - 12}
                        textAnchor="middle"
                        fontSize="10.5"
                        fill={activeCol ? 'var(--ink)' : 'var(--ink-faint)'}
                        fontFamily="var(--font-sans)"
                        fontWeight={isSelected ? '600' : '400'}
                      >
                        {shortLabel(event.title, count > 5 ? 11 : 15)}
                      </text>
                    </g>
                  );
                })}

              {/* MODE 2: TREND — Clean Dual-Spline Curve */}
              {mode === 'trend' && (
                <>
                  {hoveredIndex >= 0 && (
                    <line
                      x1={xCenter(hoveredIndex)}
                      x2={xCenter(hoveredIndex)}
                      y1={pad.top}
                      y2={pad.top + innerH}
                      stroke="rgba(23, 22, 27, 0.28)"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                    />
                  )}

                  {isSeriesVisible('fillPct') && fillArea && (
                    <path
                      d={fillArea}
                      fill="url(#overview-trend-wash)"
                      style={{ opacity: seriesOpacity('fillPct'), transition: 'opacity 180ms ease-out' }}
                    />
                  )}
                  {isSeriesVisible('fillPct') && fillPath && (
                    <path
                      d={fillPath}
                      fill="none"
                      stroke="var(--cobalt)"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      style={{ opacity: seriesOpacity('fillPct'), transition: 'opacity 180ms ease-out' }}
                    />
                  )}
                  {isSeriesVisible('checkinPct') && checkinPath && (
                    <path
                      d={checkinPath}
                      fill="none"
                      stroke="var(--press)"
                      strokeWidth="2"
                      strokeDasharray="5 4"
                      strokeLinecap="round"
                      style={{ opacity: seriesOpacity('checkinPct'), transition: 'opacity 180ms ease-out' }}
                    />
                  )}

                  {ordered.map((event, index) => {
                    const cx = xCenter(index);
                    const isSpotlit = hoveredId ? hoveredId === event.id : true;
                    const isSelected = selectedId === event.id;
                    const activeNode = hoveredId === event.id || isSelected;
                    return (
                      <g
                        key={event.id}
                        onMouseEnter={() => onHoverChange?.(event.id)}
                        onClick={() => onSelect?.(event.id)}
                        className="cursor-pointer"
                        style={{ opacity: isSpotlit ? 1 : 0.42, transition: 'opacity 180ms ease-out' }}
                      >
                        <rect x={cx - slotW / 2} y={pad.top - 10} width={slotW} height={innerH + 44} fill="transparent" />

                        {isSeriesVisible('fillPct') && (
                          <circle
                            cx={cx}
                            cy={yPos(event.fillPct)}
                            r={activeNode ? '4.5' : '3.2'}
                            fill="#fbfaf6"
                            stroke="var(--cobalt)"
                            strokeWidth="2.2"
                            style={{ opacity: seriesOpacity('fillPct') }}
                          />
                        )}

                        {isSeriesVisible('checkinPct') && (
                          <circle
                            cx={cx}
                            cy={yPos(event.checkinPct)}
                            r={activeNode ? '4.2' : '3'}
                            fill="#fbfaf6"
                            stroke="var(--press)"
                            strokeWidth="2.1"
                            style={{ opacity: seriesOpacity('checkinPct') }}
                          />
                        )}

                        {isSelected && (
                          <rect x={cx - 12} y={pad.top + innerH + 4} width="24" height="2" rx="1" fill="var(--cobalt)" />
                        )}

                        <text
                          x={cx}
                          y={H - 12}
                          textAnchor="middle"
                          fontSize="10.5"
                          fill={activeNode ? 'var(--ink)' : 'var(--ink-faint)'}
                          fontFamily="var(--font-sans)"
                          fontWeight={isSelected ? '600' : '400'}
                        >
                          {shortLabel(event.title, count > 5 ? 11 : 15)}
                        </text>
                      </g>
                    );
                  })}
                </>
              )}

              {/* MODE 3: BUDGET — Clean Planned vs. Actual Paired Columns */}
              {mode === 'budget' &&
                ordered.map((event, index) => {
                  const cx = xCenter(index);
                  const isSpotlit = hoveredId ? hoveredId === event.id : true;
                  const isSelected = selectedId === event.id;
                  const activeCol = hoveredId === event.id || isSelected;
                  const barW = Math.min(20, Math.max(10, (slotW * 0.44) / 2));
                  const gap = 4;
                  const startX = cx - (barW * 2 + gap) / 2;

                  const plannedH =
                    isSeriesVisible('planned') && event.budget_planned > 0
                      ? Math.max(3, pad.top + innerH - yPos(event.budget_planned))
                      : 0;
                  const actualH =
                    isSeriesVisible('actual') && event.budget_actual > 0
                      ? Math.max(3, pad.top + innerH - yPos(event.budget_actual))
                      : 0;
                  const topY = pad.top + innerH - Math.max(plannedH, actualH);

                  return (
                    <g
                      key={event.id}
                      onMouseEnter={() => onHoverChange?.(event.id)}
                      onClick={() => onSelect?.(event.id)}
                      className="cursor-pointer"
                      style={{ opacity: isSpotlit ? 1 : 0.38, transition: 'opacity 180ms ease-out' }}
                    >
                      <rect x={cx - slotW / 2} y={pad.top - 10} width={slotW} height={innerH + 44} fill="transparent" />

                      {plannedH > 0 && (
                        <rect
                          x={startX}
                          y={pad.top + innerH - plannedH}
                          width={barW}
                          height={plannedH}
                          rx="4"
                          fill="#f2f0e9"
                          stroke="rgba(23, 22, 27, 0.26)"
                          strokeWidth="1"
                          style={{
                            opacity: seriesOpacity('planned'),
                            transition: 'y 240ms ease-out, height 240ms ease-out, opacity 180ms ease-out',
                          }}
                        />
                      )}

                      {actualH > 0 && (
                        <rect
                          x={startX + barW + gap}
                          y={pad.top + innerH - actualH}
                          width={barW}
                          height={actualH}
                          rx="4"
                          fill={event.overBudget ? 'var(--rose)' : 'var(--cobalt)'}
                          style={{
                            opacity: seriesOpacity('actual'),
                            transition: 'y 240ms ease-out, height 240ms ease-out, opacity 180ms ease-out',
                          }}
                        />
                      )}

                      {activeCol && event.budget_planned > 0 && (
                        <text
                          x={cx}
                          y={Math.max(13, topY - 8)}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="600"
                          fill={event.overBudget ? 'var(--rose)' : 'var(--press)'}
                          fontFamily="var(--font-mono)"
                        >
                          {event.budgetPct}%
                        </text>
                      )}

                      {isSelected && (
                        <rect
                          x={startX}
                          y={pad.top + innerH + 4}
                          width={barW * 2 + gap}
                          height="2"
                          rx="1"
                          fill="var(--cobalt)"
                        />
                      )}

                      <text
                        x={cx}
                        y={H - 12}
                        textAnchor="middle"
                        fontSize="10.5"
                        fill={activeCol ? 'var(--ink)' : 'var(--ink-faint)'}
                        fontFamily="var(--font-sans)"
                        fontWeight={isSelected ? '600' : '400'}
                      >
                        {shortLabel(event.title, count > 5 ? 11 : 15)}
                      </text>
                    </g>
                  );
                })}
            </svg>
          </div>
        )}
      </div>

      {/* Subtle footer bar */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-paper-sunk/25 px-5 py-2.5 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-2">
          <span className={connected ? 'pulse-dot-teal' : 'size-1.5 rounded-full bg-muted-foreground'} aria-hidden />
          {connected ? 'Live SSE stream active' : 'Reconnecting stream…'}
        </span>
        <span>Hover or click any event to sync the Stage Inspector →</span>
      </footer>
    </section>
  );
}
