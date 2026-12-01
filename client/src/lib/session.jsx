import { createContext, useContext, useEffect, useState } from 'react';

import { api } from './api';

const AuthContext = createContext(null);

export function isOrganizer(user) {
  return user?.role === 'admin' || user?.role === 'staff';
}

export function AuthProvider({ children }) {
  // undefined while the session is being checked, null when signed out.
  const [user, setUser] = useState(undefined);

  useEffect(() => {
    let cancelled = false;
    api('/api/auth/me')
      .then(({ user: found }) => {
        if (!cancelled) setUser(found);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function signOut() {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
    }
  }

  return <AuthContext.Provider value={{ user, setUser, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
