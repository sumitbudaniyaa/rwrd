import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AdminLayout as AdminLayoutStyle, SwitchBranchResponseDTO } from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { adminEnv } from '../config/env.js';
import {
  api,
  setAccessToken,
  setOnUnauthorized,
  type AdminUser,
  type AdminRestaurant,
  type LoginResponse,
  type RegisterInput,
  type ImpersonationDetails,
} from '../services/api.js';

interface AuthContextValue {
  user: AdminUser | null;
  restaurant: AdminRestaurant | null;
  accessToken: string | null;
  tempToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  impersonation: ImpersonationDetails | null;
  login: (email: string, password: string) => Promise<LoginResponse>;
  register: (input: RegisterInput) => Promise<void>;
  verifyMfa: (code: string, isRecoveryCode?: boolean) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  cancelMfa: () => void;
  exitImpersonation: () => void;
  switchBranch?: (targetRestaurantId: string) => Promise<SwitchBranchResponseDTO>;
  refreshUser?: () => Promise<void>;
  updateRestaurantLayout?: (layout: AdminLayoutStyle) => void;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

let activeRestorePromise: Promise<{
  user: AdminUser;
  restaurant: AdminRestaurant;
  accessToken: string;
  impersonation: ImpersonationDetails | null;
} | null> | null = null;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [restaurant, setRestaurant] = useState<AdminRestaurant | null>(null);
  const [accessTokenState, setAccessTokenState] = useState<string | null>(null);
  const [tempToken, setTempToken] = useState<string | null>(null);
  const [impersonation, setImpersonation] = useState<ImpersonationDetails | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const queryClient = useQueryClient();
  const toast = useToast();

  const forceLogout = useCallback(
    (reason?: string) => {
      activeRestorePromise = null;
      sessionStorage.removeItem('tiptable_impersonate_token');
      setAccessToken(null);
      setAccessTokenState(null);
      setUser(null);
      setRestaurant(null);
      setTempToken(null);
      setImpersonation(null);
      if (reason) {
        toast.error('Session Terminated', reason);
      }
    },
    [toast],
  );

  // Subscribe to 401 unauthorized events across all API calls
  useEffect(() => {
    setOnUnauthorized((problem) => {
      const detail =
        problem?.detail ||
        'Your restaurant account has been deleted or your session has expired. You have been logged out.';
      forceLogout(detail);
    });

    return () => {
      setOnUnauthorized(null);
    };
  }, [forceLogout]);

  // Periodic heartbeat & tab focus check to detect remote restaurant deletion
  useEffect(() => {
    if (!user || !accessTokenState) return;

    let isChecking = false;
    const checkSession = async () => {
      if (isChecking || typeof document === 'undefined' || document.visibilityState === 'hidden') {
        return;
      }
      isChecking = true;
      try {
        const meRes = await api.getMe();
        if (meRes?.user) {
          setUser(meRes.user);
        }
        if (meRes?.restaurant) {
          setRestaurant(meRes.restaurant);
        }
      } catch {
        // onUnauthorized callback handles forceLogout if 401 is returned
      } finally {
        isChecking = false;
      }
    };

    const intervalId = setInterval(checkSession, 15_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkSession();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [user, accessTokenState]);

  // Attempt session restoration on app load (including support impersonation)
  useEffect(() => {
    let mounted = true;

    async function restoreSession() {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const expectsParentToken = urlParams.get('impersonate_session') === '1';
        let tokenToUse = sessionStorage.getItem('tiptable_impersonate_token');

        if (expectsParentToken) {
          const cleanUrl = window.location.pathname + window.location.hash;
          window.history.replaceState({}, '', cleanUrl);

          if (
            !tokenToUse &&
            typeof window !== 'undefined' &&
            window.parent &&
            window.parent !== window
          ) {
            const expectedPortalOrigin = new URL(adminEnv.VITE_PORTAL_APP_URL).origin;
            tokenToUse = await new Promise<string | null>((resolve) => {
              let settled = false;
              const timeoutId = window.setTimeout(() => {
                if (!settled) {
                  settled = true;
                  window.removeEventListener('message', onTokenMessage);
                  resolve(null);
                }
              }, 2500);

              const onTokenMessage = (event: MessageEvent) => {
                if (event.origin !== expectedPortalOrigin) {
                  return;
                }
                if (
                  event.data?.type === 'TIPTABLE_IMPERSONATION_TOKEN' &&
                  typeof event.data?.token === 'string'
                ) {
                  settled = true;
                  window.clearTimeout(timeoutId);
                  window.removeEventListener('message', onTokenMessage);
                  resolve(event.data.token);
                }
              };

              window.addEventListener('message', onTokenMessage);
              window.parent.postMessage(
                { type: 'TIPTABLE_IMPERSONATION_READY' },
                expectedPortalOrigin,
              );
            });
          }
        }

        if (tokenToUse) {
          sessionStorage.setItem('tiptable_impersonate_token', tokenToUse);
          setAccessToken(tokenToUse);
          setAccessTokenState(tokenToUse);

          const meRes = await api.getMe();
          if (mounted) {
            setUser(meRes.user);
            setRestaurant(meRes.restaurant);
            setImpersonation(meRes.impersonation || { isImpersonated: true });
          }
          return;
        }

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
              impersonation: meRes.impersonation || null,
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

        const sessionData = await activeRestorePromise;
        if (mounted && sessionData) {
          setAccessToken(sessionData.accessToken);
          setAccessTokenState(sessionData.accessToken);
          setUser(sessionData.user);
          setRestaurant(sessionData.restaurant);
          if (sessionData.impersonation) {
            setImpersonation(sessionData.impersonation);
          }
        }
      } catch {
        // No active session cookie or invalid token
        sessionStorage.removeItem('tiptable_impersonate_token');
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

  const login = useCallback(async (email: string, password: string): Promise<LoginResponse> => {
    activeRestorePromise = null;
    const res = await api.login(email, password);

    if (res.mfaRequired && res.tempToken) {
      setTempToken(res.tempToken);
      return res;
    }

    if (res.accessToken) {
      setAccessToken(res.accessToken);
      setAccessTokenState(res.accessToken);
      setUser(res.user);
      setTempToken(null);

      // Fetch restaurant details
      try {
        const meRes = await api.getMe();
        setRestaurant(meRes.restaurant);
      } catch {
        // Fallback
      }
    }

    return res;
  }, []);

  const register = useCallback(async (input: RegisterInput): Promise<void> => {
    const res = await api.register(input);
    if (res.accessToken) {
      setAccessToken(res.accessToken);
      setAccessTokenState(res.accessToken);
      setUser(res.user);
      setTempToken(null);

      try {
        const meRes = await api.getMe();
        setRestaurant(meRes.restaurant);
      } catch {
        // Fallback
      }
    }
  }, []);

  const verifyMfa = useCallback(
    async (code: string, isRecoveryCode = false): Promise<void> => {
      if (!tempToken) {
        throw new Error('No pending MFA session found. Please sign in again.');
      }

      const res = await api.verifyMfa(tempToken, code, isRecoveryCode);
      setAccessToken(res.accessToken);
      setAccessTokenState(res.accessToken);
      setUser(res.user);
      setTempToken(null);

      try {
        const meRes = await api.getMe();
        setRestaurant(meRes.restaurant);
      } catch {
        // Fallback
      }
    },
    [tempToken],
  );

  const logout = useCallback(async (): Promise<void> => {
    activeRestorePromise = null;
    try {
      await api.logout();
    } catch {
      // Ignore
    } finally {
      sessionStorage.removeItem('tiptable_impersonate_token');
      setAccessToken(null);
      setAccessTokenState(null);
      setUser(null);
      setRestaurant(null);
      setTempToken(null);
      setImpersonation(null);
    }
  }, []);

  const logoutAll = useCallback(async (): Promise<void> => {
    activeRestorePromise = null;
    try {
      await api.logoutAll();
    } catch {
      // Ignore
    } finally {
      sessionStorage.removeItem('tiptable_impersonate_token');
      setAccessToken(null);
      setAccessTokenState(null);
      setUser(null);
      setRestaurant(null);
      setTempToken(null);
      setImpersonation(null);
    }
  }, []);

  const cancelMfa = useCallback(() => {
    setTempToken(null);
  }, []);

  const exitImpersonation = useCallback(() => {
    sessionStorage.removeItem('tiptable_impersonate_token');
    setAccessToken(null);
    setAccessTokenState(null);
    setUser(null);
    setRestaurant(null);
    setImpersonation(null);
    try {
      if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
        const expectedPortalOrigin = new URL(adminEnv.VITE_PORTAL_APP_URL).origin;
        window.parent.postMessage({ type: 'TIPTABLE_IMPERSONATION_EXIT' }, expectedPortalOrigin);
      }
    } catch {
      // Ignore cross-origin error
    }
    if (window.opener) {
      window.close();
    } else {
      window.location.href = '/login';
    }
  }, []);

  const refreshUser = useCallback(async (): Promise<void> => {
    try {
      const meRes = await api.getMe();
      setUser(meRes.user);
      setRestaurant(meRes.restaurant);
    } catch {
      // ignore
    }
  }, []);

  const switchBranch = useCallback(
    async (targetRestaurantId: string): Promise<SwitchBranchResponseDTO> => {
      const res = await api.switchBranch(targetRestaurantId);
      setAccessToken(res.accessToken);
      setAccessTokenState(res.accessToken);
      setUser({
        id: res.user.id,
        email: res.user.email,
        staffCode: res.user.staffCode ?? null,
        fullName: res.user.fullName,
        role: res.user.role,
        restaurantId: res.user.restaurantId,
        totpEnabled: Boolean(res.user.totpEnabled),
        hasActivePlan: res.user.hasActivePlan,
        enabledModules: res.user.enabledModules,
        subscriptionStatus: res.user.subscriptionStatus,
        inGracePeriod: res.user.inGracePeriod,
        currentPeriodEnd: res.user.currentPeriodEnd,
        gracePeriodEndsAt: res.user.gracePeriodEndsAt,
        lastPlanId: res.user.lastPlanId,
      });
      setRestaurant({
        id: res.restaurant.id,
        name: res.restaurant.name,
        slug: res.restaurant.slug,
        logoUrl: res.restaurant.logoUrl,
        googleReviewUrl: res.restaurant.googleReviewUrl,
        tippingEnabled: res.restaurant.tippingEnabled,
        reviewsEnabled: res.restaurant.reviewsEnabled,
        enabledModules: res.restaurant.enabledModules,
        adminLayout: res.restaurant.adminLayout === 'sidebar' ? 'sidebar' : 'pill',
        hasActiveStaff: res.restaurant.hasActiveStaff,
      });
      // Purge previous branch's cached server state completely before rendering the target outlet
      queryClient.clear();
      toast.success('Switched Outlet', `Active branch: ${res.restaurant.name}`);
      return res;
    },
    [queryClient, toast],
  );

  const updateRestaurantLayout = useCallback((layout: AdminLayoutStyle) => {
    setRestaurant((prev) => (prev ? { ...prev, adminLayout: layout } : prev));
  }, []);

  const value: AuthContextValue = {
    user,
    restaurant,
    accessToken: accessTokenState,
    tempToken,
    isAuthenticated: Boolean(user && accessTokenState),
    isLoading,
    impersonation,
    login,
    register,
    verifyMfa,
    logout,
    logoutAll,
    cancelMfa,
    exitImpersonation,
    switchBranch,
    refreshUser,
    updateRestaurantLayout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
