import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import {
  isAdministrativeRole,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { adminEnv } from '../config/env.js';
import { resolveAdminModules } from '../lib/modules.js';
import { useAuth } from './AuthContext.js';

export type AdminSocketStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

interface RealtimeContextValue {
  status: AdminSocketStatus;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  status: 'disconnected',
});

export type AdminSocketClient = Socket<ServerToClientEvents, ClientToServerEvents>;

export const RealtimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { accessToken, user, restaurant, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const socketRef = useRef<AdminSocketClient | null>(null);
  const [status, setStatus] = useState<AdminSocketStatus>('disconnected');

  const restaurantId = restaurant?.id ?? user?.restaurantId ?? '';
  const { orderingAllowed } = resolveAdminModules({
    restaurantModules: restaurant?.enabledModules,
    userModules: user?.enabledModules,
  });

  const hasAdminRole = !user?.role || isAdministrativeRole(user.role);
  const shouldConnect = Boolean(
    isAuthenticated &&
    accessToken &&
    restaurantId &&
    hasAdminRole &&
    orderingAllowed &&
    adminEnv.VITE_APP_ENV !== 'test',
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
    const socket: AdminSocketClient = io(adminEnv.VITE_API_BASE_URL, {
      path: adminEnv.VITE_SOCKET_IO_PATH,
      transports: ['websocket', 'polling'],
      auth: { token: accessToken },
    });
    socketRef.current = socket;

    const invalidateOrders = () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-orders', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview-orders', restaurantId] });
    };

    const invalidateFloor = () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-table-floor', restaurantId] });
    };

    const invalidateMenu = () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-menu-catalog', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-inventory', restaurantId] });
    };

    socket.on('realtime:connected', () => setStatus('connected'));
    socket.on('connect_error', () => setStatus('error'));
    socket.on('disconnect', () => setStatus('disconnected'));

    socket.on('order:created', (evt) => {
      invalidateOrders();
      invalidateFloor();
      toast.info(
        `New Order: ${evt.payload.order.orderNumber}`,
        evt.payload.order.tableNumber ? `Table ${evt.payload.order.tableNumber}` : 'Takeaway',
      );
    });

    socket.on('order:status_changed', () => {
      invalidateOrders();
      invalidateFloor();
    });

    socket.on('order:item_status_changed', () => {
      invalidateOrders();
    });

    socket.on('order:payment_updated', () => {
      invalidateOrders();
      invalidateFloor();
    });

    socket.on('order:cancelled', () => {
      invalidateOrders();
      invalidateFloor();
      invalidateMenu();
    });

    socket.on('table:session_updated', () => {
      invalidateFloor();
      invalidateOrders();
    });

    socket.on('table:config_updated', () => {
      invalidateFloor();
    });

    socket.on('waiter_call:created', (evt) => {
      invalidateFloor();
      toast.info(
        'Waiter Call',
        evt.payload.waiterCall.tableNumber
          ? `Table ${evt.payload.waiterCall.tableNumber} requested service.`
          : 'A dining table requested service.',
      );
    });

    socket.on('waiter_call:updated', () => {
      invalidateFloor();
    });

    socket.on('menu:item_availability_changed', () => {
      invalidateMenu();
    });

    socket.on('menu:catalog_updated', () => {
      invalidateMenu();
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
      setStatus('disconnected');
    };
  }, [shouldConnect, restaurantId, accessToken, queryClient, toast]);

  return <RealtimeContext.Provider value={{ status }}>{children}</RealtimeContext.Provider>;
};

export function useRealtime(): RealtimeContextValue {
  return useContext(RealtimeContext);
}
