import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUp, Sparkles } from 'lucide-react';

import { EvieMascot } from '@/components/evie-mascot.jsx';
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
  const statusQuery = useApi('/api/assistant/status');
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: isAdmin
        ? 'Hi, I am Evie! Ask me about the schedule, 3D seats picked, check-ins, waitlists, unpaid budgets, or venues. I answer directly from your live database.'
        : 'Hi, I am Evie! Ask me what is coming up, or open the recommendations beside this to find your next event.',
    },
  ]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [justReplied, setJustReplied] = useState(false);
  const [activeModel, setActiveModel] = useState(null);
  const scrollRef = useRef(null);
  const happyTimerRef = useRef(null);

  const resolvedBadge =
    activeModel ??
    (statusQuery.data?.mode === 'gemini' ? `Gemini · ${statusQuery.data.model}` : 'Offline · Live DB');

  useEffect(() => {
    return () => clearTimeout(happyTimerRef.current);
  }, []);

  const mascotMood = pending ? 'thinking' : justReplied ? 'happy' : 'idle';

  async function send(text) {
    const message = String(text ?? input).trim();
    if (!message || pending) return;

    const history = messages.map((entry) => ({ role: entry.role, text: entry.text }));
    setMessages((current) => [...current, { role: 'user', text: message }]);
    setInput('');
    setJustReplied(false);
    setPending(true);

    try {
      const data = await api('/api/assistant/chat', { method: 'POST', body: { message, history } });
      setMessages((current) => [
        ...current,
        { role: 'assistant', text: data.reply, source: data.source, model: data.model, notice: data.notice },
      ]);
      setActiveModel(data.source === 'gemini' ? `Gemini · ${data.model ?? 'live'}` : 'Offline · Live DB');
      clearTimeout(happyTimerRef.current);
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
        title="Evie · Studio Co-Director"
        description="Your live operations companion — answers from real schedules, door scans, budgets, and venues."
        meta={
          <>
            <span className="flex items-center gap-1.5">
              <Sparkles className="size-3.5 text-cobalt" /> Answers from real rows, never invented ones
            </span>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <section className="stage-card flex min-h-[540px] flex-col overflow-hidden rounded-xl">
          <header className="flex items-center justify-between gap-3 border-b bg-paper-sunk/40 px-5 py-3.5">
            <div className="flex items-center gap-3.5">
              <EvieMascot size={56} mood={mascotMood} />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold">Evie · Ask the desk</h2>
                  <Badge variant={pending ? 'apricot' : justReplied ? 'press' : 'primary'} className="hover-pill">
                    {pending ? 'Thinking…' : justReplied ? 'Ready' : 'Live data'}
                  </Badge>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Hover to say hi — or press <span className="num text-foreground/80">⌘K</span> from any screen to summon Evie.
                </p>
              </div>
            </div>
            <Badge variant="outline" className="hover-pill hidden sm:inline-flex">
              {resolvedBadge}
            </Badge>
          </header>

          <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            {messages.map((entry, index) => (
              <div
                key={index}
                className={cn('flex items-start gap-3', entry.role === 'user' ? 'flex-row-reverse' : 'flex-row')}
              >
                {entry.role === 'user' ? (
                  <span
                    className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-[10px] font-semibold text-foreground"
                    aria-hidden
                  >
                    YOU
                  </span>
                ) : (
                  <EvieMascot
                    size={30}
                    mood={index === messages.length - 1 ? mascotMood : 'idle'}
                    interactive={false}
                    className="mt-0.5"
                  />
                )}
                <div
                  className={cn(
                    'max-w-[80%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed transition-colors duration-150',
                    entry.role === 'user'
                      ? 'bg-primary font-medium text-primary-foreground'
                      : entry.error
                        ? 'border border-destructive/30 bg-destructive/10 text-destructive'
                        : 'border border-border bg-secondary/55 text-foreground',
                  )}
                >
                  {entry.text}
                  {entry.notice && <p className="mt-1.5 text-[11px] opacity-75">{entry.notice}</p>}
                </div>
              </div>
            ))}
            {pending && (
              <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
                <EvieMascot size={26} mood="thinking" interactive={false} />
                <span>Evie is reading the workspace…</span>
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
                  className="hover-pill rounded-full border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-cobalt/8 hover:text-cobalt disabled:opacity-50"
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
                  <article className="hover-card group rounded-lg border bg-card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm leading-snug font-semibold">
                        <Link to={`/app/events/${event.id}`} className="transition-colors hover:text-cobalt">
                          {event.title}
                        </Link>
                      </h3>
                      <Badge variant="primary" className="hover-pill" title={`Recommendation score: ${score}`}>
                        {score}
                      </Badge>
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
                      <Button asChild size="sm" variant="outline" className="group/btn">
                        <Link to={`/app/events/${event.id}`}>
                          View event
                          <ArrowRight className="size-3.5 transition-transform duration-200 group-hover/btn:translate-x-0.5" />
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
