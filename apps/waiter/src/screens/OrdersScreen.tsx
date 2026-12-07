import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  CreditCardPosIcon,
  DivideSignIcon,
  PrinterIcon,
  RefreshIcon,
} from '@hugeicons/core-free-icons';
import {
  computeOrderPaymentBalances,
  formatPaiseInr,
  type OrderDTO,
  type OrderPaymentProvider,
  type OrderStatus,
} from '@tiptable/shared';
import { SlideUp, useToast } from '@tiptable/ui';
import { useAuth } from '../context/AuthContext.js';
import { api } from '../services/api.js';
import { SplitBillModal } from '../components/SplitBillModal.js';
import { PrintableReceiptView } from '../components/PrintableReceiptView.js';

type CounterProvider = Extract<
  OrderPaymentProvider,
  'counter_cash' | 'counter_upi' | 'counter_card'
>;

export const OrdersScreen: React.FC = () => {
  const { restaurant } = useAuth();
  const restaurantId = restaurant?.id || '';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'unpaid' | 'paid'>('all');
  const [providerByOrder, setProviderByOrder] = useState<Record<string, CounterProvider>>({});
  const [splitOrder, setSplitOrder] = useState<OrderDTO | null>(null);
  const [printOrder, setPrintOrder] = useState<OrderDTO | null>(null);

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['waiter', 'orders', restaurantId],
    queryFn: () => api.getOrders(restaurantId, { limit: 100 }),
    enabled: Boolean(restaurantId),
  });

  const invalidateOrders = () => {
    void queryClient.invalidateQueries({ queryKey: ['waiter', 'orders', restaurantId] });
    void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
  };

  const statusMutation = useMutation({
    mutationFn: ({
      orderId,
      status,
    }: {
      orderId: string;
      status: Exclude<OrderStatus, 'pending' | 'cancelled'>;
    }) => api.updateOrderStatus(restaurantId, orderId, status),
    onSuccess: (res) => {
      invalidateOrders();
      toast.success('Order Updated', `${res.order.orderNumber} -> ${res.order.status}`);
    },
    onError: (err) => {
      toast.error('Status Failed', err instanceof Error ? err.message : 'Unable to update order');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (orderId: string) =>
      api.cancelOrder(restaurantId, orderId, 'Cancelled by floor waitstaff'),
    onSuccess: (res) => {
      invalidateOrders();
      toast.info('Order Cancelled', `${res.order.orderNumber} restocked & closed`);
    },
    onError: (err) => {
      toast.error('Cancel Failed', err instanceof Error ? err.message : 'Unable to cancel order');
    },
  });

  const paymentMutation = useMutation({
    mutationFn: ({ orderId, provider }: { orderId: string; provider: CounterProvider }) =>
      api.recordCounterPayment(restaurantId, orderId, { provider }),
    onSuccess: (res) => {
      invalidateOrders();
      toast.success('Counter Settled', `${res.order.orderNumber} marked paid`);
    },
    onError: (err) => {
      toast.error(
        'Settlement Failed',
        err instanceof Error ? err.message : 'Unable to capture counter payment',
      );
    },
  });

  const orders: OrderDTO[] = useMemo(() => data?.orders ?? [], [data?.orders]);

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      if (statusFilter !== 'all' && order.status !== statusFilter) return false;
      if (paymentFilter === 'paid' && order.paymentStatus !== 'paid') return false;
      if (
        paymentFilter === 'unpaid' &&
        (order.paymentStatus === 'paid' || order.status === 'cancelled')
      ) {
        return false;
      }
      return true;
    });
  }, [orders, statusFilter, paymentFilter]);

  return (
    <SlideUp className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-stone-900">Active Orders & Settlements</h1>
          <p className="text-xs text-stone-500">
            Serve kitchen-ready tickets, confirm diner orders, and settle counter payments
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter orders by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
            className="px-3 py-1.5 rounded-xl border border-stone-200 bg-white text-xs font-medium text-stone-800"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="confirmed">Confirmed</option>
            <option value="preparing">Preparing</option>
            <option value="ready">Ready</option>
            <option value="served">Served</option>
            <option value="cancelled">Cancelled</option>
          </select>

          <select
            aria-label="Filter orders by payment state"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value as 'all' | 'unpaid' | 'paid')}
            className="px-3 py-1.5 rounded-xl border border-stone-200 bg-white text-xs font-medium text-stone-800"
          >
            <option value="all">All Payments</option>
            <option value="unpaid">Unpaid Due</option>
            <option value="paid">Paid</option>
          </select>

          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label="Refresh orders"
            className="p-2 rounded-xl border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
          >
            <HugeiconsIcon icon={RefreshIcon} size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="h-44 rounded-2xl bg-stone-200/70 animate-pulse" />
          ))}
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
          No orders match the current filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredOrders.map((order) => {
            const balance = computeOrderPaymentBalances(order.totalPaise, order.payments);
            const paidAmount = order.paidPaise ?? balance.paidPaise;
            const remainingAmount =
              order.paymentStatus === 'paid' ? 0 : (order.remainingPaise ?? balance.remainingPaise);
            const isPaid = order.paymentStatus === 'paid' || remainingAmount === 0;
            const isCancelled = order.status === 'cancelled';
            const selectedProvider = providerByOrder[order.id] ?? 'counter_cash';
            const capturedShares = order.payments.filter((p) => p.status === 'captured');

            return (
              <div
                key={order.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-bold text-stone-900">{order.orderNumber}</p>
                        <span className="text-xs font-medium text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
                          {order.tableNumber
                            ? `Table ${order.tableNumber}`
                            : order.tokenNumber
                              ? `Takeaway · ${order.tokenNumber}`
                              : 'Takeaway'}
                        </span>
                      </div>
                      <p className="text-[11px] text-stone-500 mt-0.5 capitalize">
                        {order.placedBy} · {order.status}
                        {order.guestName ? ` · ${order.guestName}` : ''}
                      </p>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        isPaid
                          ? 'bg-emerald-50 text-emerald-700'
                          : isCancelled
                            ? 'bg-stone-100 text-stone-500'
                            : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {isPaid
                        ? 'Paid'
                        : isCancelled
                          ? 'Cancelled'
                          : paidAmount > 0
                            ? `Due ${formatPaiseInr(remainingAmount)}`
                            : 'Unpaid'}
                    </span>
                  </div>

                  {capturedShares.length > 0 && !isPaid && (
                    <div className="flex flex-wrap gap-1.5">
                      {capturedShares.map((share, idx) => (
                        <span
                          key={share.id}
                          className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[11px] font-medium"
                        >
                          {share.splitLabel || `Share ${idx + 1}`}:{' '}
                          {formatPaiseInr(share.amountPaise)}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="space-y-1 border-t border-b border-stone-100 py-2">
                    {order.items.map((item) => (
                      <div key={item.id} className="flex justify-between text-xs text-stone-700">
                        <span>
                          {item.quantity}x {item.itemName}
                        </span>
                        <span className="font-medium">{formatPaiseInr(item.lineTotalPaise)}</span>
                      </div>
                    ))}
                    <div className="flex justify-between text-sm font-semibold text-stone-900 pt-1">
                      <span>Total (incl. GST)</span>
                      <span>{formatPaiseInr(order.totalPaise)}</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setPrintOrder(order)}
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 text-stone-700 text-xs font-medium hover:bg-stone-50"
                    >
                      <HugeiconsIcon icon={PrinterIcon} size={14} strokeWidth={1.5} />
                      Print
                    </button>

                    {!isPaid && !isCancelled && (
                      <button
                        type="button"
                        onClick={() => setSplitOrder(order)}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 text-xs font-semibold hover:bg-indigo-100"
                      >
                        <HugeiconsIcon icon={DivideSignIcon} size={14} strokeWidth={1.5} />
                        Split Bill
                      </button>
                    )}

                    {order.status === 'pending' && (
                      <button
                        type="button"
                        disabled={statusMutation.isPending}
                        onClick={() =>
                          statusMutation.mutate({ orderId: order.id, status: 'confirmed' })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                      >
                        Confirm Order
                      </button>
                    )}

                    {order.status === 'ready' && (
                      <button
                        type="button"
                        disabled={statusMutation.isPending}
                        onClick={() =>
                          statusMutation.mutate({ orderId: order.id, status: 'served' })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                      >
                        <HugeiconsIcon icon={CheckmarkCircle02Icon} size={14} strokeWidth={1.5} />
                        Mark Served
                      </button>
                    )}

                    {order.status !== 'served' && order.status !== 'cancelled' && (
                      <button
                        type="button"
                        disabled={cancelMutation.isPending}
                        onClick={() => cancelMutation.mutate(order.id)}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-medium hover:bg-rose-50"
                      >
                        <HugeiconsIcon icon={CancelCircleIcon} size={14} strokeWidth={1.5} />
                        Cancel
                      </button>
                    )}
                  </div>

                  {!isPaid && !isCancelled && (
                    <div className="flex items-center gap-2 pt-1">
                      <select
                        aria-label={`Counter method for ${order.orderNumber}`}
                        value={selectedProvider}
                        onChange={(e) =>
                          setProviderByOrder((prev) => ({
                            ...prev,
                            [order.id]: e.target.value as CounterProvider,
                          }))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white text-xs"
                      >
                        <option value="counter_cash">Cash</option>
                        <option value="counter_upi">UPI</option>
                        <option value="counter_card">Card</option>
                      </select>
                      <button
                        type="button"
                        disabled={paymentMutation.isPending}
                        onClick={() =>
                          paymentMutation.mutate({ orderId: order.id, provider: selectedProvider })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800"
                      >
                        <HugeiconsIcon icon={CreditCardPosIcon} size={14} strokeWidth={1.5} />
                        {paidAmount > 0
                          ? `Settle ${formatPaiseInr(remainingAmount)}`
                          : 'Capture Counter Pay'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <SplitBillModal order={splitOrder} onClose={() => setSplitOrder(null)} />
      <PrintableReceiptView
        order={printOrder}
        restaurantName={restaurant?.name || 'Restaurant'}
        onClose={() => setPrintOrder(null)}
      />
    </SlideUp>
  );
};
