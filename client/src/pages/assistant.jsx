import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp, Sparkles } from 'lucide-react';

import { Empty, ErrorNote, PageHeader, PageLoading } from '@/components/shared.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { dateShort, timeOnly } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { isOrganizer, useAuth } from '@/lib/session';
import { cn } from '@/lib/utils';

const STARTERS = [
  'What is next on the calendar?',
  'How is turnout looking?',
  'Where is the budget over plan?',
  'Which event is filling fastest?',
];

export default function AssistantPage() {
  const { user } = useAuth();
  const isAdmin = isOrganizer(user);

  const recommendations = useApi('/api/assistant/recommendations');
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: isAdmin
        ? 'Ask me about the schedule, registrations, check-ins, budget or venues. I answer from your live data.'
        : 'Ask me what is coming up, or open the recommendations beside this to find your next event.',
    },
  ]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const scrollRef = useRef(null);

  async function send(text) {
    const message = String(text ?? input).trim();
    if (!message || pending) return;

    const history = messages.map((entry) => ({ role: entry.role, text: entry.text }));
    setMessages((current) => [...current, { role: 'user', text: message }]);
    setInput('');
    setPending(true);

    try {
      const data = await api('/api/assistant/chat', { method: 'POST', body: { message, history } });
      setMessages((current) => [
        ...current,
        { role: 'assistant', text: data.reply, source: data.source, notice: data.notice },
      ]);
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
        description="A desk assistant that reads your live workspace — plus events picked from what you have already attended."
        meta={
          <>
            <span className="flex items-center gap-1.5">
              <Sparkles className="size-3.5" /> Answers from real rows, never invented ones
            </span>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <section className="flex min-h-[520px] flex-col overflow-hidden rounded-lg border bg-card">
          <header className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-sm font-semibold">Ask the desk</h2>
            <Badge variant="outline">Gemini when configured</Badge>
          </header>

          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {messages.map((entry, index) => (
              <div
                key={index}
                className={cn('flex gap-3', entry.role === 'user' ? 'flex-row-reverse' : 'flex-row')}
              >
                <span
                  className={cn(
                    'mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-[10px] font-semibold',
                    entry.role === 'user' ? 'bg-rail text-sidebar-foreground' : 'bg-rose text-rail',
                  )}
                  aria-hidden
                >
                  {entry.role === 'user' ? 'YOU' : 'AI'}
                </span>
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
            ))}
            {pending && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="pulse-dot" /> Reading the workspace…
              </div>
            )}
          </div>

          <div className="border-t px-4 py-3">
            <div className="mb-2 flex flex-wrap gap-1.5">
              {STARTERS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => send(starter)}
                  disabled={pending}
                  className="rounded-full border px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-cobalt hover:text-cobalt disabled:opacity-50"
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
                placeholder="Ask about the schedule, the door or the budget"
                aria-label="Message the assistant"
              />
              <Button type="submit" size="icon" disabled={pending || !input.trim()} aria-label="Send">
                <ArrowUp />
              </Button>
            </form>
          </div>
        </section>

        <section>
          <div className="mb-3 flex items-end justify-between">
            <h2 className="text-lg">Picked for you</h2>
            {recommendations.data?.hasHistory ? (
              <span className="text-xs text-muted-foreground">from your history</span>
            ) : (
              <span className="text-xs text-muted-foreground">new here — these are open now</span>
            )}
          </div>

          <ErrorNote error={recommendations.error} />

          {recommendations.loading && !recommendations.data ? (
            <PageLoading rows={2} />
          ) : (recommendations.data?.recommendations ?? []).length === 0 ? (
            <Empty
              title="Nothing to suggest"
              body="Once events are published, the ones that fit your history show up here."
            />
          ) : (
            <ul className="grid gap-3">
              {recommendations.data.recommendations.map(({ event, reason, score }) => (
                <li key={event.id}>
                  <article className="rounded-lg border bg-card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm leading-snug font-semibold">
                        <Link to={`/app/events/${event.id}`} className="hover:text-cobalt">
                          {event.title}
                        </Link>
                      </h3>
                      <Badge variant="primary">{score}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {dateShort(event.starts_at)} · {timeOnly(event.starts_at)} ·{' '}
                      {event.venue_name ?? 'venue TBD'}
                    </p>
                    <p className="mt-1.5 text-xs text-muted-foreground">Why: {reason}.</p>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="num text-xs text-muted-foreground">
                        {event.registered}/{event.capacity} seats
                      </span>
                      <Button asChild size="sm" variant="outline">
                        <Link to={`/app/events/${event.id}`}>View event</Link>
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
