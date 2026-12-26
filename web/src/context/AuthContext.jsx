import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { wsManager } from '../lib/wsManager';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [authState, setAuthState] = useState('loading'); // 'loading' | 'authenticated' | 'unauthenticated'
  const [user, setUser] = useState(null);
  const [initialized, setInitialized] = useState(true);
  const [authNotice, setAuthNotice] = useState(null);

  const checkStatusAndSession = useCallback(async () => {
    try {
      const [statusRes, meRes] = await Promise.all([
        fetch('/api/auth/status', { credentials: 'same-origin' }),
        fetch('/api/auth/me', { credentials: 'same-origin' }),
      ]);
      if (statusRes.ok) {
        const statusData = await statusRes.json();
        setInitialized(Boolean(statusData.initialized));
      }
      if (meRes.ok) {
        const meData = await meRes.json();
        setUser(meData.user);
        setAuthState('authenticated');
        setAuthNotice(null);
      } else {
        setUser(null);
        setAuthState('unauthenticated');
      }
    } catch {
      setUser(null);
      setAuthState('unauthenticated');
      setAuthNotice('Could not reach the server. Make sure server/ is running.');
    }
  }, []);

  useEffect(() => {
    checkStatusAndSession();
  }, [checkStatusAndSession]);

  useEffect(() => {
    wsManager.setOnAuthExpired((reason) => {
      setUser(null);
      setAuthState('unauthenticated');
      setAuthNotice(reason || 'Your session expired. Please sign in again.');
    });
    return () => {
      wsManager.setOnAuthExpired(null);
    };
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        return true;
      }
      if (res.status === 401) {
        const data = await res.json().catch(() => ({}));
        wsManager.disconnect();
        wsManager.resetSessionData();
        setUser(null);
        setAuthState('unauthenticated');
        setAuthNotice(data.error || 'Your session expired. Please sign in again.');
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  const login = useCallback(async (username, password) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.error || 'Login failed.' };
    }
    setUser(data.user);
    setAuthState('authenticated');
    setAuthNotice(null);
    setInitialized(true);
    return { ok: true, user: data.user };
  }, []);

  const logout = useCallback(async () => {
    wsManager.disconnect();
    wsManager.resetSessionData();
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });
    } finally {
      setUser(null);
      setAuthState('unauthenticated');
      setAuthNotice('You have been logged out.');
    }
  }, []);

  const changePassword = useCallback(async (currentPassword, newPassword) => {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && data.error?.toLowerCase().includes('session')) {
        wsManager.disconnect();
        wsManager.resetSessionData();
        setUser(null);
        setAuthState('unauthenticated');
        setAuthNotice(data.error);
      }
      return { ok: false, error: data.error || 'Could not change password.' };
    }
    setUser(data.user);
    // Reconnect the single WebSocket so it upgrades using the rotated session cookie.
    wsManager.reconnectWithFreshSession();
    return { ok: true };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        authState,
        user,
        initialized,
        authNotice,
        login,
        logout,
        changePassword,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
