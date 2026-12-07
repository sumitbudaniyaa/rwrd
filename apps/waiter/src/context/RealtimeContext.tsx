import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { waiterEnv } from '../config/env.js';
import { useAuth } from './AuthContext.js';

export type RealtimeConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

interface RealtimeContextValue {
  status: RealtimeConnectionStatus;
  lastEventAt: string | null;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  status: 'disconnected',
  lastEventAt: null,
});

export type WaiterSocketClient = Socket<ServerToClientEvents, ClientToServerEvents>;

export const RealtimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { accessToken, restaurant, isAuthenticated, hasFloorAccess, hasOrderingEntitlement } =
    useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const socketRef = useRef<WaiterSocketClient | null>(null);
  const [status, setStatus] = useState<RealtimeConnectionStatus>('disconnected');
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);

  const restaurantId = restaurant?.id;
  const shouldConnect = Boolean(
    isAuthenticated &&
    accessToken &&
    restaurantId &&
    hasFloorAccess &&
    hasOrderingEntitlement &&
    waiterEnv.VITE_APP_ENV !== 'test',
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
    const socket: WaiterSocketClient = io(waiterEnv.VITE_API_BASE_URL, {
      path: waiterEnv.VITE_SOCKET_IO_PATH,
      transports: ['websocket', 'polling'],
      auth: { token: accessToken },
    });
    socketRef.current = socket;

    const markEvent = (emittedAt: string) => {
      setLastEventAt(emittedAt);
    };

    socket.on('realtime:connected', (payload) => {
      setStatus('connected');
      setLastEventAt(payload.connectedAt);
    });

    socket.on('connect_error', () => {
      setStatus('error');
    });

    socket.on('disconnect', () => {
      setStatus('disconnected');
    });

    socket.on('waiter_call:created', (evt) => {
      markEvent(evt.emittedAt);
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
      toast.warning(
        `Table ${evt.payload.waiterCall.tableNumber} called`,
        evt.payload.waiterCall.note || 'Guest requested assistance',
      );
    });

    socket.on('waiter_call:updated', (evt) => {
      markEvent(evt.emittedAt);
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
    });

    socket.on('table:session_updated', (evt) => {
      markEvent(evt.emittedAt);
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
    });

    socket.on('table:config_updated', (evt) => {
      markEvent(evt.emittedAt);
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
    });

    socket.on('order:created', (evt) => {
      markEvent(evt.emittedAt);
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'orders', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
    });

    socket.on('order:status_changed', (evt) => {
      markEvent(evt.emittedAt);
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'orders', restaurantId] });
      if (evt.payload.status === 'ready') {
        const tblLabel = evt.payload.order.tableNumber
          ? `Table ${evt.payload.order.tableNumber}`
          : evt.payload.order.tokenNumber
            ? `Takeaway ${evt.payload.order.tokenNumber}`
            : 'Takeaway';
        toast.success('Order Ready to Serve', `${evt.payload.order.orderNumber} (${tblLabel})`);
      }
    });

    socket.on('order:item_status_changed', (evt) => {
      markEvent(evt.emittedAt);
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'orders', restaurantId] });
    });

    socket.on('order:payment_updated', (evt) => {
      markEvent(evt.emittedAt);
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'orders', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
    });

    socket.on('order:cancelled', (evt) => {
      markEvent(evt.emittedAt);
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'orders', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'menu', restaurantId] });
    });

    socket.on('menu:item_availability_changed', (evt) => {
      markEvent(evt.emittedAt);
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'menu', restaurantId] });
    });

    socket.on('menu:catalog_updated', (evt) => {
      markEvent(evt.emittedAt);
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'menu', restaurantId] });
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [shouldConnect, restaurantId, accessToken, queryClient, toast]);

  return (
    <RealtimeContext.Provider value={{ status, lastEventAt }}>{children}</RealtimeContext.Provider>
  );
};

export function useRealtime(): RealtimeContextValue {
  return useContext(RealtimeContext);
}
