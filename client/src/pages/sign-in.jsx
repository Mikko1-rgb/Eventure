import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CalendarDays, QrCode, Wallet } from 'lucide-react';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useAuth } from '@/lib/session';

const DEMO_PRESETS = {
  'demo@eventure.app': { email: 'demo@eventure.app', password: 'Eventure2026!' },
  'organizer@gather.test': { email: 'organizer@gather.test', password: 'password123' },
};

function StubStack() {
  return (
    <div className="relative mt-10 h-[300px] select-none" aria-hidden>
      <div className="absolute top-14 left-1 w-[78%] rotate-[-7deg] rounded-lg border border-white/10 bg-[#232129] p-4">
        <div className="flex items-center justify-between text-[10px] tracking-[0.14em] text-white/40">
          <span>MANILA BAY SESSIONS</span>
          <span>VOL. 03</span>
        </div>
        <div className="mt-6 font-display text-2xl leading-none text-white/85">SAT · 19:00</div>
        <div className="mt-2 text-xs text-white/40">Manila Bay Pavilion, Pasay</div>
      </div>

      <div className="absolute top-2 right-0 w-[70%] rotate-[6deg] rounded-lg bg-rose p-4 text-rail shadow-[0_18px_40px_-18px_rgba(0,0,0,0.7)]">
        <div className="flex items-center justify-between text-[10px] tracking-[0.14em] opacity-70">
          <span>SUGBO RISO INTENSIVE</span>
          <span>24 SEATS</span>
        </div>
        <div className="mt-6 font-display text-2xl leading-none">FRI · 10:00</div>
        <div className="mt-2 text-xs opacity-70">Sugbo Design Lab, Cebu</div>
        <div className="mt-4 border-t border-dashed border-rail/40 pt-2 font-mono text-[11px]">EVT-8KQ2M7XD</div>
      </div>

      <div className="absolute bottom-0 left-8 w-[72%] rotate-[1.5deg] rounded-lg border border-[#34313c] bg-[#f7f4ec] p-4 text-rail shadow-[0_20px_50px_-22px_rgba(0,0,0,0.8)]">
        <div className="flex items-center justify-between text-[10px] tracking-[0.14em] text-rail/50">
          <span>TUNOG AT TANGHALAN</span>
          <span>DAY 1</span>
        </div>
        <div className="mt-5 font-display text-2xl leading-none">TUE · 09:00</div>
        <div className="mt-2 text-xs text-rail/50">Whitespace Manila, Makati</div>
        <div className="mt-4 flex items-center justify-between border-t border-dashed border-rail/25 pt-2">
          <span className="font-mono text-[11px]">EVT-3FRJ9WKT</span>
          <span className="font-mono text-[11px] text-rail/50">ADMIT ONE</span>
        </div>
      </div>
    </div>
  );
}

export default function SignInPage() {
  const navigate = useNavigate();
  const { user, setUser } = useAuth();
  const [params] = useSearchParams();

  // Only same-site paths are accepted, so ?next= cannot bounce the reader to
  // another origin after signing in.
  const requested = params.get('next');
  const next = requested && requested.startsWith('/') && !requested.startsWith('//') ? requested : null;

  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const setup = useApi('/api/auth/setup');
  const canRegister = Boolean(setup.data?.open);
  const demoAccount = setup.data?.demoEmail ? DEMO_PRESETS[setup.data.demoEmail] : null;
  const hasDemoAccount = Boolean(demoAccount);

  if (user) return <Navigate to={next ?? '/app'} replace />;

  async function submit(event, path) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      const body = Object.fromEntries(new FormData(event.currentTarget));
      const { user: signedIn } = await api(path, { method: 'POST', body });
      setUser(signedIn);
      toast.success(
        path.endsWith('register') ? `Welcome, ${signedIn.full_name}` : `Signed in as ${signedIn.full_name}`,
      );
      navigate(next ?? '/app', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  function fillDemo() {
    const form = document.getElementById('login-form');
    if (!form || !demoAccount) return;
    form.elements.email.value = demoAccount.email;
    form.elements.password.value = demoAccount.password;
    form.elements.email.focus();
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-rail px-12 py-10 lg:flex">
        <div className="flex items-center gap-3">
          <span className="relative grid size-9 place-items-center rounded-[5px] bg-rose" aria-hidden>
            <span className="absolute inset-x-1.5 top-[15px] border-t border-dashed border-rail/70" />
            <span className="absolute inset-y-1.5 left-1/2 border-l border-dashed border-rail/70" />
          </span>
          <span className="font-display text-lg font-semibold text-sidebar-foreground">Eventure</span>
        </div>

        <div className="max-w-[30rem]">
          <h1 className="font-display text-[clamp(2.2rem,3.4vw,3rem)] leading-[1.02] font-semibold text-sidebar-foreground">
            The room only works if the desk does.
          </h1>
          <p className="mt-4 max-w-[42ch] text-[0.95rem] leading-relaxed text-sidebar-foreground/60">
            Eventure keeps the schedule, the guest list, the door and the budget in one place — and the numbers move
            while people walk in.
          </p>

          <ul className="mt-7 grid gap-2.5 text-sm text-sidebar-foreground/75">
            <li className="flex items-center gap-2.5">
              <CalendarDays className="size-4 text-rose" /> Agenda, rooms and speakers in one timeline
            </li>
            <li className="flex items-center gap-2.5">
              <QrCode className="size-4 text-rose" /> QR check-in that updates the dashboard as it scans
            </li>
            <li className="flex items-center gap-2.5">
              <Wallet className="size-4 text-rose" /> Budget lines reconciled against what was actually spent
            </li>
          </ul>

          <StubStack />
        </div>

        <p className="text-xs text-sidebar-foreground/35">
          Built for the people who arrive first and leave last.
        </p>
      </section>

      <section className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-[26rem]">
          <div className="mb-7 lg:hidden">
            <span className="font-display text-xl font-semibold">Eventure</span>
            <span className="mt-1 block text-xs tracking-[0.12em] text-muted-foreground">EVENT OPERATIONS</span>
          </div>

          <h2 className="font-display text-2xl leading-tight font-semibold">Sign in to the desk</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Organizer accounts are for the event team. Guests RSVP from an invitation link without creating an account.
          </p>

          {canRegister ? (
            <Tabs defaultValue="login" className="mt-6">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="login">Sign in</TabsTrigger>
                <TabsTrigger value="signup">Create organizer account</TabsTrigger>
              </TabsList>

              <TabsContent value="login" className="mt-5">
                <form id="login-form" className="grid gap-4" onSubmit={(event) => submit(event, '/api/auth/login')}>
                  <div className="grid gap-1.5">
                    <Label htmlFor="login-email">Email</Label>
                    <Input id="login-email" name="email" type="email" autoComplete="email" required />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="login-password">Password</Label>
                    <Input
                      id="login-password"
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      required
                    />
                  </div>
                  <Button type="submit" size="lg" disabled={pending}>
                    {pending ? 'Signing in…' : 'Sign in'}
                  </Button>
                </form>

                {hasDemoAccount && (
                  <button
                    type="button"
                    onClick={fillDemo}
                    className="mt-4 w-full rounded-md border border-dashed border-rule-strong px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:border-cobalt hover:text-cobalt"
                  >
                    Demo account · <span className="font-medium">{demoAccount.email}</span> / {demoAccount.password} — click to fill
                  </button>
                )}
              </TabsContent>

              <TabsContent value="signup" className="mt-5">
                <form className="grid gap-4" onSubmit={(event) => submit(event, '/api/auth/register')}>
                  <div className="grid gap-1.5">
                    <Label htmlFor="signup-name">Full name</Label>
                    <Input id="signup-name" name="fullName" autoComplete="name" required />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="signup-email">Email</Label>
                    <Input id="signup-email" name="email" type="email" autoComplete="email" required />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="signup-password">Password</Label>
                    <Input
                      id="signup-password"
                      name="password"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                    <p className="text-xs text-muted-foreground">At least 8 characters.</p>
                  </div>
                  <Button type="submit" size="lg" disabled={pending}>
                    {pending ? 'Creating…' : 'Create organizer account'}
                  </Button>
                </form>
              </TabsContent>
            </Tabs>
          ) : (
            <div className="mt-6">
              <form id="login-form" className="grid gap-4" onSubmit={(event) => submit(event, '/api/auth/login')}>
                <div className="grid gap-1.5">
                  <Label htmlFor="login-email">Email</Label>
                  <Input id="login-email" name="email" type="email" autoComplete="email" required />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="login-password">Password</Label>
                  <Input
                    id="login-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    required
                  />
                </div>
                <Button type="submit" size="lg" disabled={pending}>
                  {pending ? 'Signing in…' : 'Sign in'}
                </Button>
              </form>

              {hasDemoAccount && (
                <button
                  type="button"
                  onClick={fillDemo}
                  className="mt-4 w-full rounded-md border border-dashed border-rule-strong px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:border-cobalt hover:text-cobalt"
                >
                  Demo account · <span className="font-medium">{demoAccount.email}</span> / {demoAccount.password} — click to fill
                </button>
              )}

              <p className="mt-4 text-xs text-muted-foreground">
                Public signup is closed. Ask an organizer to add your account from the Team page.
              </p>
            </div>
          )}

          <div className="mt-6 border-t pt-4">
            <Link
              to="/discover"
              className="group inline-flex items-center gap-1.5 text-xs font-medium text-cobalt hover:underline"
            >
              Looking for an event as a guest? Browse public events
              <ArrowRight className="size-3.5 transition-transform duration-180 group-hover:translate-x-0.5" />
            </Link>
          </div>

          {error && (
            <Alert variant="destructive" className="mt-4">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>
      </section>
    </div>
  );
}
