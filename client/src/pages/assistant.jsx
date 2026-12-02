import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUp,
  CalendarPlus,
  Check,
  Database,
  Loader2,
  Receipt,
  Sparkles,
  Ticket,
  WifiOff,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { AssistantMascot } from '@/components/assistant-mascot.jsx';
import { Empty, ErrorNote, PageHeader, PageLoading } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { dateShort, timeOnly } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const STARTERS = [
  'What is next on the calendar?',
  'Which events have a waitlist?',
  'Which invoices are unpaid?',
  'What is our check-in rate?',
  'Create a draft event "Sponsor Mixer" next Friday for 40 seats',
];

// Lightweight zero-dependency renderer for Evie's structured markdown replies:
// supports **bold**, `code`, internal [label](/app/...) links, and bullet lists.
function renderInline(line) {
  const tokenRegex = /(\[[^\]]+\]\(\/app\/[^)\s]+\)|\*\*[^*]+\*\*|`[^`]+`)/g;
  const parts = line.split(tokenRegex);

  return parts.map((part, index) => {
    if (!part) return null;
    const linkMatch = part.match(/^\[([^\]]+)\]\((\/app\/[^)\s]+)\)$/);
    if (linkMatch) {
      return (
        <Link key={index} to={linkMatch[2]} className="font-medium text-cobalt underline-offset-2 hover:underline">
          {linkMatch[1]}
        </Link>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={index} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={index}
          className="rounded border border-border/70 bg-background/80 px-1 py-0.5 font-mono text-[11px] text-foreground"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={index}>{part}</span>;
  });
}

function FormattedReply({ text }) {
  const lines = String(text ?? '').split('\n');
  return (
    <div className="space-y-1">
      {lines.map((rawLine, index) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return <div key={index} className="h-1" />;
        if (trimmed.startsWith('- ')) {
          return (
            <div key={index} className="flex items-start gap-2 pl-0.5">
              <span className="mt-2 size-1 shrink-0 rounded-full bg-cobalt/70" aria-hidden />
              <span className="min-w-0 flex-1">{renderInline(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={index}>{renderInline(trimmed)}</p>;
      })}
    </div>
  );
}

function ActionConfirmCard({ action, state, onConfirm, onCancel }) {
  const isBusy = state?.status === 'pending';
  const isConfirmed = state?.status === 'confirmed';
  const isCancelled = state?.status === 'cancelled';
  const errorMsg = state?.error;

  const Icon = action.type === 'create_event'
    ? CalendarPlus
    : action.type === 'add_budget_item'
      ? Receipt
      : Ticket;

  const display = action.display ?? {};

  return (
    <div className="mt-2.5 overflow-hidden rounded-md border border-border bg-card text-card-foreground shadow-2xs">
      <div className="flex items-center justify-between gap-2 border-b bg-paper-sunk/40 px-3 py-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Icon className="size-3.5 text-cobalt" />
          <span>{action.title}</span>
        </div>
        <Badge
          variant={isConfirmed ? 'press' : isCancelled ? 'muted' : 'primary'}
          className="px-1.5 py-0 text-[10px]"
        >
          {isConfirmed ? 'Confirmed' : isCancelled ? 'Cancelled' : 'Ready'}
        </Badge>
      </div>

      <div className="space-y-1.5 px-3 py-2.5 text-xs">
        {action.type === 'create_event' && (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            <div className="col-span-2">
              <dt className="text-[10px] font-mono uppercase text-muted-foreground">Event Title</dt>
              <dd className="font-semibold text-foreground">{display.title}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-mono uppercase text-muted-foreground">Schedule</dt>
              <dd className="text-foreground">{display.dateLabel}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-mono uppercase text-muted-foreground">Venue &amp; Seats</dt>
              <dd className="text-foreground">
                {display.venueName} · {display.capacity} cap
              </dd>
            </div>
          </dl>
        )}

        {action.type === 'add_budget_item' && (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            <div className="col-span-2">
              <dt className="text-[10px] font-mono uppercase text-muted-foreground">Target Event</dt>
              <dd className="font-semibold text-foreground">{display.eventTitle}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-mono uppercase text-muted-foreground">Line Item</dt>
              <dd className="text-foreground">
                {display.label} <span className="text-muted-foreground">({display.category})</span>
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-mono uppercase text-muted-foreground">Planned Amount</dt>
              <dd className="num font-mono font-semibold text-foreground">{display.amountFormatted}</dd>
            </div>
          </dl>
        )}

        {action.type === 'attendee_ticket' && (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            <div className="col-span-2 flex items-center justify-between gap-2">
              <div>
                <dt className="text-[10px] font-mono uppercase text-muted-foreground">Attendee</dt>
                <dd className="font-semibold text-foreground">{display.attendeeName}</dd>
              </div>
              <code className="rounded border bg-paper-sunk/60 px-1.5 py-0.5 font-mono text-[11px] font-medium">
                {display.ticketCode}
              </code>
            </div>
            <div>
              <dt className="text-[10px] font-mono uppercase text-muted-foreground">Event</dt>
              <dd className="truncate text-foreground">{display.eventTitle}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-mono uppercase text-muted-foreground">Status &amp; Tier</dt>
              <dd className="capitalize text-foreground">
                {isConfirmed ? 'checked in' : display.checkedInAt ? 'checked in' : display.status} · {display.ticketType}
              </dd>
            </div>
          </dl>
        )}

        {errorMsg && <p className="pt-1 text-[11px] text-destructive">{errorMsg}</p>}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-1.5 border-t bg-paper-sunk/25 px-3 py-2">
        {action.type === 'attendee_ticket' ? (
          <>
            <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs">
              <Link to={`/app/tickets/${display.registrationId}`}>Open Ticket</Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs">
              <Link to={`/app/events/${display.eventId}`}>View Event</Link>
            </Button>
            {display.canCheckIn && !isConfirmed && !isCancelled && (
              <Button size="sm" className="h-7 px-2.5 text-xs" disabled={isBusy} onClick={onConfirm}>
                {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                Check In Now
              </Button>
            )}
            {isConfirmed && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-press">
                <Check className="size-3.5" /> Checked in
              </span>
            )}
          </>
        ) : isConfirmed ? (
          <div className="flex w-full items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-press">
              <Check className="size-3.5" /> Saved to workspace
            </span>
            {state?.resultLink && (
              <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs">
                <Link to={state.resultLink}>
                  Open <ArrowRight className="size-3" />
                </Link>
              </Button>
            )}
          </div>
        ) : isCancelled ? (
          <span className="text-xs text-muted-foreground">Action cancelled</span>
        ) : (
          <>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={isBusy} onClick={onCancel}>
              <X className="size-3.5" /> Cancel
            </Button>
            <Button type="button" size="sm" className="h-7 px-2.5 text-xs" disabled={isBusy} onClick={onConfirm}>
              {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              Confirm
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

export default function AssistantPage() {
  const recommendations = useApi('/api/assistant/recommendations');
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      text: "Hi, I'm **Evie**! Ask me about your schedule, attendees, check-ins, waitlists, budget, or venues—or ask me to **create a draft event** or **add a budget line**. I read directly from your live local database.",
    },
  ]);
  const [actionStates, setActionStates] = useState({});
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [justReplied, setJustReplied] = useState(false);
  const [manualOffline, setManualOffline] = useState(false);
  const [browserOffline, setBrowserOffline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false,
  );
  const [lastProvider, setLastProvider] = useState(null);

  const scrollRef = useRef(null);
  const happyTimerRef = useRef(null);
  const msgCounterRef = useRef(1);

  useEffect(() => {
    const onOffline = () => setBrowserOffline(true);
    const onOnline = () => setBrowserOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      clearTimeout(happyTimerRef.current);
    };
  }, []);

  const envOffline = Boolean(recommendations.data?.offlineMode);
  const effectiveOffline = manualOffline || browserOffline || envOffline;

  function triggerHappy() {
    clearTimeout(happyTimerRef.current);
    setJustReplied(true);
    happyTimerRef.current = setTimeout(() => setJustReplied(false), 2600);
  }

  const mascotMood = pending
    ? 'thinking'
    : justReplied
      ? 'happy'
      : input.trim().length > 0
        ? 'listening'
        : 'idle';

  // Determine calm, accurate engine pill label.
  const activeMode = effectiveOffline
    ? recommendations.data?.ollamaConfigured && lastProvider?.mode === 'ollama'
      ? 'ollama'
      : 'local'
    : lastProvider?.mode ??
      (recommendations.data?.geminiConfigured
        ? 'gemini'
        : recommendations.data?.ollamaConfigured
          ? 'ollama'
          : 'local');

  const engineLabel = pending
    ? 'Thinking…'
    : activeMode === 'gemini'
      ? `Gemini · ${lastProvider?.model || recommendations.data?.geminiModel || 'gemini-2.0-flash'}`
      : activeMode === 'ollama'
        ? `Local LLM · ${lastProvider?.model || recommendations.data?.ollamaModel || 'ollama'}`
        : 'Offline Engine · Live DB';

  const engineBadgeVariant = pending
    ? 'apricot'
    : activeMode === 'gemini'
      ? 'primary'
      : 'press';

  const statusLine = pending
    ? 'Reading your live workspace rows…'
    : justReplied
      ? 'Fresh answer ready from your live database!'
      : effectiveOffline
        ? browserOffline
          ? 'Browser offline — running 100% locally against your live database'
          : 'Offline Mode active — zero internet needed, 100% live DB accuracy'
        : input.trim().length > 0
          ? 'Listening — press Enter whenever you are ready'
          : 'Reads your live schedule, attendees, door desk, and budget';

  async function send(text) {
    const message = String(text ?? input).trim();
    if (!message || pending) return;

    const history = messages.map((entry) => ({ role: entry.role, text: entry.text }));
    const userMsgId = `u-${msgCounterRef.current++}`;
    setMessages((current) => [...current, { id: userMsgId, role: 'user', text: message }]);
    setInput('');
    setPending(true);
    setJustReplied(false);
    clearTimeout(happyTimerRef.current);

    try {
      const data = await api('/api/assistant/chat', {
        method: 'POST',
        body: { message, history, offlineMode: effectiveOffline },
      });
      const assistantMsgId = `a-${msgCounterRef.current++}`;
      setLastProvider({
        mode: data.mode ?? data.source ?? 'local',
        model: data.model ?? 'evie-local-db',
        offline: Boolean(data.offline),
      });
      setMessages((current) => [
        ...current,
        {
          id: assistantMsgId,
          role: 'assistant',
          text: data.reply,
          mode: data.mode ?? data.source ?? 'local',
          model: data.model,
          offline: Boolean(data.offline),
          notice: data.notice,
          action: data.action ?? null,
        },
      ]);
      triggerHappy();
    } catch (err) {
      const errMsgId = `e-${msgCounterRef.current++}`;
      setMessages((current) => [
        ...current,
        { id: errMsgId, role: 'assistant', text: err.message || 'Could not reach the local workspace server.', error: true },
      ]);
    } finally {
      setPending(false);
      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
      });
    }
  }

  async function confirmAction(messageId, action) {
    if (!action?.endpoint) return;
    setActionStates((prev) => ({ ...prev, [messageId]: { status: 'pending' } }));
    try {
      const result = await api(action.endpoint, {
        method: action.method ?? 'POST',
        body: action.payload ?? {},
      });

      let resultLink = null;
      if (action.type === 'create_event' && result?.event?.id) {
        resultLink = `/app/events/${result.event.id}`;
        toast.success(`Draft event "${result.event.title}" created`);
      } else if (action.type === 'add_budget_item') {
        resultLink = `/app/events/${action.display?.eventId}?tab=budget`;
        toast.success(`Added "${action.display?.label}" to ${action.display?.eventTitle}`);
      } else if (action.type === 'attendee_ticket') {
        resultLink = `/app/tickets/${action.display?.registrationId}`;
        toast.success(`${action.display?.attendeeName} checked in`);
      }

      setActionStates((prev) => ({
        ...prev,
        [messageId]: { status: 'confirmed', resultLink },
      }));
      triggerHappy();
      recommendations.reload();
    } catch (err) {
      setActionStates((prev) => ({
        ...prev,
        [messageId]: { status: 'idle', error: err.message },
      }));
      toast.error(err.message);
    }
  }

  function cancelAction(messageId) {
    setActionStates((prev) => ({ ...prev, [messageId]: { status: 'cancelled' } }));
  }

  return (
    <div className="reveal">
      <PageHeader
        title="Assistant"
        description="Meet Evie, your offline-ready operations companion powered directly by your live workspace database."
        meta={
          <>
            <span className="flex items-center gap-1.5">
              <Sparkles className="size-3.5" /> Zero hallucinations — reads real rows &amp; prepares 1-click actions
            </span>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <section className="flex min-h-[560px] flex-col overflow-hidden rounded-lg border bg-card transition-colors duration-200 hover:border-primary/25">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-paper-sunk/30 px-4 py-3.5">
            <div className="flex min-w-0 items-center gap-3.5">
              <AssistantMascot size={56} mood={mascotMood} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold">Evie · Ask the desk</h2>
                  <Badge variant={engineBadgeVariant} className="hover-pill">
                    {activeMode === 'local' && !pending && <Database className="size-3" />}
                    {engineLabel}
                  </Badge>
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{statusLine}</p>
              </div>
            </div>

            {/* Subtle Offline Mode toggle switch for stage demos & instant local DB routing */}
            <button
              type="button"
              role="switch"
              aria-checked={effectiveOffline}
              disabled={browserOffline || envOffline}
              onClick={() => setManualOffline((prev) => !prev)}
              title={
                browserOffline
                  ? 'Browser is currently offline — Local DB engine is active automatically'
                  : envOffline
                    ? 'AI_OFFLINE_MODE=true is enabled on the server'
                    : 'Toggle Offline Mode to route directly to the live local DB engine'
              }
              className={cn(
                'hover-pill inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-default',
                effectiveOffline
                  ? 'border-press/35 bg-press/10 text-press'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              <WifiOff className="size-3.5" />
              <span>{browserOffline ? 'Offline (Auto)' : 'Offline Mode'}</span>
              <span
                aria-hidden
                className={cn(
                  'relative inline-flex h-4 w-7 items-center rounded-full transition-colors',
                  effectiveOffline ? 'bg-press' : 'bg-muted-foreground/30',
                )}
              >
                <span
                  className={cn(
                    'inline-block size-3 rounded-full bg-white shadow-xs transition-transform',
                    effectiveOffline ? 'translate-x-3.5' : 'translate-x-0.5',
                  )}
                />
              </span>
            </button>
          </header>

          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {messages.map((entry, index) => {
              const isLatestAssistant =
                entry.role === 'assistant' && !entry.error && index === messages.length - 1 && justReplied;
              return (
                <div
                  key={entry.id}
                  className={cn('flex items-start gap-2.5', entry.role === 'user' ? 'flex-row-reverse' : 'flex-row')}
                >
                  {entry.role === 'user' ? (
                    <span
                      className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-rail text-[10px] font-semibold text-sidebar-foreground"
                      aria-hidden
                    >
                      YOU
                    </span>
                  ) : (
                    <AssistantMascot
                      size={30}
                      interactive={false}
                      mood={isLatestAssistant ? 'happy' : 'idle'}
                      className="mt-0.5"
                    />
                  )}
                  <div
                    className={cn(
                      'max-w-[84%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed',
                      entry.role === 'user'
                        ? 'bg-primary text-primary-foreground'
                        : entry.error
                          ? 'border border-destructive/30 bg-destructive/8 text-destructive'
                          : 'bg-muted',
                    )}
                  >
                    {entry.role === 'user' ? entry.text : <FormattedReply text={entry.text} />}

                    {entry.action && (
                      <ActionConfirmCard
                        action={entry.action}
                        state={actionStates[entry.id]}
                        onConfirm={() => confirmAction(entry.id, entry.action)}
                        onCancel={() => cancelAction(entry.id)}
                      />
                    )}

                    {entry.notice && <p className="mt-1.5 text-[11px] opacity-75">{entry.notice}</p>}

                    {entry.role === 'assistant' && entry.mode && !entry.error && (
                      <p className="mt-1.5 font-mono text-[10px] text-muted-foreground">
                        {entry.mode === 'gemini'
                          ? `Gemini · ${entry.model}`
                          : entry.mode === 'ollama'
                            ? `Local LLM · ${entry.model}`
                            : 'Offline Engine · Live DB'}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
            {pending && (
              <div className="flex items-center gap-2.5">
                <AssistantMascot size={30} interactive={false} mood="thinking" />
                <div className="flex items-center gap-2 rounded-lg bg-muted px-3.5 py-2 text-xs text-muted-foreground">
                  <span className="pulse-dot" /> Reading the workspace…
                </div>
              </div>
            )}
          </div>

          <div className="border-t px-4 py-3">
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {STARTERS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => send(starter)}
                  disabled={pending}
                  className="hover-pill cursor-pointer rounded-full border border-border bg-card px-2.5 py-1 text-[11px] text-muted-foreground hover:-translate-y-px hover:border-cobalt/40 hover:bg-cobalt/5 hover:text-cobalt disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {starter}
                </button>
              ))}
            </div>
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                send();
              }}
            >
              <Input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Ask Evie about events, attendees, budget — or draft an event / add a budget item"
                aria-label="Message the assistant"
                className="transition-colors hover:border-primary/40"
              />
              <Button type="submit" size="icon" disabled={pending || !input.trim()} aria-label="Send" className="group">
                <ArrowUp className="transition-transform duration-180 group-hover:-translate-y-0.5" />
              </Button>
            </form>
          </div>
        </section>

        <section>
          <div className="mb-3 flex items-end justify-between">
            <h2 className="text-lg">Needs attention</h2>
            <span className="text-xs text-muted-foreground">live operational priorities</span>
          </div>

          <ErrorNote error={recommendations.error} />

          {recommendations.loading && !recommendations.data ? (
            <PageLoading rows={2} />
          ) : (recommendations.data?.recommendations ?? []).length === 0 ? (
            <Empty
              title="All clear"
              body="Upcoming drafts, near-full rooms, and over-budget events will surface here."
            />
          ) : (
            <ul className="grid gap-3">
              {recommendations.data.recommendations.map(({ event, reason, score }) => (
                <li key={event.id}>
                  <article className="group hover-card rounded-lg border bg-card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm leading-snug font-semibold">
                        <Link to={`/app/events/${event.id}`} className="transition-colors hover:text-cobalt">
                          {event.title}
                        </Link>
                      </h3>
                      <Badge variant={event.status === 'live' ? 'rose' : 'primary'} className="hover-pill">
                        {event.status === 'live' ? 'live' : `priority ${score}`}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {dateShort(event.starts_at)} · {timeOnly(event.starts_at)} ·{' '}
                      {event.venue_name ?? 'venue TBD'}
                    </p>
                    <p className="mt-1.5 text-xs text-muted-foreground">{reason}</p>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="num text-xs text-muted-foreground">
                        {event.registered}/{event.capacity} seats
                      </span>
                      <Button asChild size="sm" variant="outline" className="group/btn hover-pill">
                        <Link to={`/app/events/${event.id}`}>
                          View event
                          <ArrowRight className="size-3.5 transition-transform duration-180 group-hover/btn:translate-x-0.5" />
                        </Link>
                      </Button>
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
