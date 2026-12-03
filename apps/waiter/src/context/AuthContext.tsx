import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ShiftPinLoginInput } from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import {
  api,
  setAccessToken,
  setOnTokenRefreshed,
  setOnUnauthorized,
  type LoginResponse,
  type WaiterRestaurant,
  type WaiterUser,
} from '../services/api.js';

const FLOOR_ALLOWED_ROLES = new Set(['admin', 'owner', 'manager', 'waiter']);

interface AuthContextValue {
  user: WaiterUser | null;
  restaurant: WaiterRestaurant | null;
  accessToken: string | null;
  tempToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  hasFloorAccess: boolean;
  hasOrderingEntitlement: boolean;
  loginByPin: (input: ShiftPinLoginInput) => Promise<void>;
  login: (email: string, password: string) => Promise<LoginResponse>;
  verifyMfa: (code: string, isRecoveryCode?: boolean) => Promise<void>;
  cancelMfa: () => void;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

let activeRestorePromise: Promise<{
  user: WaiterUser;
  restaurant: WaiterRestaurant;
  accessToken: string;
} | null> | null = null;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<WaiterUser | null>(null);
  const [restaurant, setRestaurant] = useState<WaiterRestaurant | null>(null);
  const [accessTokenState, setAccessTokenState] = useState<string | null>(null);
  const [tempToken, setTempToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const toast = useToast();

  const clearAuthState = useCallback(
    (reason?: string) => {
      activeRestorePromise = null;
      setAccessToken(null);
      setAccessTokenState(null);
      setUser(null);
      setRestaurant(null);
      setTempToken(null);
      if (reason) {
        toast.error('Session Ended', reason);
      }
    },
    [toast],
  );

  useEffect(() => {
    setOnUnauthorized((problem) => {
      clearAuthState(
        problem?.detail || 'Your shift session has expired or was revoked. Please sign in again.',
      );
    });
    setOnTokenRefreshed((token) => {
      setAccessTokenState(token);
    });
    return () => {
      setOnUnauthorized(null);
      setOnTokenRefreshed(null);
    };
  }, [clearAuthState]);

  useEffect(() => {
    let mounted = true;

    async function restoreSession() {
      try {
        if (!activeRestorePromise) {
          const restoreTask = (async () => {
            const refreshRes = await api.refresh();
            if (!refreshRes.accessToken) return null;
            setAccessToken(refreshRes.accessToken);
            const meRes = await api.getMe();
            return {
              user: meRes.user,
              restaurant: meRes.restaurant,
              accessToken: refreshRes.accessToken,
            };
          })()
            .catch(() => null)
            .finally(() => {
              queueMicrotask(() => {
                if (activeRestorePromise === restoreTask) {
                  activeRestorePromise = null;
                }
              });
            });
          activeRestorePromise = restoreTask;
        }

        const data = await activeRestorePromise;
        if (mounted && data) {
          setAccessToken(data.accessToken);
          setAccessTokenState(data.accessToken);
          setUser(data.user);
          setRestaurant(data.restaurant);
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    }

    void restoreSession();
    return () => {
      mounted = false;
    };
  }, []);

  const hydrateAfterToken = useCallback(async (token: string, fallbackUser: WaiterUser) => {
    setAccessToken(token);
    setAccessTokenState(token);
    setUser(fallbackUser);
    const meRes = await api.getMe();
    setUser(meRes.user);
    setRestaurant(meRes.restaurant);
    if (meRes.restaurant?.slug) {
      try {
        localStorage.setItem('tiptable_waiter_slug', meRes.restaurant.slug);
      } catch {
        // Ignore storage restrictions
      }
    }
  }, []);

  const loginByPin = useCallback(
    async (input: ShiftPinLoginInput): Promise<void> => {
      activeRestorePromise = null;
      const res = await api.loginByPin(input);
      if (!res.accessToken) {
        throw new Error('Authentication did not return an access token');
      }
      await hydrateAfterToken(res.accessToken, res.user);
    },
    [hydrateAfterToken],
  );

  const login = useCallback(
    async (email: string, password: string): Promise<LoginResponse> => {
      activeRestorePromise = null;
      const res = await api.login(email, password);
      if (res.mfaRequired && res.tempToken) {
        setTempToken(res.tempToken);
        return res;
      }
      if (res.accessToken) {
        await hydrateAfterToken(res.accessToken, res.user);
      }
      return res;
    },
    [hydrateAfterToken],
  );

  const verifyMfa = useCallback(
    async (code: string, isRecoveryCode = false): Promise<void> => {
      if (!tempToken) {
        throw new Error('MFA session expired. Please log in again.');
      }
      const res = await api.verifyMfa(tempToken, code, isRecoveryCode);
      setTempToken(null);
      await hydrateAfterToken(res.accessToken, res.user);
    },
    [hydrateAfterToken, tempToken],
  );

  const cancelMfa = useCallback(() => {
    setTempToken(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Ignore logout errors
    } finally {
      clearAuthState();
    }
  }, [clearAuthState]);

  const refreshSession = useCallback(async () => {
    const meRes = await api.getMe();
    setUser(meRes.user);
    setRestaurant(meRes.restaurant);
  }, []);

  const hasFloorAccess = Boolean(user && FLOOR_ALLOWED_ROLES.has(user.role));
  const modules = restaurant?.enabledModules ?? user?.enabledModules ?? [];
  const hasOrderingEntitlement = modules.includes('ordering');

  return (
    <AuthContext.Provider
      value={{
        user,
        restaurant,
        accessToken: accessTokenState,
        tempToken,
        isAuthenticated: Boolean(user && accessTokenState),
        isLoading,
        hasFloorAccess,
        hasOrderingEntitlement,
        loginByPin,
        login,
        verifyMfa,
        cancelMfa,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
