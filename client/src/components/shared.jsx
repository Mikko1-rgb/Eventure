import { Link } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Progress } from '@/components/ui/progress';
import { dateShort, daysUntil, money, range, statusLabel, statusTone, stubDate } from '@/lib/format';

export function PageHeader({ title, description, children, meta }) {
  return (
    <header className="mb-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[clamp(1.6rem,3.2vw,2.15rem)] leading-[1.05]">{title}</h1>
          {description && <p className="mt-1.5 max-w-[62ch] text-sm text-muted-foreground">{description}</p>}
        </div>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
      <div className="hairline mt-5" />
      {meta && <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">{meta}</div>}
    </header>
  );
}

export function PageLoading({ rows = 3 }) {
  return (
    <div className="grid gap-3" aria-busy="true" aria-live="polite">
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className="h-16 animate-pulse rounded-lg border border-border/70 bg-card/60"
          style={{ animationDelay: `${index * 80}ms` }}
        />
      ))}
      <span className="sr-only">Loading</span>
    </div>
  );
}

export function Empty({ title, body, action }) {
  return (
    <div className="rounded-lg border border-dashed border-rule-strong/70 bg-card/40 px-6 py-12 text-center">
      <div className="mx-auto mb-3 h-8 w-14 rounded-sm border border-dashed border-rule-strong bg-background" />
      <h3 className="text-base">{title}</h3>
      {body && <p className="mx-auto mt-1.5 max-w-[46ch] text-sm text-muted-foreground">{body}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorNote({ error }) {
  if (!error) return null;
  return (
    <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/8 px-4 py-2.5 text-sm text-destructive">
      {error.message ?? String(error)}
    </div>
  );
}

// Tactile KPI cards: -2px lift, crisp cobalt border tint, soft shadow bloom,
// and an icon chip that scales gently on hover without shifting layout.
export function StatBand({ stats }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {stats.map((stat) => {
        const Icon = stat.icon;
        return (
          <div
            key={stat.label}
            title={stat.tooltip}
            className="hover-card group rounded-lg border bg-card px-4 py-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs text-muted-foreground transition-colors duration-200 group-hover:text-foreground/80">
                {stat.label}
              </div>
              {Icon && (
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted/80 text-muted-foreground transition-all duration-200 ease-out group-hover:scale-[1.06] group-hover:bg-cobalt/10 group-hover:text-cobalt">
                  <Icon className="size-3.5" />
                </span>
              )}
            </div>
            <div className="num mt-2 font-display text-[clamp(1.4rem,2.6vw,1.9rem)] leading-none font-semibold">
              {stat.value}
            </div>
            {stat.note && <div className="mt-1.5 text-xs text-muted-foreground">{stat.note}</div>}
          </div>
        );
      })}
    </div>
  );
}

const accentBar = {
  indigo: 'bg-cobalt',
  rose: 'bg-rose',
  amber: 'bg-apricot',
  teal: 'bg-press',
  slate: 'bg-ink-faint',
};

export function EventTicket({ event, href, actions, children }) {
  const { day, month } = stubDate(event.starts_at);
  const fill = event.capacity > 0 ? Math.round((event.registered / event.capacity) * 100) : 0;
  const soon = daysUntil(event.starts_at);
  const seatsLeft = Math.max(0, event.capacity - event.registered);
  const has3DSeats = (event.totalSeats ?? 0) > 0;

  const timingLabel =
    soon < 0 ? (
      <span className="num text-[11px] text-muted-foreground">Past</span>
    ) : soon <= 7 ? (
      <span className="num text-[11px] font-medium text-rose">{soon === 0 ? 'Today' : `${soon}d to go`}</span>
    ) : (
      <span className="num text-[11px] text-muted-foreground">{dateShort(event.starts_at)}</span>
    );

  return (
    <article className="ticket-stub hover-card group flex h-full flex-col overflow-hidden">
      <div
        className={cn(
          'h-1 w-full shrink-0 transition-[filter] duration-200 group-hover:brightness-110',
          accentBar[event.accent] ?? 'bg-cobalt',
        )}
      />
      <div className="flex flex-1 items-start gap-4 px-4 pt-4 pb-4">
        <div className="w-11 shrink-0 text-center">
          <div className="font-display text-xl leading-none font-semibold">{day}</div>
          <div className="mt-1 text-[0.65rem] tracking-[0.14em] text-muted-foreground">{month}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate text-[0.98rem] leading-snug font-semibold">
              {href ? (
                <Link to={href} className="transition-colors duration-150 hover:text-cobalt">
                  {event.title}
                </Link>
              ) : (
                event.title
              )}
            </h3>
            <Badge variant={statusTone[event.status] ?? 'muted'} className="hover-pill shrink-0">
              {statusLabel[event.status] ?? event.status}
            </Badge>
          </div>
          <p className="mt-1 line-clamp-2 min-h-[2.5rem] text-sm text-muted-foreground">
            {event.summary ?? event.description ?? 'No description yet.'}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
            <span className="truncate">{event.venue_name ?? 'Venue to be confirmed'}</span>
            <span aria-hidden>·</span>
            <span className="truncate">{range(event.starts_at, event.ends_at)}</span>
          </div>
        </div>
      </div>

      <div className="ticket-perf relative mx-4" aria-hidden>
        <span className="ticket-notch ticket-notch-left" />
        <span className="ticket-notch ticket-notch-right" />
      </div>

      {/* Dedicated non-overlapping Capacity + 3D Seats row */}
      <div
        className="px-4 pt-3 pb-3"
        title={`${event.registered} registered of ${event.capacity} capacity (${seatsLeft} remaining)`}
      >
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex min-w-0 items-center gap-2">
            <span className="num whitespace-nowrap text-foreground/90">
              {event.registered}/{event.capacity} guests
            </span>
            {has3DSeats && (
              <span className="num truncate rounded-full border border-cobalt/25 bg-cobalt/[0.07] px-2 py-0.5 text-[10px] font-medium text-cobalt">
                {event.seatedCount ?? 0}/{event.totalSeats} 3D seats
              </span>
            )}
          </div>
          <span className="num shrink-0 font-semibold text-foreground">{fill}%</span>
        </div>
        <Progress value={fill} tone={fill >= 95 ? 'rose' : fill >= 70 ? 'apricot' : 'primary'} className="mt-1.5" />
      </div>

      {/* Dedicated reserved Action Bar — NEVER overlaps fill % or progress bar */}
      <div className="flex items-center justify-between gap-2 border-t border-border/70 bg-paper-sunk/30 px-4 py-2.5">
        <div className="shrink-0">{timingLabel}</div>
        {actions && (
          <div className="flex shrink-0 items-center gap-1 opacity-85 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
            {actions}
          </div>
        )}
      </div>
      {children}
    </article>
  );
}

// --- charts (inline SVG keeps the page dependency-free and the paint fast) ---

export function TrendChart({ data, height = 190 }) {
  if (!data?.length) return null;
  const width = 640;
  const pad = { top: 14, right: 8, bottom: 22, left: 8 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(4, ...data.map((d) => Math.max(d.registrations, d.checkins)));
  const stepX = data.length > 1 ? innerW / (data.length - 1) : innerW;
  const x = (index) => pad.left + index * stepX;
  const y = (value) => pad.top + innerH - (value / max) * innerH;

  const line = (key) => data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ');
  const area = `${line('registrations')} L${x(data.length - 1).toFixed(1)},${pad.top + innerH} L${pad.left},${
    pad.top + innerH
  } Z`;

  return (
    <figure>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="Registrations and check-ins over the last 14 days">
        {[0, 0.5, 1].map((fraction) => (
          <line
            key={fraction}
            x1={pad.left}
            x2={width - pad.right}
            y1={pad.top + innerH * fraction}
            y2={pad.top + innerH * fraction}
            stroke="var(--rule)"
            strokeDasharray={fraction === 1 ? '0' : '3 4'}
          />
        ))}
        <path d={area} fill="var(--cobalt)" opacity="0.1" />
        <path d={line('registrations')} fill="none" stroke="var(--cobalt)" strokeWidth="2" strokeLinejoin="round" />
        <path d={line('checkins')} fill="none" stroke="var(--rose)" strokeWidth="2" strokeDasharray="5 4" />
        {data.map((point, index) => (
          <g key={point.day}>
            {(index % 3 === 0 || index === data.length - 1) && (
              <text
                x={x(index)}
                y={height - 6}
                textAnchor="middle"
                fontSize="10"
                fill="var(--ink-faint)"
                fontFamily="var(--font-sans)"
              >
                {dateShort(point.day)}
              </text>
            )}
            <circle cx={x(index)} cy={y(point.registrations)} r="2.4" fill="var(--cobalt)">
              <title>{`${point.day}: ${point.registrations} registered, ${point.checkins} checked in`}</title>
            </circle>
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 flex items-center gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-cobalt" /> Registrations
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t border-dashed border-rose" /> Check-ins
        </span>
      </figcaption>
    </figure>
  );
}

export function BarList({ items, valueKey = 'registrations', labelKey = 'category', format = (v) => v }) {
  const max = Math.max(1, ...items.map((item) => item[valueKey]));
  return (
    <ul className="grid gap-1">
      {items.map((item) => (
        <li
          key={item[labelKey]}
          title={`${item[labelKey]}: ${format(item[valueKey])}`}
          className="hover-row group -mx-2 grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 rounded-md px-2 py-1.5 text-sm"
        >
          <span className="truncate text-muted-foreground capitalize transition-colors duration-150 group-hover:text-foreground">
            {item[labelKey]}
          </span>
          <span className="h-2 overflow-hidden rounded-full bg-muted">
            <span
              className="progress-sheen block h-full rounded-full bg-cobalt transition-[width,filter] duration-200 group-hover:brightness-110"
              style={{ width: `${Math.max(3, (item[valueKey] / max) * 100)}%` }}
            />
          </span>
          <span className="num text-xs tabular-nums transition-colors duration-150 group-hover:text-cobalt">
            {format(item[valueKey])}
          </span>
        </li>
      ))}
      {items.length === 0 && <li className="text-sm text-muted-foreground">Nothing recorded yet.</li>}
    </ul>
  );
}

export function BudgetMeter({ planned, actual }) {
  const over = actual > planned;
  const percent = planned > 0 ? Math.round((actual / planned) * 100) : 0;
  const diff = Math.abs(planned - actual);
  return (
    <div
      className="group"
      title={`${money(actual)} committed of ${money(planned)} planned (${money(diff)} ${over ? 'over' : 'remaining'})`}
    >
      <div className="flex items-baseline justify-between text-sm">
        <span className="num">{money(actual)}</span>
        <span className={cn('num text-xs', over ? 'text-rose' : 'text-muted-foreground')}>
          {over ? `${percent}% of plan` : `${percent}% of ${money(planned)}`}
        </span>
      </div>
      <Progress value={percent} max={100} tone={over ? 'rose' : 'press'} className="mt-1.5" />
    </div>
  );
}
