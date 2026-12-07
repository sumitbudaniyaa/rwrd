import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  DinerLoyaltyProfileDTO,
  LoyaltyRewardDTO,
  PublicLoyaltyOverviewDTO,
} from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { ApiError, api } from '../services/api.js';
import { useRestaurant } from './RestaurantContext.js';

export interface DinerLoyaltyContextValue {
  program: PublicLoyaltyOverviewDTO['program'] | null;
  rewards: LoyaltyRewardDTO[];
  profile: DinerLoyaltyProfileDTO | null;
  dinerToken: string | null;
  favoriteMenuItemIds: string[];
  isLoading: boolean;
  isModalOpen: boolean;
  openModal: () => void;
  closeModal: () => void;
  isFavorite: (menuItemId: string) => boolean;
  toggleFavorite: (menuItemId: string) => Promise<void>;
  setVerifiedSession: (dinerToken: string, profile: DinerLoyaltyProfileDTO) => void;
  signOutDiner: () => void;
  eraseDinerProfile: () => Promise<void>;
  refreshLoyalty: () => Promise<void>;
}

const TOKEN_STORAGE_PREFIX = 'glup_diner_loyalty_token:';
const GUEST_FAVORITES_PREFIX = 'glup_guest_favorites:';

function safeReadStorage(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeWriteStorage(key: string, value: string | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function readGuestFavorites(restaurantId: string): string[] {
  if (!restaurantId) return [];
  const raw = safeReadStorage(`${GUEST_FAVORITES_PREFIX}${restaurantId}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

const DinerLoyaltyContext = createContext<DinerLoyaltyContextValue | null>(null);

const NOOP_LOYALTY_CONTEXT: DinerLoyaltyContextValue = {
  program: null,
  rewards: [],
  profile: null,
  dinerToken: null,
  favoriteMenuItemIds: [],
  isLoading: false,
  isModalOpen: false,
  openModal: () => {},
  closeModal: () => {},
  isFavorite: () => false,
  toggleFavorite: async () => {},
  setVerifiedSession: () => {},
  signOutDiner: () => {},
  eraseDinerProfile: async () => {},
  refreshLoyalty: async () => {},
};

export const DinerLoyaltyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { restaurant, token } = useRestaurant();
  const queryClient = useQueryClient();
  const toast = useToast();

  const restaurantId = restaurant?.id ?? '';
  const isOrderingEntitled = Boolean(
    Array.isArray(restaurant?.enabledModules) && restaurant?.enabledModules.includes('ordering'),
  );

  const [dinerToken, setDinerToken] = useState<string | null>(() =>
    restaurantId ? safeReadStorage(`${TOKEN_STORAGE_PREFIX}${restaurantId}`) : null,
  );
  const [guestFavorites, setGuestFavorites] = useState<string[]>(() =>
    restaurantId ? readGuestFavorites(restaurantId) : [],
  );
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    if (!restaurantId) {
      setDinerToken(null);
      setGuestFavorites([]);
      return;
    }
    setDinerToken(safeReadStorage(`${TOKEN_STORAGE_PREFIX}${restaurantId}`));
    setGuestFavorites(readGuestFavorites(restaurantId));
  }, [restaurantId]);

  const overviewQuery = useQuery({
    queryKey: ['public-loyalty-overview', token, restaurantId, dinerToken],
    queryFn: async () => {
      try {
        return await api.getLoyaltyOverview(token, dinerToken);
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          if (dinerToken && restaurantId) {
            safeWriteStorage(`${TOKEN_STORAGE_PREFIX}${restaurantId}`, null);
            setDinerToken(null);
          }
        }
        throw err;
      }
    },
    enabled: Boolean(token && restaurantId && isOrderingEntitled),
    staleTime: 30 * 1000,
    retry: false,
  });

  const program = overviewQuery.data?.program ?? null;
  const rewards = overviewQuery.data?.rewards ?? [];
  const profile = dinerToken ? (overviewQuery.data?.profile ?? null) : null;

  useEffect(() => {
    if (dinerToken && overviewQuery.isSuccess && !overviewQuery.data?.profile && restaurantId) {
      safeWriteStorage(`${TOKEN_STORAGE_PREFIX}${restaurantId}`, null);
      setDinerToken(null);
    }
  }, [dinerToken, overviewQuery.isSuccess, overviewQuery.data, restaurantId]);

  const favoriteMenuItemIds = useMemo(() => {
    if (profile) {
      return profile.favoriteMenuItemIds;
    }
    return guestFavorites;
  }, [profile, guestFavorites]);

  const favoriteSet = useMemo(() => new Set(favoriteMenuItemIds), [favoriteMenuItemIds]);

  const isFavorite = useCallback(
    (menuItemId: string) => favoriteSet.has(menuItemId),
    [favoriteSet],
  );

  const toggleFavorite = useCallback(
    async (menuItemId: string) => {
      if (!restaurantId) return;

      if (dinerToken && profile && program?.isEnabled) {
        try {
          const res = await api.toggleLoyaltyFavorite({ token, menuItemId }, dinerToken);
          await queryClient.invalidateQueries({ queryKey: ['public-loyalty-overview', token] });
          toast.success(
            res.isFavorite ? 'Saved to favorites' : 'Removed from favorites',
            res.isFavorite
              ? 'Synced to your verified diner loyalty profile.'
              : 'Removed from your saved dishes.',
            2000,
          );
          return;
        } catch (err) {
          toast.error(
            'Could not update favorite',
            err instanceof Error ? err.message : 'Please try again.',
          );
          return;
        }
      }

      setGuestFavorites((prev) => {
        const exists = prev.includes(menuItemId);
        const next = exists ? prev.filter((id) => id !== menuItemId) : [...prev, menuItemId];
        safeWriteStorage(`${GUEST_FAVORITES_PREFIX}${restaurantId}`, JSON.stringify(next));
        return next;
      });
    },
    [restaurantId, dinerToken, profile, program?.isEnabled, token, queryClient, toast],
  );

  const setVerifiedSession = useCallback(
    (nextToken: string, nextProfile: DinerLoyaltyProfileDTO) => {
      if (!restaurantId) return;
      safeWriteStorage(`${TOKEN_STORAGE_PREFIX}${restaurantId}`, nextToken);
      safeWriteStorage(`${GUEST_FAVORITES_PREFIX}${restaurantId}`, null);
      setGuestFavorites([]);
      setDinerToken(nextToken);
      queryClient.setQueryData(
        ['public-loyalty-overview', token, restaurantId, nextToken],
        (prev: PublicLoyaltyOverviewDTO | undefined): PublicLoyaltyOverviewDTO => ({
          program: prev?.program ?? {
            isEnabled: true,
            pointsPer100Inr: 10,
            welcomeBonusPoints: 0,
            pointExpiryDays: null,
            consentNoticeVersion: nextProfile.dpdpConsentVersion,
          },
          rewards: prev?.rewards ?? [],
          profile: nextProfile,
        }),
      );
      void queryClient.invalidateQueries({ queryKey: ['public-loyalty-overview', token] });
    },
    [restaurantId, token, queryClient],
  );

  const signOutDiner = useCallback(() => {
    if (!restaurantId) return;
    safeWriteStorage(`${TOKEN_STORAGE_PREFIX}${restaurantId}`, null);
    setDinerToken(null);
    void queryClient.invalidateQueries({ queryKey: ['public-loyalty-overview', token] });
  }, [restaurantId, token, queryClient]);

  const eraseDinerProfile = useCallback(async () => {
    if (!token || !dinerToken || !restaurantId) return;
    await api.eraseLoyaltyProfile(token, dinerToken);
    safeWriteStorage(`${TOKEN_STORAGE_PREFIX}${restaurantId}`, null);
    safeWriteStorage(`${GUEST_FAVORITES_PREFIX}${restaurantId}`, null);
    setDinerToken(null);
    setGuestFavorites([]);
    queryClient.setQueryData(
      ['public-loyalty-overview', token, restaurantId, null],
      (prev: PublicLoyaltyOverviewDTO | undefined) => (prev ? { ...prev, profile: null } : prev),
    );
    await queryClient.invalidateQueries({ queryKey: ['public-loyalty-overview', token] });
    toast.success(
      'Loyalty data erased',
      'Your phone number, favorites, and loyalty profile were permanently removed.',
    );
  }, [token, dinerToken, restaurantId, queryClient, toast]);

  const refreshLoyalty = useCallback(async () => {
    if (!token) return;
    await queryClient.invalidateQueries({ queryKey: ['public-loyalty-overview', token] });
  }, [token, queryClient]);

  const value: DinerLoyaltyContextValue = {
    program,
    rewards,
    profile,
    dinerToken,
    favoriteMenuItemIds,
    isLoading: overviewQuery.isLoading,
    isModalOpen,
    openModal: () => setIsModalOpen(true),
    closeModal: () => setIsModalOpen(false),
    isFavorite,
    toggleFavorite,
    setVerifiedSession,
    signOutDiner,
    eraseDinerProfile,
    refreshLoyalty,
  };

  return <DinerLoyaltyContext.Provider value={value}>{children}</DinerLoyaltyContext.Provider>;
};

export function useOptionalDinerLoyalty(): DinerLoyaltyContextValue {
  return useContext(DinerLoyaltyContext) ?? NOOP_LOYALTY_CONTEXT;
}

export function useDinerLoyalty(): DinerLoyaltyContextValue {
  const ctx = useContext(DinerLoyaltyContext);
  if (!ctx) {
    throw new Error('useDinerLoyalty must be used within a DinerLoyaltyProvider');
  }
  return ctx;
}
