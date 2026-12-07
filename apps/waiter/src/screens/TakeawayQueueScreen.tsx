import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CheckmarkCircle02Icon,
  DivideSignIcon,
  PackageCheckIcon,
  PrinterIcon,
  RefreshIcon,
  ShoppingBag02Icon,
} from '@hugeicons/core-free-icons';
import { computeOrderPaymentBalances, formatPaiseInr, type OrderDTO } from '@tiptable/shared';
import { SlideUp, useToast } from '@tiptable/ui';
import { useAuth } from '../context/AuthContext.js';
import { api } from '../services/api.js';
import { PrintableReceiptView, type ReceiptPrintMode } from '../components/PrintableReceiptView.js';
import { SplitBillModal } from '../components/SplitBillModal.js';

export const TakeawayQueueScreen: React.FC = () => {
  const { restaurant } = useAuth();
  const restaurantId = restaurant?.id || '';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [splitOrder, setSplitOrder] = useState<OrderDTO | null>(null);
  const [printTarget, setPrintTarget] = useState<{
    order: OrderDTO;
    mode: ReceiptPrintMode;
  } | null>(null);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['waiter', 'orders', restaurantId, 'takeaway-queue'],
    queryFn: () => api.getTakeawayQueue(restaurantId),
    enabled: Boolean(restaurantId),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['waiter', 'orders', restaurantId] });
    void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
  };

  const markReadyMutation = useMutation({
    mutationFn: (orderId: string) => api.updateOrderStatus(restaurantId, orderId, 'ready'),
    onSuccess: (res) => {
      invalidateAll();
      toast.success(
        'Takeaway Ready for Pickup',
        `${res.order.tokenNumber || res.order.orderNumber} ready at counter`,
      );
    },
    onError: (err) => {
      toast.error('Status Update Failed', err instanceof Error ? err.message : 'Unable to update');
    },
  });

  const collectMutation = useMutation({
    mutationFn: (orderId: string) => api.collectTakeawayOrder(restaurantId, orderId),
    onSuccess: (res) => {
      invalidateAll();
      toast.success(
        'Takeaway Collected',
        `${res.order.tokenNumber || res.order.orderNumber} handed over cleanly`,
      );
    },
    onError: (err) => {
      toast.error(
        'Collection Failed',
        err instanceof Error ? err.message : 'Unable to mark collected',
      );
    },
  });

  const settleCashMutation = useMutation({
    mutationFn: (orderId: string) =>
      api.recordCounterPayment(restaurantId, orderId, { provider: 'counter_cash' }),
    onSuccess: (res) => {
      invalidateAll();
      toast.success(
        'Counter Paid',
        `${res.order.tokenNumber || res.order.orderNumber} settled (${formatPaiseInr(res.order.totalPaise)})`,
      );
    },
    onError: (err) => {
      toast.error('Payment Failed', err instanceof Error ? err.message : 'Unable to settle');
    },
  });

  const orders = useMemo(() => {
    const raw = data?.orders ?? [];
    const term = searchTerm.trim().toLowerCase();
    return raw.filter((order) => {
      if (order.status === 'cancelled') return false;
      if (!term) return true;
      return (
        order.orderNumber.toLowerCase().includes(term) ||
        (order.tokenNumber || '').toLowerCase().includes(term) ||
        (order.guestName || '').toLowerCase().includes(term)
      );
    });
  }, [data?.orders, searchTerm]);

  const preparingOrders = useMemo(
    () =>
      orders
        .filter(
          (o) => o.status === 'pending' || o.status === 'confirmed' || o.status === 'preparing',
        )
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    [orders],
  );

  const readyOrders = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'ready')
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    [orders],
  );

  const collectedOrders = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'served' || Boolean(o.takeawayCollectedAt))
        .sort(
          (a, b) =>
            new Date(b.takeawayCollectedAt || b.servedAt || b.updatedAt).getTime() -
            new Date(a.takeawayCollectedAt || a.servedAt || a.updatedAt).getTime(),
        ),
    [orders],
  );

  const renderOrderCard = (order: OrderDTO, lane: 'preparing' | 'ready' | 'collected') => {
    const { paidPaise, remainingPaise } = computeOrderPaymentBalances(
      order.totalPaise,
      order.payments,
    );
    const paidAmount = order.paidPaise ?? paidPaise;
    const dueAmount = order.remainingPaise ?? remainingPaise;
    const isPaid = order.paymentStatus === 'paid' || dueAmount === 0;

    return (
      <div
        key={order.id}
        className={`rounded-2xl border bg-white p-4 space-y-3 ${
          lane === 'ready' ? 'border-emerald-300 ring-1 ring-emerald-200/70' : 'border-stone-200'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-0.5 rounded-lg text-xs font-bold tracking-wide ${
                  lane === 'ready'
                    ? 'bg-emerald-600 text-white'
                    : lane === 'collected'
                      ? 'bg-stone-200 text-stone-700'
                      : 'bg-indigo-600 text-white'
                }`}
              >
                {order.tokenNumber || 'TAKEAWAY'}
              </span>
              <span className="text-xs font-semibold text-stone-700">{order.orderNumber}</span>
            </div>
            <p className="text-xs text-stone-500 mt-1">
              {order.guestName ? `Guest: ${order.guestName} · ` : ''}
              {new Date(order.createdAt).toLocaleTimeString('en-IN', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
          </div>

          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
              isPaid ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
            }`}
          >
            {isPaid
              ? 'Paid'
              : paidAmount > 0
                ? `Due ${formatPaiseInr(dueAmount)}`
                : `Unpaid ${formatPaiseInr(order.totalPaise)}`}
          </span>
        </div>

        <div className="space-y-1 border-t border-b border-stone-100 py-2 text-xs text-stone-700">
          {order.items.map((item) => (
            <div key={item.id} className="flex justify-between">
              <span>
                {item.quantity}x {item.itemName}
              </span>
              <span className="font-medium text-stone-900">
                {formatPaiseInr(item.lineTotalPaise)}
              </span>
            </div>
          ))}
          <div className="flex justify-between font-bold text-stone-900 pt-1">
            <span>Total</span>
            <span>{formatPaiseInr(order.totalPaise)}</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {lane === 'preparing' && (
            <button
              type="button"
              disabled={markReadyMutation.isPending}
              onClick={() => markReadyMutation.mutate(order.id)}
              className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 text-white text-xs font-semibold hover:bg-amber-600"
            >
              Mark Ready
            </button>
          )}

          {lane === 'ready' && (
            <button
              type="button"
              disabled={collectMutation.isPending}
              onClick={() => collectMutation.mutate(order.id)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
            >
              <HugeiconsIcon icon={PackageCheckIcon} size={15} strokeWidth={1.5} />
              Mark Collected
            </button>
          )}

          {!isPaid && (
            <>
              <button
                type="button"
                disabled={settleCashMutation.isPending}
                onClick={() => settleCashMutation.mutate(order.id)}
                className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800"
              >
                <HugeiconsIcon icon={CheckmarkCircle02Icon} size={14} strokeWidth={1.5} />
                Settle {formatPaiseInr(dueAmount)}
              </button>
              <button
                type="button"
                onClick={() => setSplitOrder(order)}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 text-stone-700 text-xs font-semibold hover:bg-stone-50"
              >
                <HugeiconsIcon icon={DivideSignIcon} size={14} strokeWidth={1.5} />
                Split
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setPrintTarget({ order, mode: lane === 'preparing' ? 'kot' : 'bill' })}
            className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 text-stone-700 text-xs font-semibold hover:bg-stone-50"
          >
            <HugeiconsIcon icon={PrinterIcon} size={14} strokeWidth={1.5} />
            {lane === 'preparing' ? 'Print KOT' : 'Print Receipt'}
          </button>
        </div>
      </div>
    );
  };

  return (
    <SlideUp className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <HugeiconsIcon icon={ShoppingBag02Icon} size={20} strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-stone-900">Takeaway Counter Queue</h1>
            <p className="text-xs text-stone-500">
              Track parcel token prep status, call guests when ready, and confirm counter pickup
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search token (TK-01) or guest..."
            aria-label="Search takeaway tokens"
            className="px-3 py-1.5 rounded-xl border border-stone-200 bg-white text-xs text-stone-800 w-52"
          />
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label="Refresh takeaway queue"
            className="p-2 rounded-xl border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
          >
            <HugeiconsIcon icon={RefreshIcon} size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5">
          <p className="text-[11px] font-medium text-stone-500 uppercase">Preparing</p>
          <p className="text-2xl font-bold text-indigo-700 mt-0.5">{preparingOrders.length}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5">
          <p className="text-[11px] font-medium text-emerald-700 uppercase">Ready for Pickup</p>
          <p className="text-2xl font-bold text-emerald-700 mt-0.5">{readyOrders.length}</p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5">
          <p className="text-[11px] font-medium text-stone-500 uppercase">Collected</p>
          <p className="text-2xl font-bold text-stone-700 mt-0.5">{collectedOrders.length}</p>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="h-44 rounded-2xl bg-stone-200/70 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <section className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-stone-500">
              In Kitchen ({preparingOrders.length})
            </h2>
            {preparingOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-stone-200 p-6 text-center text-xs text-stone-400">
                No takeaway parcels preparing right now.
              </div>
            ) : (
              preparingOrders.map((order) => renderOrderCard(order, 'preparing'))
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-emerald-700">
              Ready at Counter ({readyOrders.length})
            </h2>
            {readyOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-emerald-200 p-6 text-center text-xs text-stone-400">
                No tokens waiting at pickup counter.
              </div>
            ) : (
              readyOrders.map((order) => renderOrderCard(order, 'ready'))
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-stone-500">
              Collected ({collectedOrders.length})
            </h2>
            {collectedOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-stone-200 p-6 text-center text-xs text-stone-400">
                No collected parcels yet.
              </div>
            ) : (
              collectedOrders.map((order) => renderOrderCard(order, 'collected'))
            )}
          </section>
        </div>
      )}

      <SplitBillModal order={splitOrder} onClose={() => setSplitOrder(null)} />
      <PrintableReceiptView
        order={printTarget?.order ?? null}
        restaurantName={restaurant?.name || 'Restaurant'}
        initialMode={printTarget?.mode ?? 'bill'}
        onClose={() => setPrintTarget(null)}
      />
    </SlideUp>
  );
};
