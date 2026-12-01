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

// A ruled tally band instead of four floating cards: the numbers are the
// content, the rules are the structure.
export function StatBand({ stats }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-4">
      {stats.map((stat) => (
        <div key={stat.label} className="bg-card px-4 py-4">
          <div className="text-xs text-muted-foreground">{stat.label}</div>
          <div className="num mt-1.5 font-display text-[clamp(1.4rem,2.6vw,1.9rem)] leading-none font-semibold">
            {stat.value}
          </div>
          {stat.note && <div className="mt-1.5 text-xs text-muted-foreground">{stat.note}</div>}
        </div>
      ))}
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

  return (
    <article className="ticket-stub overflow-hidden">
      <div className={cn('h-1 w-full', accentBar[event.accent] ?? 'bg-cobalt')} />
      <div className="flex items-start gap-4 px-4 pt-4 pb-4">
        <div className="w-11 shrink-0 text-center">
          <div className="font-display text-xl leading-none font-semibold">{day}</div>
          <div className="mt-1 text-[0.65rem] tracking-[0.14em] text-muted-foreground">{month}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="truncate text-[0.98rem] leading-snug font-semibold">
              {href ? (
                <Link to={href} className="hover:text-cobalt">
                  {event.title}
                </Link>
              ) : (
                event.title
              )}
            </h3>
            <Badge variant={statusTone[event.status] ?? 'muted'}>{statusLabel[event.status] ?? event.status}</Badge>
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

      <div className="flex items-center justify-between gap-4 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between text-xs text-muted-foreground">
            <span className="num">
              {event.registered}/{event.capacity} seats
            </span>
            <span className="num">{fill}%</span>
          </div>
          <Progress value={fill} tone={fill >= 95 ? 'rose' : fill >= 70 ? 'apricot' : 'primary'} className="mt-1.5" />
        </div>
        {soon < 0 ? (
          <span className="text-xs text-muted-foreground">Past</span>
        ) : soon <= 7 ? (
          <span className="text-xs font-medium text-rose">{soon === 0 ? 'Today' : `${soon}d to go`}</span>
        ) : (
          <span className="text-xs text-muted-foreground">{dateShort(event.starts_at)}</span>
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
    <ul className="grid gap-2.5">
      {items.map((item) => (
        <li key={item[labelKey]} className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate text-muted-foreground capitalize">{item[labelKey]}</span>
          <span className="h-2 overflow-hidden rounded-full bg-muted">
            <span
              className="block h-full rounded-full bg-cobalt"
              style={{ width: `${Math.max(3, (item[valueKey] / max) * 100)}%` }}
            />
          </span>
          <span className="num text-xs tabular-nums">{format(item[valueKey])}</span>
        </li>
      ))}
      {items.length === 0 && <li className="text-sm text-muted-foreground">Nothing recorded yet.</li>}
    </ul>
  );
}

export function BudgetMeter({ planned, actual }) {
  const over = actual > planned;
  const percent = planned > 0 ? Math.round((actual / planned) * 100) : 0;
  return (
    <div>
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
