import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  QrCode,
  Sparkles,
  Ticket,
} from 'lucide-react';
import { toast } from 'sonner';

import { Wordmark } from '@/components/app-shell.jsx';
import { EvieMascot } from '@/components/evie-mascot.jsx';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { range, statusLabel, statusTone, stubDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/session';

const DEMO = { email: 'organizer@gather.test', password: 'password123' };

function LiveShowPass({ event }) {
  const title = event?.title ?? 'Studio Ready';
  const venue = [event?.venue_name, event?.venue_city].filter(Boolean).join(' · ') || 'Backstage Operations Desk';
  const capacity = event?.capacity ?? 0;
  const registered = event?.registered ?? 0;
  const fill = capacity > 0 ? Math.min(100, Math.round((registered / capacity) * 100)) : 0;
  const isLive = event?.status === 'live';
  const dateStamp = event?.starts_at ? stubDate(event.starts_at) : { day: '00', month: 'LIVE' };

  return (
    <div className="relative mx-auto w-full max-w-[29rem]">
      {/* Subtle warm cobalt + rose paper spotlight halo */}
      <div
        className="pointer-events-none absolute -inset-6 rounded-3xl opacity-85 blur-2xl"
        style={{
          background:
            'radial-gradient(circle at 26% 24%, rgba(43, 63, 224, 0.12), transparent 62%), radial-gradient(circle at 82% 78%, rgba(245, 64, 110, 0.10), transparent 58%)',
        }}
        aria-hidden
      />

      {/* Floating Digital Event Pass */}
      <article className="stage-card ticket-stub group relative overflow-hidden rounded-2xl border-rule-strong/80 bg-card shadow-[0_24px_56px_-26px_rgba(23,22,27,0.22)]">
        <div className="h-1 w-full bg-gradient-to-r from-cobalt via-cobalt/75 to-rose/80" />

        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <Badge variant={isLive ? 'rose' : statusTone[event?.status] ?? 'primary'} className="text-[11px]">
                {isLive && <span className="pulse-dot mr-0.5" aria-hidden />}
                {event ? statusLabel[event.status] ?? event.status : 'Live Desk'}
              </Badge>
              {event?.category && (
                <Badge variant="outline" className="text-[11px] capitalize">
                  {event.category}
                </Badge>
              )}
            </div>
            <div className="text-right leading-none">
              <span className="num font-display text-2xl font-semibold text-foreground">{dateStamp.day}</span>
              <span className="num ml-1.5 text-[10px] tracking-[0.18em] text-muted-foreground">{dateStamp.month}</span>
            </div>
          </div>

          <h2 className="mt-5 font-display text-2xl leading-tight font-semibold text-foreground">{title}</h2>
          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin className="size-3.5 shrink-0 text-cobalt" />
            <span className="truncate">{venue}</span>
          </p>

          {event?.starts_at && (
            <p className="num mt-1 text-[11px] text-muted-foreground/85">{range(event.starts_at, event.ends_at)}</p>
          )}

          <div className="mt-5">
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-muted-foreground">Live room capacity</span>
              <span className="num font-medium text-foreground">
                {event ? `${registered}/${capacity} · ${fill}%` : 'Synced via SSE'}
              </span>
            </div>
            <Progress value={event ? fill : 68} tone={isLive ? 'rose' : 'primary'} className="mt-2" />
          </div>
        </div>

        {/* Perforated ticket divider */}
        <div className="ticket-perf relative mx-4" aria-hidden>
          <span className="ticket-notch ticket-notch-left" />
          <span className="ticket-notch ticket-notch-right" />
        </div>

        <div className="flex items-center justify-between gap-3 bg-paper-sunk/40 px-5 py-3.5 sm:px-6">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Ticket className="size-3.5 text-cobalt" />
            <span className="num tracking-wider text-foreground/85">PASS · ADMIT ONE</span>
          </div>
          <span className="num text-[11px] text-cobalt">REALTIME · SSE</span>
        </div>
      </article>

      {/* Evie greeting companion chip anchored smoothly below pass */}
      <div className="glass-dock mt-4 flex items-center gap-3 rounded-xl border px-3.5 py-2.5 shadow-[0_12px_28px_-16px_rgba(23,22,27,0.18)]">
        <EvieMascot size={46} mood="idle" />
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground">Evie · Backstage Co-Director</p>
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
            “Hover me to say hi! Once inside, press <span className="num text-foreground/85">⌘K</span> for instant event health.”
          </p>
        </div>
      </div>
    </div>
  );
}

export default function SignInPage() {
  const navigate = useNavigate();
  const { user, setUser } = useAuth();
  const [params] = useSearchParams();

  // Only same-site paths are accepted so ?next= cannot redirect off-origin.
  const requested = params.get('next');
  const next = requested && requested.startsWith('/') && !requested.startsWith('//') ? requested : null;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const setup = useApi('/api/auth/setup');
  const showcase = useApi('/api/public/events');
  const canRegister = Boolean(setup.data?.open);
  const featuredEvent = showcase.data?.events?.[0] ?? null;

  if (user) return <Navigate to={next ?? '/app'} replace />;

  async function submitLogin(event) {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError('Enter both your email and password.');
      return;
    }
    setPending(true);
    setError('');
    try {
      const { user: signedIn } = await api('/api/auth/login', {
        method: 'POST',
        body: { email: email.trim(), password },
      });
      setUser(signedIn);
      toast.success(`Welcome back, ${signedIn.full_name}`);
      navigate(next ?? '/app', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  async function submitRegister(event) {
    event.preventDefault();
    if (!fullName.trim() || !email.trim() || password.length < 8) {
      setError('Enter your name, email, and a password of at least 8 characters.');
      return;
    }
    setPending(true);
    setError('');
    try {
      const { user: signedIn } = await api('/api/auth/register', {
        method: 'POST',
        body: { fullName: fullName.trim(), email: email.trim(), password },
      });
      setUser(signedIn);
      toast.success(`Welcome to Eventure, ${signedIn.full_name}`);
      navigate(next ?? '/app', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  function fillDemo() {
    setEmail(DEMO.email);
    setPassword(DEMO.password);
    setError('');
  }

  const passwordToggle = (
    <button
      type="button"
      onClick={() => setShowPassword((current) => !current)}
      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
      aria-label={showPassword ? 'Hide password' : 'Show password'}
    >
      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  );

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.22fr_1fr]">
      {/* Left Studio Visual Showcase (~55%) */}
      <section className="relative flex flex-col justify-between overflow-hidden border-b border-border bg-paper-sunk/55 px-6 py-8 sm:px-10 lg:border-r lg:border-b-0 lg:px-12 lg:py-10">
        {/* Top brand & return link */}
        <div className="flex items-center justify-between gap-4">
          <Wordmark to="/" />
          <Link
            to="/"
            className="group inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-cobalt"
          >
            <ArrowLeft className="size-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
            Public showcase
          </Link>
        </div>

        {/* Centerpiece pass + headline */}
        <div className="my-10 grid gap-8 lg:my-auto lg:py-8">
          <LiveShowPass event={featuredEvent} />

          <div className="mx-auto w-full max-w-[29rem]">
            <h1 className="font-display text-[clamp(1.75rem,3vw,2.45rem)] leading-[1.06] font-semibold text-foreground">
              Every room, pass, and cue—in one calm studio.
            </h1>

            <div className="mt-5 flex flex-wrap gap-2">
              {[
                [Activity, 'Live Interactive Analytics'],
                [QrCode, 'Zero-Friction Door Desk'],
                [Sparkles, 'Evie AI Co-Director'],
              ].map(([Icon, label]) => (
                <span
                  key={label}
                  className="hover-pill inline-flex items-center gap-1.5 rounded-full border border-border bg-card/75 px-3 py-1.5 text-xs text-foreground/85"
                >
                  <Icon className="size-3.5 text-cobalt" />
                  {label}
                </span>
              ))}
            </div>
          </div>
        </div>

        <p className="num text-[11px] text-muted-foreground/70">
          EVENTURE BACKSTAGE STUDIO · BUILT FOR LIVE OPERATIONS
        </p>
      </section>

      {/* Right Entry Panel (~45%) */}
      <section className="flex items-center justify-center px-6 py-12 sm:px-10 lg:px-14">
        <div className="reveal w-full max-w-[25rem]">
          <div className="mb-7">
            <p className="num text-[11px] tracking-[0.16em] text-cobalt uppercase">Organizer Entry</p>
            <h2 className="mt-1.5 font-display text-3xl leading-tight font-semibold text-foreground">
              Sign in to Studio
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Team accounts run the desk. Guests RSVP directly from an invitation link with zero signup required.
            </p>
          </div>

          {canRegister ? (
            <Tabs defaultValue="login" onValueChange={() => setError('')}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="login">Sign in</TabsTrigger>
                <TabsTrigger value="signup">Create organizer</TabsTrigger>
              </TabsList>

              <TabsContent value="login" className="mt-6">
                <form className="grid gap-4" onSubmit={submitLogin} noValidate>
                  <div className="grid gap-1.5">
                    <Label htmlFor="login-email">Email</Label>
                    <Input
                      id="login-email"
                      name="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="organizer@gather.test"
                      autoComplete="email"
                      className="h-10 bg-card/65"
                      required
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="login-password">Password</Label>
                    <div className="relative">
                      <Input
                        id="login-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="current-password"
                        className="h-10 bg-card/65 pr-10"
                        required
                      />
                      {passwordToggle}
                    </div>
                  </div>
                  <Button type="submit" size="lg" className="group mt-1 h-10" disabled={pending}>
                    {pending ? (
                      <>
                        <Loader2 className="size-4 animate-spin" /> Opening studio…
                      </>
                    ) : (
                      <>
                        Enter Studio Desk
                        <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                      </>
                    )}
                  </Button>
                </form>
              </TabsContent>

              <TabsContent value="signup" className="mt-6">
                <form className="grid gap-4" onSubmit={submitRegister} noValidate>
                  <div className="grid gap-1.5">
                    <Label htmlFor="signup-name">Full name</Label>
                    <Input
                      id="signup-name"
                      name="fullName"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      autoComplete="name"
                      className="h-10 bg-card/65"
                      required
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="signup-email">Email</Label>
                    <Input
                      id="signup-email"
                      name="email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      className="h-10 bg-card/65"
                      required
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="signup-password">Password</Label>
                    <div className="relative">
                      <Input
                        id="signup-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="new-password"
                        minLength={8}
                        className="h-10 bg-card/65 pr-10"
                        required
                      />
                      {passwordToggle}
                    </div>
                    <p className="text-xs text-muted-foreground">At least 8 characters.</p>
                  </div>
                  <Button type="submit" size="lg" className="group mt-1 h-10" disabled={pending}>
                    {pending ? (
                      <>
                        <Loader2 className="size-4 animate-spin" /> Creating workspace…
                      </>
                    ) : (
                      <>
                        Create Organizer Account
                        <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                      </>
                    )}
                  </Button>
                </form>
              </TabsContent>
            </Tabs>
          ) : (
            <form className="grid gap-4" onSubmit={submitLogin} noValidate>
              <div className="grid gap-1.5">
                <Label htmlFor="login-email">Email</Label>
                <Input
                  id="login-email"
                  name="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="organizer@gather.test"
                  autoComplete="email"
                  className="h-10 bg-card/65"
                  required
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="login-password">Password</Label>
                <div className="relative">
                  <Input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    className="h-10 bg-card/65 pr-10"
                    required
                  />
                  {passwordToggle}
                </div>
              </div>
              <Button type="submit" size="lg" className="group mt-1 h-10" disabled={pending}>
                {pending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Opening studio…
                  </>
                ) : (
                  <>
                    Enter Studio Desk
                    <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </>
                )}
              </Button>
            </form>
          )}

          {error && (
            <Alert variant="destructive" className="mt-4">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {/* Subtle, unobtrusive 1-click Demo Fill */}
          <div className="mt-6 border-t border-border pt-5">
            <button
              type="button"
              onClick={fillDemo}
              className="hover-pill flex w-full items-center justify-between gap-3 rounded-lg border border-dashed border-rule-strong/75 bg-card/45 px-3.5 py-2.5 text-left text-xs text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
            >
              <span className="min-w-0">
                <span className="block font-medium text-foreground/90">1-click Demo Fill · Organizer</span>
                <span className="num mt-0.5 block truncate text-[11px] text-muted-foreground">
                  {DEMO.email}
                </span>
              </span>
              <span className="shrink-0 rounded-full border border-cobalt/30 bg-cobalt/10 px-2 py-0.5 text-[10px] font-medium text-cobalt">
                Fill
              </span>
            </button>

            {!canRegister && (
              <p className="mt-3 text-xs text-muted-foreground">
                Workspace signup is closed. Ask an organizer to add your account from the Team page.
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
