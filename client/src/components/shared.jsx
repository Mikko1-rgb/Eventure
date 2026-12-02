import { Link } from 'react-router-dom';
import { ArrowRight, ExternalLink, ScanLine } from 'lucide-react';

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

const statToneChip = {
  primary: 'bg-cobalt/10 text-cobalt',
  rose: 'bg-rose/12 text-rose',
  press: 'bg-press/10 text-press',
  apricot: 'bg-apricot/12 text-apricot',
};

// Tactile KPI tally cards: crisp borders, -2px hover lift, soft shadow bloom,
// and subtle icon micro-scale without shifting surrounding layout.
export function StatBand({ stats }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {stats.map((stat) => {
        const Icon = stat.icon;
        const inner = (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs text-muted-foreground">{stat.label}</div>
              {Icon && (
                <span
                  className={cn(
                    'grid size-7 shrink-0 place-items-center rounded-md transition-transform duration-200 ease-out group-hover:scale-[1.06]',
                    statToneChip[stat.tone] ?? statToneChip.primary,
                  )}
                  aria-hidden
                >
                  <Icon className="size-3.5" />
                </span>
              )}
            </div>
            <div className="num mt-1.5 font-display text-[clamp(1.4rem,2.6vw,1.9rem)] leading-none font-semibold">
              {stat.value}
            </div>
            {stat.note && (
              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="truncate">{stat.note}</span>
                {stat.href && (
                  <ArrowRight
                    className="size-3 shrink-0 opacity-0 transition-all duration-200 group-hover:translate-x-0.5 group-hover:opacity-75 group-focus-visible:opacity-75"
                    aria-hidden
                  />
                )}
              </div>
            )}
          </>
        );

        const cardClass =
          'group hover-card block rounded-lg border bg-card px-4 py-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

        return stat.href ? (
          <Link key={stat.label} to={stat.href} title={stat.tooltip} className={cardClass}>
            {inner}
          </Link>
        ) : (
          <div key={stat.label} title={stat.tooltip} className={cardClass}>
            {inner}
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

export function EventTicket({ event, href, children }) {
  const { day, month } = stubDate(event.starts_at);
  const fill = event.capacity > 0 ? Math.round((event.registered / event.capacity) * 100) : 0;
  const soon = daysUntil(event.starts_at);
  const accentClass = accentBar[event.accent] ?? 'bg-cobalt';
  const hasPublicLink = Boolean(event.slug && ['published', 'live', 'completed'].includes(event.status));
  const capacityTooltip = `${event.registered} of ${event.capacity} seats filled (${fill}%)`;

  return (
    <article className="ticket-stub group hover-card relative flex flex-col overflow-hidden">
      <div className={cn('h-1 w-full transition-[filter] duration-200 group-hover:brightness-110', accentClass)} />
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute top-3 bottom-3 left-0 w-[3px] rounded-r-full opacity-0 transition-all duration-200 ease-out group-hover:opacity-100 group-focus-within:opacity-100',
          accentClass,
        )}
      />

      <div className="flex items-start gap-4 px-4 pt-4 pb-4">
        <div className="w-11 shrink-0 rounded-md py-0.5 text-center transition-colors duration-200 group-hover:bg-accent/60">
          <div className="font-display text-xl leading-none font-semibold">{day}</div>
          <div className="mt-1 text-[0.65rem] tracking-[0.14em] text-muted-foreground">{month}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate text-[0.98rem] leading-snug font-semibold">
              {href ? (
                <Link to={href} className="transition-colors hover:text-cobalt">
                  {event.title}
                </Link>
              ) : (
                event.title
              )}
            </h3>
            <Badge variant={statusTone[event.status] ?? 'muted'} className="hover-pill">
              {statusLabel[event.status] ?? event.status}
            </Badge>
          </div>
          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
            {event.summary ?? event.description ?? 'No description yet.'}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>{event.venue_name ?? 'Venue to be confirmed'}</span>
            <span aria-hidden>·</span>
            <span>{range(event.starts_at, event.ends_at)}</span>
          </div>
        </div>
      </div>

      <div className="ticket-perf relative mx-4" aria-hidden>
        <span className="ticket-notch ticket-notch-left" />
        <span className="ticket-notch ticket-notch-right" />
      </div>

      <div className="mt-auto px-4 py-3" title={capacityTooltip}>
        <div className="flex items-baseline justify-between text-xs text-muted-foreground">
          <span className="num">
            {event.registered}/{event.capacity} seats
          </span>
          <span className="num">{fill}%</span>
        </div>
        <Progress value={fill} tone={fill >= 95 ? 'rose' : fill >= 70 ? 'apricot' : 'primary'} className="mt-1.5" />
      </div>

      {href && (
        <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-paper-sunk/25 px-4 py-2">
          {soon < 0 ? (
            <span className="text-xs text-muted-foreground">Past</span>
          ) : soon <= 7 ? (
            <span className="text-xs font-medium text-rose">{soon === 0 ? 'Today' : `${soon}d to go`}</span>
          ) : (
            <span className="text-xs text-muted-foreground">{dateShort(event.starts_at)}</span>
          )}

          <div className="hover-reveal flex items-center gap-1">
            <Link
              to={`${href}?tab=door`}
              className="hover-pill inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-[11px] font-medium text-muted-foreground hover:border-border hover:bg-card hover:text-foreground"
              title="Open door check-in desk"
            >
              <ScanLine className="size-3" />
              Desk
            </Link>
            {hasPublicLink && (
              <a
                href={`/invite/${encodeURIComponent(event.slug)}`}
                target="_blank"
                rel="noreferrer"
                className="hover-pill inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-[11px] font-medium text-muted-foreground hover:border-border hover:bg-card hover:text-foreground"
                title="Open public guest invitation page"
              >
                <ExternalLink className="size-3" />
                Share
              </a>
            )}
            <Link
              to={href}
              className="group/open hover-pill inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-[11px] font-medium text-cobalt hover:border-cobalt/25 hover:bg-cobalt/8"
            >
              Details
              <ArrowRight className="size-3 transition-transform duration-180 group-hover/open:translate-x-0.5" />
            </Link>
          </div>
        </div>
      )}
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
    <ul className="grid gap-1.5">
      {items.map((item) => {
        const value = item[valueKey];
        const share = Math.round((value / max) * 100);
        return (
          <li
            key={item[labelKey]}
            title={`${item[labelKey]}: ${format(value)}${item.checked_in !== undefined ? ` (${item.checked_in} checked in)` : ''}`}
            className="group -mx-2 grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 rounded-md px-2 py-1 text-sm transition-colors duration-180 hover:bg-accent/55"
          >
            <span className="truncate text-muted-foreground capitalize transition-colors group-hover:text-foreground">
              {item[labelKey]}
            </span>
            <span className="progress-track h-2 overflow-hidden rounded-full bg-muted">
              <span
                className="progress-fill block h-full rounded-full bg-cobalt"
                style={{ width: `${Math.max(3, share)}%` }}
              />
            </span>
            <span className="num text-xs tabular-nums text-muted-foreground transition-colors group-hover:text-foreground">
              {format(value)}
            </span>
          </li>
        );
      })}
      {items.length === 0 && <li className="text-sm text-muted-foreground">Nothing recorded yet.</li>}
    </ul>
  );
}

export function BudgetMeter({ planned, actual }) {
  const over = actual > planned;
  const percent = planned > 0 ? Math.round((actual / planned) * 100) : 0;
  const variance = planned - actual;
  const tooltip = `Committed ${money(actual)} of ${money(planned)} planned (${variance >= 0 ? `${money(variance)} remaining` : `${money(Math.abs(variance))} over plan`})`;

  return (
    <div className="group" title={tooltip}>
      <div className="flex items-baseline justify-between text-sm">
        <span className="num font-medium">{money(actual)}</span>
        <span className={cn('num text-xs', over ? 'text-rose' : 'text-muted-foreground')}>
          {over ? `${percent}% of plan` : `${percent}% of ${money(planned)}`}
        </span>
      </div>
      <Progress value={percent} max={100} tone={over ? 'rose' : 'press'} className="mt-1.5" />
    </div>
  );
}
