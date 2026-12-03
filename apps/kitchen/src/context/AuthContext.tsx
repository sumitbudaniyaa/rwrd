import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ShiftPinLoginInput } from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import {
  api,
  setAccessToken,
  setOnTokenRefreshed,
  setOnUnauthorized,
  type KitchenRestaurant,
  type KitchenUser,
  type LoginResponse,
} from '../services/api.js';

const KITCHEN_ALLOWED_ROLES = new Set(['admin', 'owner', 'manager', 'kitchen']);

interface AuthContextValue {
  user: KitchenUser | null;
  restaurant: KitchenRestaurant | null;
  accessToken: string | null;
  tempToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  hasKitchenAccess: boolean;
  canMarkServed: boolean;
  hasOrderingEntitlement: boolean;
  loginByPin: (input: ShiftPinLoginInput) => Promise<void>;
  login: (email: string, password: string) => Promise<LoginResponse>;
  verifyMfa: (code: string, isRecoveryCode?: boolean) => Promise<void>;
  cancelMfa: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

let activeRestorePromise: Promise<{
  user: KitchenUser;
  restaurant: KitchenRestaurant;
  accessToken: string;
} | null> | null = null;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<KitchenUser | null>(null);
  const [restaurant, setRestaurant] = useState<KitchenRestaurant | null>(null);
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
        problem?.detail ||
          'Your KDS shift session has expired or was revoked. Please sign in again.',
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

  const hydrateAfterToken = useCallback(async (token: string, fallbackUser: KitchenUser) => {
    setAccessToken(token);
    setAccessTokenState(token);
    setUser(fallbackUser);
    const meRes = await api.getMe();
    setUser(meRes.user);
    setRestaurant(meRes.restaurant);
    if (meRes.restaurant?.slug) {
      try {
        localStorage.setItem('tiptable_kitchen_slug', meRes.restaurant.slug);
      } catch {
        // Ignore storage errors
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
      // Ignore logout failure
    } finally {
      clearAuthState();
    }
  }, [clearAuthState]);

  const hasKitchenAccess = Boolean(user && KITCHEN_ALLOWED_ROLES.has(user.role));
  const canMarkServed = Boolean(
    user && user.role !== 'kitchen' && KITCHEN_ALLOWED_ROLES.has(user.role),
  );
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
        hasKitchenAccess,
        canMarkServed,
        hasOrderingEntitlement,
        loginByPin,
        login,
        verifyMfa,
        cancelMfa,
        logout,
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
