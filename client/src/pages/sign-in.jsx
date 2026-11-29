import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';

export default function SignInPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();

  // Only same-site paths are accepted, so ?next= cannot bounce the reader to
  // another origin after signing in.
  const requested = params.get('next');
  const next = requested && requested.startsWith('/') && !requested.startsWith('//') ? requested : '/app';

  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  // 401 is the normal answer for a visitor who is not signed in; anything else
  // means the server or the database is unhappy.
  useEffect(() => {
    let cancelled = false;
    api('/api/auth/me')
      .then(() => {
        if (!cancelled) navigate(next, { replace: true });
      })
      .catch((err) => {
        if (!cancelled && err.status !== 401) setError(`Could not reach the server: ${err.message}`);
      });
    return () => {
      cancelled = true;
    };
  }, [navigate, next]);

  async function submit(event, path) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      const body = Object.fromEntries(new FormData(event.currentTarget));
      const { user } = await api(path, { method: 'POST', body });
      toast.success(`Signed in as ${user.full_name}`);
      navigate(next, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-xl">Your app</CardTitle>
          <CardDescription>Sign in, or make an account.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <Tabs defaultValue="login">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="login">Sign in</TabsTrigger>
              <TabsTrigger value="signup">Create account</TabsTrigger>
            </TabsList>

            <TabsContent value="login">
              <form className="grid gap-4" onSubmit={(event) => submit(event, '/api/auth/login')}>
                <div className="grid gap-2">
                  <Label htmlFor="login-email">Email</Label>
                  <Input id="login-email" name="email" type="email" autoComplete="email" required />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="login-password">Password</Label>
                  <Input
                    id="login-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    required
                  />
                </div>
                <Button type="submit" disabled={pending}>
                  Sign in
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="signup">
              <form className="grid gap-4" onSubmit={(event) => submit(event, '/api/auth/register')}>
                <div className="grid gap-2">
                  <Label htmlFor="signup-name">Full name</Label>
                  <Input id="signup-name" name="fullName" autoComplete="name" required />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="signup-email">Email</Label>
                  <Input id="signup-email" name="email" type="email" autoComplete="email" required />
                </div>
                <div className="grid gap-2">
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
                <Button type="submit" disabled={pending}>
                  Create account
                </Button>
              </form>
            </TabsContent>
          </Tabs>

          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
