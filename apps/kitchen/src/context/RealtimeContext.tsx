import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, OrderDTO, ServerToClientEvents } from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { kitchenEnv } from '../config/env.js';
import { playKdsOrderChime, unlockKdsAudio } from '../lib/sound.js';
import { useAuth } from './AuthContext.js';

export type KdsSocketStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

interface RealtimeContextValue {
  status: KdsSocketStatus;
  soundEnabled: boolean;
  toggleSound: () => void;
  latestAlertOrder: OrderDTO | null;
  dismissAlertBanner: () => void;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  status: 'disconnected',
  soundEnabled: true,
  toggleSound: () => {},
  latestAlertOrder: null,
  dismissAlertBanner: () => {},
});

export type KitchenSocketClient = Socket<ServerToClientEvents, ClientToServerEvents>;

export const RealtimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { accessToken, restaurant, isAuthenticated, hasKitchenAccess, hasOrderingEntitlement } =
    useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const socketRef = useRef<KitchenSocketClient | null>(null);
  const bannerTimerRef = useRef<number | null>(null);

  const [status, setStatus] = useState<KdsSocketStatus>('disconnected');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(true);
  const [latestAlertOrder, setLatestAlertOrder] = useState<OrderDTO | null>(null);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (next) {
        unlockKdsAudio();
      }
      return next;
    });
  }, []);

  const dismissAlertBanner = useCallback(() => {
    setLatestAlertOrder(null);
    if (bannerTimerRef.current) {
      window.clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
  }, []);

  const restaurantId = restaurant?.id;
  const shouldConnect = Boolean(
    isAuthenticated &&
    accessToken &&
    restaurantId &&
    hasKitchenAccess &&
    hasOrderingEntitlement &&
    kitchenEnv.VITE_APP_ENV !== 'test',
  );

  useEffect(() => {
    if (!shouldConnect || !restaurantId || !accessToken) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setStatus('disconnected');
      return;
    }

    if (socketRef.current?.connected) {
      socketRef.current.emit('auth:refresh', { token: accessToken });
      return;
    }

    setStatus('connecting');
    const socket: KitchenSocketClient = io(kitchenEnv.VITE_API_BASE_URL, {
      path: kitchenEnv.VITE_SOCKET_IO_PATH,
      transports: ['websocket', 'polling'],
      auth: { token: accessToken },
    });
    socketRef.current = socket;

    socket.on('realtime:connected', () => setStatus('connected'));
    socket.on('connect_error', () => setStatus('error'));
    socket.on('disconnect', () => setStatus('disconnected'));

    socket.on('order:created', (evt) => {
      void queryClient.invalidateQueries({ queryKey: ['kitchen', 'orders', restaurantId] });
      playKdsOrderChime(soundEnabledRef.current);
      setLatestAlertOrder(evt.payload.order);
      if (bannerTimerRef.current) {
        window.clearTimeout(bannerTimerRef.current);
      }
      bannerTimerRef.current = window.setTimeout(() => setLatestAlertOrder(null), 7000);
      toast.info(
        `New KOT: ${evt.payload.order.orderNumber}`,
        evt.payload.order.tableNumber ? `Table ${evt.payload.order.tableNumber}` : 'Takeaway',
      );
    });

    socket.on('order:status_changed', () => {
      void queryClient.invalidateQueries({ queryKey: ['kitchen', 'orders', restaurantId] });
    });

    socket.on('order:item_status_changed', () => {
      void queryClient.invalidateQueries({ queryKey: ['kitchen', 'orders', restaurantId] });
    });

    socket.on('order:payment_updated', () => {
      void queryClient.invalidateQueries({ queryKey: ['kitchen', 'orders', restaurantId] });
    });

    socket.on('order:cancelled', (evt) => {
      void queryClient.invalidateQueries({ queryKey: ['kitchen', 'orders', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['kitchen', 'menu', restaurantId] });
      toast.warning('Order Cancelled', evt.payload.order.orderNumber);
    });

    socket.on('menu:item_availability_changed', () => {
      void queryClient.invalidateQueries({ queryKey: ['kitchen', 'menu', restaurantId] });
    });

    socket.on('menu:catalog_updated', () => {
      void queryClient.invalidateQueries({ queryKey: ['kitchen', 'menu', restaurantId] });
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [shouldConnect, restaurantId, accessToken, queryClient, toast]);

  return (
    <RealtimeContext.Provider
      value={{
        status,
        soundEnabled,
        toggleSound,
        latestAlertOrder,
        dismissAlertBanner,
      }}
    >
      {children}
    </RealtimeContext.Provider>
  );
};

export function useRealtime(): RealtimeContextValue {
  return useContext(RealtimeContext);
}
