import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Cancel01Icon,
  CheckmarkCircle02Icon,
  CreditCardPosIcon,
  DivideSignIcon,
  Invoice01Icon,
  PrinterIcon,
  ReceiptDollarIcon,
} from '@hugeicons/core-free-icons';
import {
  computeOrderPaymentBalances,
  formatPaiseInr,
  type OrderDTO,
  type OrderPaymentProvider,
  type TableWithSessionDTO,
} from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { useAuth } from '../context/AuthContext.js';
import { api } from '../services/api.js';
import { SplitBillModal } from './SplitBillModal.js';
import { PrintableReceiptView } from './PrintableReceiptView.js';

interface BillSettlementDrawerProps {
  table: TableWithSessionDTO | null;
  onClose: () => void;
  onTableFreed: () => void;
}

type CounterProvider = Extract<
  OrderPaymentProvider,
  'counter_cash' | 'counter_upi' | 'counter_card'
>;

export const BillSettlementDrawer: React.FC<BillSettlementDrawerProps> = ({
  table,
  onClose,
  onTableFreed,
}) => {
  const { restaurant } = useAuth();
  const restaurantId = restaurant?.id || '';
  const queryClient = useQueryClient();
  const toast = useToast();
  const [providerByOrder, setProviderByOrder] = useState<Record<string, CounterProvider>>({});
  const [splitOrder, setSplitOrder] = useState<OrderDTO | null>(null);
  const [printOrder, setPrintOrder] = useState<OrderDTO | null>(null);

  const sessionId = table?.activeSession?.id;

  const { data, isLoading } = useQuery({
    queryKey: ['waiter', 'orders', restaurantId, 'table', table?.id, sessionId],
    queryFn: () =>
      api.getOrders(
        restaurantId,
        sessionId
          ? { tableSessionId: sessionId, limit: 50 }
          : table?.id
            ? { tableId: table.id, limit: 30 }
            : { limit: 30 },
      ),
    enabled: Boolean(table && restaurantId),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['waiter', 'orders', restaurantId] });
    void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
  };

  const capturePaymentMutation = useMutation({
    mutationFn: ({ orderId, provider }: { orderId: string; provider: CounterProvider }) =>
      api.recordCounterPayment(restaurantId, orderId, { provider }),
    onSuccess: (res) => {
      invalidateAll();
      toast.success(
        'Payment Captured',
        `${res.order.orderNumber} marked paid (${formatPaiseInr(res.order.totalPaise)})`,
      );
    },
    onError: (err) => {
      toast.error(
        'Payment Failed',
        err instanceof Error ? err.message : 'Unable to capture payment',
      );
    },
  });

  const serveOrderMutation = useMutation({
    mutationFn: (orderId: string) => api.updateOrderStatus(restaurantId, orderId, 'served'),
    onSuccess: (res) => {
      invalidateAll();
      toast.success('Order Marked Served', res.order.orderNumber);
    },
    onError: (err) => {
      toast.error('Update Failed', err instanceof Error ? err.message : 'Could not update status');
    },
  });

  const requestBillMutation = useMutation({
    mutationFn: () => api.requestBill(restaurantId, table!.id),
    onSuccess: () => {
      invalidateAll();
      toast.info('Bill Requested', `Table ${table?.tableNumber} set to billing`);
    },
  });

  const freeTableMutation = useMutation({
    mutationFn: () => api.freeTable(restaurantId, table!.id),
    onSuccess: () => {
      invalidateAll();
      toast.success('Table Freed', `Table ${table?.tableNumber} is now vacant`);
      onTableFreed();
      onClose();
    },
    onError: (err) => {
      toast.error('Could Not Free Table', err instanceof Error ? err.message : 'Try again');
    },
  });

  if (!table) return null;

  const orders: OrderDTO[] = data?.orders ?? [];
  const activeOrders = orders.filter((o) => o.status !== 'cancelled');
  const paidTotalPaise = activeOrders.reduce((sum, order) => {
    const balance = computeOrderPaymentBalances(order.totalPaise, order.payments);
    return (
      sum +
      (order.paymentStatus === 'paid' ? order.totalPaise : (order.paidPaise ?? balance.paidPaise))
    );
  }, 0);
  const totalBillPaise = activeOrders.reduce((sum, order) => sum + order.totalPaise, 0);
  const outstandingPaise = Math.max(0, totalBillPaise - paidTotalPaise);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-stone-950/35 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Table ${table.tableNumber} bill settlement`}
    >
      <div className="w-full max-w-lg bg-white h-full border-l border-stone-200 flex flex-col">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <HugeiconsIcon icon={ReceiptDollarIcon} size={20} strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                Table {table.tableNumber} — Orders & Bill
              </h2>
              <p className="text-xs text-stone-500">
                {activeOrders.length} active ticket(s) ·{' '}
                {outstandingPaise > 0 ? `${formatPaiseInr(outstandingPaise)} due` : 'All settled'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close bill settlement drawer"
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {isLoading ? (
            <div className="space-y-3">
              <div className="h-28 rounded-xl bg-stone-100 animate-pulse" />
              <div className="h-28 rounded-xl bg-stone-100 animate-pulse" />
            </div>
          ) : orders.length === 0 ? (
            <div className="text-center py-12 text-sm text-stone-500">
              No orders recorded for this table session yet.
            </div>
          ) : (
            orders.map((order) => {
              const selectedProvider = providerByOrder[order.id] ?? 'counter_cash';
              const balance = computeOrderPaymentBalances(order.totalPaise, order.payments);
              const paidAmount = order.paidPaise ?? balance.paidPaise;
              const remainingAmount =
                order.paymentStatus === 'paid'
                  ? 0
                  : (order.remainingPaise ?? balance.remainingPaise);
              const isPaid = order.paymentStatus === 'paid' || remainingAmount === 0;
              const isCancelled = order.status === 'cancelled';
              const capturedShares = order.payments.filter((p) => p.status === 'captured');

              return (
                <div
                  key={order.id}
                  className="rounded-xl border border-stone-200 bg-white p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-stone-900">{order.orderNumber}</p>
                        {order.tokenNumber && (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-bold">
                            {order.tokenNumber}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-stone-500 capitalize">
                        Status: <span className="font-medium text-stone-800">{order.status}</span> ·{' '}
                        {order.placedBy}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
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
                    <div className="flex justify-between text-xs text-stone-500 pt-1">
                      <span>GST (CGST + SGST)</span>
                      <span>{formatPaiseInr(order.taxPaise)}</span>
                    </div>
                    <div className="flex justify-between text-sm font-semibold text-stone-900 pt-1">
                      <span>Order Total</span>
                      <span>{formatPaiseInr(order.totalPaise)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {order.status === 'ready' && (
                      <button
                        type="button"
                        disabled={serveOrderMutation.isPending}
                        onClick={() => serveOrderMutation.mutate(order.id)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                      >
                        Mark Served
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setPrintOrder(order)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 text-stone-700 text-xs font-semibold hover:bg-stone-50"
                    >
                      <HugeiconsIcon icon={PrinterIcon} size={14} strokeWidth={1.5} />
                      Print
                    </button>

                    {!isPaid && !isCancelled && (
                      <button
                        type="button"
                        onClick={() => setSplitOrder(order)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 text-xs font-semibold hover:bg-indigo-100"
                      >
                        <HugeiconsIcon icon={DivideSignIcon} size={14} strokeWidth={1.5} />
                        Split Bill
                      </button>
                    )}

                    {!isPaid && !isCancelled && (
                      <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                        <select
                          aria-label={`Counter payment method for ${order.orderNumber}`}
                          value={selectedProvider}
                          onChange={(e) =>
                            setProviderByOrder((prev) => ({
                              ...prev,
                              [order.id]: e.target.value as CounterProvider,
                            }))
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-stone-200 text-xs bg-white"
                        >
                          <option value="counter_cash">Cash</option>
                          <option value="counter_upi">Counter UPI</option>
                          <option value="counter_card">Card POS</option>
                        </select>
                        <button
                          type="button"
                          disabled={capturePaymentMutation.isPending}
                          onClick={() =>
                            capturePaymentMutation.mutate({
                              orderId: order.id,
                              provider: selectedProvider,
                            })
                          }
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800 disabled:opacity-50"
                        >
                          <HugeiconsIcon icon={CreditCardPosIcon} size={14} strokeWidth={1.5} />
                          {paidAmount > 0
                            ? `Settle ${formatPaiseInr(remainingAmount)}`
                            : 'Settle Counter'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="p-4 border-t border-stone-200 bg-stone-50 space-y-3">
          <div className="space-y-1 text-xs">
            <div className="flex justify-between text-stone-600">
              <span>Session Total</span>
              <span className="font-medium text-stone-900">{formatPaiseInr(totalBillPaise)}</span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Paid</span>
              <span className="font-medium text-emerald-700">{formatPaiseInr(paidTotalPaise)}</span>
            </div>
            <div className="flex justify-between text-sm font-semibold text-stone-900 pt-1 border-t border-stone-200">
              <span>Balance Due</span>
              <span className={outstandingPaise > 0 ? 'text-amber-700' : 'text-emerald-700'}>
                {formatPaiseInr(outstandingPaise)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={table.effectiveStatus === 'billing' || requestBillMutation.isPending}
              onClick={() => requestBillMutation.mutate()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100 disabled:opacity-40"
            >
              <HugeiconsIcon icon={Invoice01Icon} size={16} strokeWidth={1.5} />
              Request Bill
            </button>
            <button
              type="button"
              disabled={freeTableMutation.isPending}
              onClick={() => freeTableMutation.mutate()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800 disabled:opacity-50"
            >
              <HugeiconsIcon icon={CheckmarkCircle02Icon} size={16} strokeWidth={1.5} />
              {outstandingPaise > 0 ? 'Force Free Table' : 'Free Table'}
            </button>
          </div>
        </div>
      </div>

      <SplitBillModal order={splitOrder} onClose={() => setSplitOrder(null)} />
      <PrintableReceiptView
        order={printOrder}
        restaurantName={restaurant?.name || 'Restaurant'}
        onClose={() => setPrintOrder(null)}
      />
    </div>
  );
};
