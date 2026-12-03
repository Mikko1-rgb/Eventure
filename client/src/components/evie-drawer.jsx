import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUp, ArrowUpRight, Sparkles, X } from 'lucide-react';

import { EvieMascot } from '@/components/evie-mascot.jsx';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

function getPageContext(pathname) {
  if (/^\/app\/events\/[^/]+/.test(pathname)) {
    return {
      label: 'Event Detail',
      prompts: [
        'Check this event’s readiness and turnout',
        'Review budget variance across events',
        'Which events are nearly full right now?',
      ],
    };
  }
  if (pathname.startsWith('/app/events')) {
    return {
      label: 'Events',
      prompts: [
        'Which event is filling fastest?',
        'What is next on the calendar?',
        'Where is the budget over plan?',
      ],
    };
  }
  if (pathname.startsWith('/app/venues')) {
    return {
      label: 'Venues',
      prompts: [
        'Compare venue capacities',
        'Which venues are hosting upcoming events?',
        'What is next on the calendar?',
      ],
    };
  }
  if (pathname.startsWith('/app/attendees')) {
    return {
      label: 'Attendees',
      prompts: [
        'How is check-in turnout looking?',
        'What is our cost per registered guest?',
        'Which event is filling fastest?',
      ],
    };
  }
  if (pathname.startsWith('/app/desk')) {
    return {
      label: 'Door Desk',
      prompts: [
        'How is door turnout looking right now?',
        'What is running next on the calendar?',
        'How many registrations are checked in?',
      ],
    };
  }
  if (pathname.startsWith('/app/reports')) {
    return {
      label: 'Reports',
      prompts: [
        'Where is the budget over plan?',
        'What is our cost per guest?',
        'Summarize overall turnout across events',
      ],
    };
  }
  return {
    label: 'Studio Overview',
    prompts: [
      'Summarize event health right now',
      'Which events are nearly full?',
      'Where is the budget over plan?',
    ],
  };
}

export function EvieDrawer({ open, onOpenChange }) {
  const { pathname } = useLocation();
  const context = useMemo(() => getPageContext(pathname), [pathname]);
  const isAssistantRoute = pathname.startsWith('/app/assistant');

  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'Hey — I’m Evie, your Backstage Co-Director. Ask anything about live turnout, budgets, schedules, or venues.',
    },
  ]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [justReplied, setJustReplied] = useState(false);
  const [fabHovered, setFabHovered] = useState(false);
  const [lastEngine, setLastEngine] = useState('Offline · Live DB');

  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const happyTimerRef = useRef(null);

  useEffect(() => {
    return () => clearTimeout(happyTimerRef.current);
  }, []);

  // Probe assistant mode once drawer opens so the status badge is accurate immediately
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    api('/api/assistant/status')
      .then((res) => {
        if (cancelled) return;
        setLastEngine(res?.mode === 'gemini' ? `Gemini · ${res.model}` : 'Offline · Live DB');
      })
      .catch(() => {
        if (!cancelled) setLastEngine('Offline · Live DB');
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Global Cmd/Ctrl+K toggle, Escape close, and programmatic `evie:open` trigger.
  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onOpenChange(!open);
      } else if (event.key === 'Escape' && open) {
        onOpenChange(false);
      }
    };
    const onEvieOpen = (event) => {
      onOpenChange(true);
      const nextPrompt = event?.detail?.prompt;
      if (typeof nextPrompt === 'string' && nextPrompt.trim()) {
        setInput(nextPrompt.trim());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('evie:open', onEvieOpen);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('evie:open', onEvieOpen);
    };
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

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
      setLastEngine(data.source === 'gemini' ? `Gemini · ${data.model ?? 'live'}` : 'Offline · Live DB');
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
    <>
      {/* Ambient floating Evie dock pill in bottom-right */}
      {!open && !isAssistantRoute && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          onMouseEnter={() => setFabHovered(true)}
          onMouseLeave={() => setFabHovered(false)}
          className="glass-dock hover-card group fixed right-5 bottom-20 z-40 flex items-center gap-2.5 rounded-full border py-1.5 pr-3.5 pl-2 shadow-[0_14px_34px_-14px_rgba(23,22,27,0.22)] lg:bottom-6"
          aria-label="Open Evie AI Co-Director (Ctrl+K)"
        >
          <EvieMascot size={34} mood={fabHovered ? 'happy' : pending ? 'thinking' : 'idle'} interactive={false} />
          <span className="text-left leading-tight">
            <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              Ask Evie
              <span className="pulse-dot-teal" aria-hidden />
            </span>
            <span className="block text-[10px] text-muted-foreground">{context.label}</span>
          </span>
          <kbd className="num ml-1 hidden rounded border border-border bg-secondary/80 px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline-block">
            ⌘K
          </kbd>
        </button>
      )}

      {/* Non-blocking right Command Drawer */}
      {open && (
        <aside
          role="dialog"
          aria-label="Evie AI Co-Director"
          className="glass-dock animate-drawer-in fixed inset-y-3 right-3 z-50 flex w-[calc(100%-1.5rem)] max-w-[420px] flex-col overflow-hidden rounded-2xl border shadow-[0_24px_64px_-22px_rgba(23,22,27,0.3)]"
        >
          <header className="flex items-center justify-between gap-2 border-b bg-card/85 px-4 py-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <EvieMascot size={44} mood={mascotMood} />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="truncate text-sm font-semibold">Evie · Co-Director</h2>
                  <Badge variant={pending ? 'apricot' : 'primary'} className="text-[10px]">
                    {pending ? 'Thinking…' : lastEngine ?? context.label}
                  </Badge>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  Reading live data for {context.label}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground hover:text-cobalt">
                <Link to="/app/assistant" onClick={() => onOpenChange(false)} title="Open full Assistant page">
                  Expand <ArrowUpRight className="size-3.5" />
                </Link>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 text-muted-foreground hover:text-foreground"
                onClick={() => onOpenChange(false)}
                aria-label="Close Evie drawer"
              >
                <X className="size-4" />
              </Button>
            </div>
          </header>

          {/* Context-aware 1-click prompt chips */}
          <div className="border-b bg-card/45 px-4 py-2.5">
            <div className="mb-1.5 flex items-center gap-1.5 text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
              <Sparkles className="size-3 text-cobalt" /> Suggested for {context.label}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {context.prompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => send(prompt)}
                  disabled={pending}
                  className="hover-pill rounded-full border border-border bg-secondary/70 px-2.5 py-1 text-left text-[11px] text-foreground/85 hover:bg-cobalt/12 hover:text-cobalt disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          {/* Message stream */}
          <div ref={scrollRef} className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
            {messages.map((entry, index) => (
              <div
                key={index}
                className={cn('flex items-start gap-2.5', entry.role === 'user' ? 'flex-row-reverse' : 'flex-row')}
              >
                {entry.role === 'user' ? (
                  <span
                    className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-[9px] font-semibold text-foreground"
                    aria-hidden
                  >
                    YOU
                  </span>
                ) : (
                  <EvieMascot
                    size={26}
                    mood={index === messages.length - 1 ? mascotMood : 'idle'}
                    interactive={false}
                    className="mt-0.5"
                  />
                )}
                <div
                  className={cn(
                    'max-w-[82%] rounded-xl px-3 py-2 text-[13px] leading-relaxed',
                    entry.role === 'user'
                      ? 'bg-primary font-medium text-primary-foreground'
                      : entry.error
                        ? 'border border-destructive/30 bg-destructive/10 text-destructive'
                        : 'border border-border bg-card/90 text-foreground',
                  )}
                >
                  {entry.text}
                  {entry.notice && <p className="mt-1.5 text-[10px] text-muted-foreground">{entry.notice}</p>}
                </div>
              </div>
            ))}
            {pending && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <EvieMascot size={24} mood="thinking" interactive={false} />
                <span>Evie is checking live rows…</span>
              </div>
            )}
          </div>

          {/* Input composer */}
          <form
            className="flex items-center gap-2 border-t bg-card/85 px-3.5 py-3"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <Input
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={`Ask about ${context.label.toLowerCase()}…`}
              aria-label="Ask Evie"
              className="h-9 bg-secondary/50 text-sm"
            />
            <Button type="submit" size="icon" className="size-9 shrink-0" disabled={pending || !input.trim()} aria-label="Send">
              <ArrowUp className="size-4" />
            </Button>
          </form>
        </aside>
      )}
    </>
  );
}
