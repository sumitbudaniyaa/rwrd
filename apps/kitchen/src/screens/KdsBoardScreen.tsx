import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import { RefreshIcon } from '@hugeicons/core-free-icons';
import type { OrderDTO, OrderItemKitchenStatus, OrderStatus, OrderType } from '@tiptable/shared';
import { FadeIn, useToast } from '@tiptable/ui';
import { kitchenEnv } from '../config/env.js';
import { useAuth } from '../context/AuthContext.js';
import { useRealtime } from '../context/RealtimeContext.js';
import { api } from '../services/api.js';
import { KdsTicketCard } from '../components/KdsTicketCard.js';

export const KdsBoardScreen: React.FC = () => {
  const { restaurant, canMarkServed } = useAuth();
  const { status: socketStatus } = useRealtime();
  const restaurantId = restaurant?.id || '';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [orderTypeFilter, setOrderTypeFilter] = useState<'all' | OrderType>('all');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['kitchen', 'orders', restaurantId],
    queryFn: () => api.getOrders(restaurantId, 150),
    enabled: Boolean(restaurantId),
    refetchInterval: socketStatus === 'connected' ? 30_000 : 8_000,
  });

  const invalidateOrders = () => {
    void queryClient.invalidateQueries({ queryKey: ['kitchen', 'orders', restaurantId] });
  };

  const orderStatusMutation = useMutation({
    mutationFn: ({
      orderId,
      status,
    }: {
      orderId: string;
      status: Exclude<OrderStatus, 'pending' | 'cancelled'>;
    }) => api.updateOrderStatus(restaurantId, orderId, status),
    onMutate: ({ orderId }) => setBusyOrderId(orderId),
    onSettled: () => setBusyOrderId(null),
    onSuccess: (res) => {
      invalidateOrders();
      toast.success('Ticket Updated', `${res.order.orderNumber} -> ${res.order.status}`);
    },
    onError: (err) => {
      toast.error('Update Failed', err instanceof Error ? err.message : 'Unable to update order');
    },
  });

  const itemStatusMutation = useMutation({
    mutationFn: ({
      orderId,
      itemId,
      kitchenStatus,
    }: {
      orderId: string;
      itemId: string;
      kitchenStatus: OrderItemKitchenStatus;
    }) => api.updateOrderItemStatus(restaurantId, orderId, itemId, kitchenStatus),
    onMutate: ({ itemId }) => setBusyItemId(itemId),
    onSettled: () => setBusyItemId(null),
    onSuccess: (res) => {
      invalidateOrders();
      toast.info('Dish Status Synced', `${res.order.orderNumber} (${res.order.status})`);
    },
    onError: (err) => {
      toast.error(
        'Dish Toggle Failed',
        err instanceof Error ? err.message : 'Unable to toggle item status',
      );
    },
  });

  const lanes = useMemo(() => {
    const rawOrders: OrderDTO[] = (data?.orders ?? []).filter((o) => {
      if (o.status === 'cancelled') return false;
      if (orderTypeFilter !== 'all' && o.orderType !== orderTypeFilter) return false;
      return true;
    });

    const sortFifo = (a: OrderDTO, b: OrderDTO) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    const sortNewest = (a: OrderDTO, b: OrderDTO) =>
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();

    return {
      pending: rawOrders
        .filter((o) => o.status === 'pending' || o.status === 'confirmed')
        .sort(sortFifo),
      preparing: rawOrders.filter((o) => o.status === 'preparing').sort(sortFifo),
      ready: rawOrders.filter((o) => o.status === 'ready').sort(sortNewest),
      served: rawOrders
        .filter((o) => o.status === 'served')
        .sort(sortNewest)
        .slice(0, 12),
    };
  }, [data?.orders, orderTypeFilter]);

  const laneConfigs = [
    {
      key: 'pending',
      title: 'Pending',
      accentClass: 'text-indigo-300 border-indigo-500/40 bg-indigo-500/10',
      orders: lanes.pending,
    },
    {
      key: 'preparing',
      title: 'Preparing',
      accentClass: 'text-sky-300 border-sky-500/40 bg-sky-500/10',
      orders: lanes.preparing,
    },
    {
      key: 'ready',
      title: 'Ready',
      accentClass: 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10',
      orders: lanes.ready,
    },
    {
      key: 'served',
      title: 'Served',
      accentClass: 'text-slate-300 border-slate-700 bg-slate-800/70',
      orders: lanes.served,
    },
  ] as const;

  return (
    <FadeIn className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white">Live Kitchen Display Lanes</h1>
          <p className="text-xs text-slate-400">
            Tap any dish to mark Ready/Preparing · SLA Warn {kitchenEnv.VITE_KDS_WARN_MINUTES}m ·
            Critical {kitchenEnv.VITE_KDS_CRITICAL_MINUTES}m
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900 border border-slate-800">
            {(
              [
                { key: 'all', label: 'All Tickets' },
                { key: 'dine_in', label: 'Dine-In' },
                { key: 'takeaway', label: 'Takeaway' },
              ] as const
            ).map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setOrderTypeFilter(chip.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  orderTypeFilter === chip.key
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label="Refresh KDS board"
            className="p-2 rounded-xl border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
          >
            <HugeiconsIcon icon={RefreshIcon} size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((col) => (
            <div
              key={col}
              className="h-96 rounded-2xl bg-slate-900 border border-slate-800 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {laneConfigs.map((lane) => (
            <section
              key={lane.key}
              aria-label={`${lane.title} lane`}
              className="rounded-2xl border border-slate-800 bg-slate-900/50 p-3 space-y-3 min-h-[260px]"
            >
              <div
                className={`px-3.5 py-2 rounded-xl border flex items-center justify-between ${lane.accentClass}`}
              >
                <h2 className="text-sm font-extrabold uppercase tracking-wider">{lane.title}</h2>
                <span className="px-2 py-0.5 rounded-full bg-black/30 text-xs font-bold">
                  {lane.orders.length}
                </span>
              </div>

              {lane.orders.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  No tickets in {lane.title}
                </p>
              ) : (
                <div className="space-y-3">
                  {lane.orders.map((order) => (
                    <KdsTicketCard
                      key={order.id}
                      order={order}
                      nowMs={nowMs}
                      canMarkServed={canMarkServed}
                      busyOrderId={busyOrderId}
                      busyItemId={busyItemId}
                      onUpdateOrderStatus={(orderId, status) =>
                        orderStatusMutation.mutate({ orderId, status })
                      }
                      onToggleItemStatus={(orderId, itemId, kitchenStatus) =>
                        itemStatusMutation.mutate({ orderId, itemId, kitchenStatus })
                      }
                    />
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </FadeIn>
  );
};
