import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUp, Sparkles } from 'lucide-react';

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
  'Who is speaking on the agenda?',
  'Which events have a waitlist?',
  'Which invoices are unpaid?',
  'Where is the budget over plan?',
];

export default function AssistantPage() {
  const recommendations = useApi('/api/assistant/recommendations');
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: "Hi, I'm Evie! Ask me about the schedule, registrations, check-ins, budget or venues. I answer from your live data.",
    },
  ]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [justReplied, setJustReplied] = useState(false);
  const scrollRef = useRef(null);
  const happyTimerRef = useRef(null);

  useEffect(() => {
    return () => clearTimeout(happyTimerRef.current);
  }, []);

  const mascotMood = pending
    ? 'thinking'
    : justReplied
      ? 'happy'
      : input.trim().length > 0
        ? 'listening'
        : 'idle';

  const statusLine = pending
    ? 'Thinking through your live workspace…'
    : justReplied
      ? 'Fresh answer ready from your live rows!'
      : input.trim().length > 0
        ? 'Listening — press enter whenever you are ready'
        : 'Reads your live schedule, door desk, and budget';

  async function send(text) {
    const message = String(text ?? input).trim();
    if (!message || pending) return;

    const history = messages.map((entry) => ({ role: entry.role, text: entry.text }));
    setMessages((current) => [...current, { role: 'user', text: message }]);
    setInput('');
    setPending(true);
    setJustReplied(false);
    clearTimeout(happyTimerRef.current);

    try {
      const data = await api('/api/assistant/chat', { method: 'POST', body: { message, history } });
      setMessages((current) => [
        ...current,
        { role: 'assistant', text: data.reply, source: data.source, notice: data.notice },
      ]);
      setJustReplied(true);
      happyTimerRef.current = setTimeout(() => setJustReplied(false), 2600);
    } catch (err) {
      setMessages((current) => [...current, { role: 'assistant', text: err.message, error: true }]);
    } finally {
      setPending(false);
      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
      });
    }
  }

  return (
    <div className="reveal">
      <PageHeader
        title="Assistant"
        description="Meet Evie, your operations companion that reads your live workspace — plus events that need attention right now."
        meta={
          <>
            <span className="flex items-center gap-1.5">
              <Sparkles className="size-3.5" /> Answers from real rows, never invented ones
            </span>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <section className="flex min-h-[540px] flex-col overflow-hidden rounded-lg border bg-card transition-colors duration-200 hover:border-primary/25">
          <header className="flex items-center gap-3.5 border-b bg-paper-sunk/30 px-4 py-3.5">
            <AssistantMascot size={60} mood={mascotMood} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold">Evie · Ask the desk</h2>
                <Badge
                  variant={
                    pending
                      ? 'apricot'
                      : justReplied
                        ? 'press'
                        : recommendations.data?.geminiConfigured
                          ? 'primary'
                          : 'outline'
                  }
                  className="hover-pill"
                >
                  {pending
                    ? 'Thinking…'
                    : justReplied
                      ? 'Answered'
                      : recommendations.data?.geminiConfigured
                        ? 'Gemini live'
                        : 'Built-in engine'}
                </Badge>
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{statusLine}</p>
            </div>
          </header>

          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {messages.map((entry, index) => {
              const isLatestAssistant =
                entry.role === 'assistant' && !entry.error && index === messages.length - 1 && justReplied;
              return (
                <div
                  key={index}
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
                      'max-w-[80%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed',
                      entry.role === 'user'
                        ? 'bg-primary text-primary-foreground'
                        : entry.error
                          ? 'border border-destructive/30 bg-destructive/8 text-destructive'
                          : 'bg-muted',
                    )}
                  >
                    {entry.text}
                    {entry.notice && <p className="mt-1.5 text-[11px] opacity-70">{entry.notice}</p>}
                    {entry.source === 'local' && !entry.notice && (
                      <p className="mt-1.5 text-[11px] text-muted-foreground">
                        Built-in answer — add GEMINI_API_KEY for the model-backed version.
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
                placeholder="Ask Evie about the schedule, the door or the budget"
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
