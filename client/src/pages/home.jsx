import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';

// This page is the pattern to copy: it calls a guarded endpoint on mount, and a
// session that has expired sends the reader back to the sign-in form.
export default function HomePage() {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api('/api/auth/me')
      .then(({ user }) => {
        if (!cancelled) setUser(user);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) {
          navigate('/?next=' + encodeURIComponent('/app'), { replace: true });
        } else {
          setError(err.message);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  async function signOut() {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } finally {
      toast('Signed out');
      navigate('/', { replace: true });
    }
  }

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-3">
          <span className="font-semibold tracking-tight">Your app</span>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-sm text-muted-foreground sm:inline">{user?.full_name}</span>
            <Button variant="outline" size="sm" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-4 px-4 py-6">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Your app goes here</CardTitle>
            <CardDescription>
              Signed in as <span className="font-mono text-foreground">{user?.email ?? '…'}</span>
              {user && (
                <span className="ml-2 rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">
                  {user.role}
                </span>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Replace this card with your first feature. Add a route in{' '}
            <span className="font-mono">client/src/App.jsx</span>, a page under{' '}
            <span className="font-mono">client/src/pages</span>, and a table in{' '}
            <span className="font-mono">migrations/</span>.
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
