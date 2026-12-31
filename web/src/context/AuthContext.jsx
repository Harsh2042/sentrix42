import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, BACKEND_CONFIG } from '../lib/apiConfig';
import { IS_DEMO_MODE } from '../lib/demoFlag';
import { wsManager } from '../lib/wsManager';

const AuthContext = createContext(null);

function isJsonResponse(res) {
  return String(res.headers?.get?.('content-type') || '').toLowerCase().includes('application/json');
}

export function AuthProvider({ children }) {
  const [authState, setAuthState] = useState('loading'); // 'loading' | 'authenticated' | 'unauthenticated'
  const [user, setUser] = useState(null);
  const [initialized, setInitialized] = useState(true);
  const [authNotice, setAuthNotice] = useState(null);

  const checkStatusAndSession = useCallback(async () => {
    if (!IS_DEMO_MODE && BACKEND_CONFIG.configError) {
      setUser(null);
      setAuthState('unauthenticated');
      setAuthNotice(BACKEND_CONFIG.configError);
      return;
    }
    try {
      const [statusRes, meRes] = await Promise.all([
        apiFetch('/api/auth/status'),
        apiFetch('/api/auth/me'),
      ]);
      if (!isJsonResponse(statusRes)) {
        setUser(null);
        setAuthState('unauthenticated');
        setAuthNotice(
          !IS_DEMO_MODE && BACKEND_CONFIG.isBackendUnconfiguredOnRemoteHttps
            ? 'Backend URL is not configured yet. Set VITE_API_BASE_URL (https://...) in Vercel environment variables and redeploy.'
            : 'Could not reach the backend API (unexpected non-JSON response).'
        );
        return;
      }
      if (statusRes.ok) {
        const statusData = await statusRes.json();
        setInitialized(Boolean(statusData.initialized));
      }
      if (meRes.ok && isJsonResponse(meRes)) {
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
      setAuthNotice(
        !IS_DEMO_MODE && BACKEND_CONFIG.isBackendUnconfiguredOnRemoteHttps
          ? 'Backend URL is not configured yet. Set VITE_API_BASE_URL (https://...) in Vercel environment variables and redeploy.'
          : 'Could not reach the server. Check VITE_API_BASE_URL or make sure server/ is running.'
      );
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
      const res = await apiFetch('/api/auth/me');
      if (res.ok && isJsonResponse(res)) {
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
    if (!IS_DEMO_MODE && BACKEND_CONFIG.configError) {
      return { ok: false, error: BACKEND_CONFIG.configError };
    }
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (!isJsonResponse(res)) {
      return {
        ok: false,
        error:
          !IS_DEMO_MODE && BACKEND_CONFIG.isBackendUnconfiguredOnRemoteHttps
            ? 'Backend URL is not configured yet. Set VITE_API_BASE_URL (https://...) in Vercel environment variables and redeploy.'
            : 'Backend returned an invalid response. Check VITE_API_BASE_URL and server logs.',
      };
    }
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
      await apiFetch('/api/auth/logout', {
        method: 'POST',
      });
    } finally {
      setUser(null);
      setAuthState('unauthenticated');
      setAuthNotice('You have been logged out.');
    }
  }, []);

  const changePassword = useCallback(async (currentPassword, newPassword) => {
    const res = await apiFetch('/api/auth/change-password', {
      method: 'POST',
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
